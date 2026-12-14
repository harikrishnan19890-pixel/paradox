from __future__ import annotations

import asyncio
import json
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.responses import StreamingResponse

from app.config import Settings, get_settings
from app.schemas import (
    AnalyzeRepoRequest,
    ChatRequest,
    FileContentResponse,
    KeyFileSnippet,
    RepositoryAnalysis,
    RepositoryMetadata,
)
from app.services.ai_service import (
    format_gemini_error,
    generate_repo_overview,
    sanitize_mermaid_diagram,
    stream_repo_chat,
)
from app.services.chunker import chunk_repository_documents
from app.services.rag_service import ChromaRagService
from app.services.repo_loader import (
    RepoLoadError,
    clone_repository,
    infer_language,
    parse_github_url_details,
    read_file_from_clone,
    resolve_or_clone_repo_dir,
    scan_local_repository,
    select_files_to_fetch,
)

router = APIRouter()

DEFAULT_QUESTIONS = [
    "Explain this project in simple terms.",
    "Where is the main entry point?",
    "Explain the complete execution flow.",
    "How can I add a new feature to this project?",
]


def get_rag_service() -> ChromaRagService:
    """Dependency provider for ChromaRagService (overridable in tests)."""
    return ChromaRagService()


def _sse_line(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload)}\n\n"


@router.get("/health")
async def health_check() -> dict[str, str]:
    """Health check endpoint used by Settings > Test Connection."""
    return {"status": "ok", "service": "RepoMind API"}


@router.post("/repo/analyze")
async def analyze_repository(
    body: AnalyzeRepoRequest,
    x_github_token: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
    rag_service: ChromaRagService = Depends(get_rag_service),
) -> StreamingResponse:
    """Shallow-clone a GitHub repo locally (--depth 1), scan disk, stream SSE stages, and index into ChromaDB."""

    async def event_stream():
        def progress_event(stage: str, stage_index: int, message: str) -> str:
            return _sse_line(
                {
                    "type": "progress",
                    "stage": stage,
                    "stageIndex": stage_index,
                    "message": message,
                }
            )

        try:
            raw_url = (body.url or "").strip()
            if not raw_url:
                yield _sse_line(
                    {
                        "type": "error",
                        "error": {
                            "code": "INVALID_URL",
                            "message": "Please enter a GitHub repository URL.",
                        },
                    }
                )
                return

            parsed = parse_github_url_details(raw_url)
            if not parsed:
                yield _sse_line(
                    {
                        "type": "error",
                        "error": {
                            "code": "INVALID_URL",
                            "message": "Invalid GitHub URL. Use the format https://github.com/username/repository.",
                        },
                    }
                )
                return

            token = (x_github_token or "").strip() or settings.github_token

            # Stage 1: Shallow-cloning repository locally (zero REST API quota)
            yield progress_event(
                "fetching_info",
                0,
                f"Cloning {parsed.owner}/{parsed.repo} locally (git clone --depth 1)...",
            )
            cloned = await asyncio.to_thread(
                clone_repository,
                parsed=parsed,
                repos_dir=settings.repos_dir,
                github_token=token,
                timeout_sec=settings.git_clone_timeout_sec,
                force_reindex=body.forceReindex,
            )

            # Stage 2: Exploring local repository structure
            yield progress_event(
                "exploring_structure",
                1,
                "Scanning local directory tree and file hierarchy...",
            )
            scanned = await asyncio.to_thread(
                scan_local_repository,
                cloned.repo_dir,
                cloned.owner,
                cloned.repo,
            )

            # Stage 3: Reading key source files from local disk
            yield progress_event(
                "analyzing_code",
                2,
                "Reading configuration manifests and key source files from disk...",
            )
            target_paths = select_files_to_fetch(scanned.flat_paths, limit=24)

            def read_all_targets() -> list[KeyFileSnippet]:
                snippets: list[KeyFileSnippet] = []
                for file_path in target_paths:
                    try:
                        fetched = read_file_from_clone(
                            cloned.repo_dir,
                            file_path,
                            max_file_size_kb=settings.max_file_size_kb,
                        )
                        if not fetched.is_binary and fetched.content.strip():
                            snippets.append(
                                KeyFileSnippet(
                                    path=file_path,
                                    content=fetched.content[:18_000],
                                    size=fetched.size,
                                )
                            )
                    except Exception:
                        continue
                return snippets

            rag_files = await asyncio.to_thread(read_all_targets)
            key_files = [
                KeyFileSnippet(path=f.path, content=f.content[:7500], size=f.size)
                for f in rag_files[:12]
            ]

            full_name = f"{cloned.owner}/{cloned.repo}"

            # Stage 4: Generating project overview & architecture diagram
            yield progress_event(
                "generating_overview",
                3,
                "Synthesizing architecture diagram, overview, and system setup guide...",
            )
            structured = await asyncio.to_thread(
                generate_repo_overview,
                full_name=full_name,
                description=scanned.description,
                primary_language=scanned.primary_language,
                topics=[],
                default_branch=cloned.branch,
                total_files=scanned.total_files,
                flat_paths=scanned.flat_paths,
                key_files=key_files,
            )

            # Stage 5: Indexing repository context into ChromaDB
            yield progress_event(
                "preparing_assistant",
                4,
                "Indexing repository chunks into ChromaDB for Ask Your Repository...",
            )
            repo_id = f"{full_name.lower()}@{cloned.branch}"
            architecture_diagram = sanitize_mermaid_diagram(
                structured.architectureDiagram, full_name
            )
            overview_for_rag = (
                f"{structured.overview}\n\n## Architecture Diagram (Mermaid)\n```mermaid\n{architecture_diagram}\n```"
                if architecture_diagram
                else structured.overview
            )
            chunks = chunk_repository_documents(
                repo_id=repo_id,
                overview=overview_for_rag,
                files=rag_files,
            )
            await asyncio.to_thread(rag_service.index_repository, repo_id, chunks)

            getting_started = structured.gettingStarted
            if not getting_started.cloneCommand.strip():
                getting_started = getting_started.model_copy(
                    update={"cloneCommand": f"git clone {cloned.clone_url} && cd {cloned.repo}"}
                )

            analysis = RepositoryAnalysis(
                id=repo_id,
                metadata=RepositoryMetadata(
                    owner=cloned.owner,
                    name=cloned.repo,
                    fullName=full_name,
                    url=cloned.html_url,
                    description=scanned.description,
                    primaryLanguage=scanned.primary_language,
                    languagesBreakdown=scanned.languages_breakdown,
                    defaultBranch=cloned.branch,
                    stars=0,
                    forks=0,
                    openIssues=0,
                    license=scanned.license_name,
                    topics=[],
                    totalFiles=scanned.total_files,
                    totalFolders=scanned.total_folders,
                    updatedAt=cloned.updated_at,
                    analyzedAt=datetime.now(timezone.utc).isoformat(),
                ),
                overview=structured.overview or "Overview could not be generated.",
                architectureDiagram=architecture_diagram,
                techStack=structured.techStack,
                gettingStarted=getting_started,
                importantFiles=structured.importantFiles,
                suggestedQuestions=(
                    structured.suggestedQuestions
                    if structured.suggestedQuestions
                    else DEFAULT_QUESTIONS
                ),
                tree=scanned.tree,
                flatPaths=scanned.flat_paths[:500],
                keyFiles=key_files,
            )

            yield _sse_line({"type": "complete", "data": analysis.model_dump()})
        except RepoLoadError as err:
            yield _sse_line(
                {"type": "error", "error": {"code": err.code, "message": err.message}}
            )
        except Exception as err:
            yield _sse_line({"type": "error", "error": format_gemini_error(err)})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream; charset=utf-8",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/repo/file", response_model=FileContentResponse)
async def get_repository_file(
    owner: str = Query(default=""),
    repo: str = Query(default=""),
    branch: str = Query(default="main"),
    path: str = Query(default=""),
    x_github_token: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> FileContentResponse:
    """Read individual source file content from the local cloned repository on disk."""
    clean_owner = owner.strip()
    clean_repo = repo.strip()
    clean_branch = branch.strip() or None
    clean_path = path.strip()

    if not clean_owner or not clean_repo or not clean_path:
        raise HTTPException(
            status_code=400,
            detail="Missing owner, repo, or path query parameter.",
        )

    token = (x_github_token or "").strip() or settings.github_token
    try:
        repo_dir = await asyncio.to_thread(
            resolve_or_clone_repo_dir,
            settings.repos_dir,
            clean_owner,
            clean_repo,
            clean_branch,
            token,
            settings.git_clone_timeout_sec,
        )
        result = await asyncio.to_thread(
            read_file_from_clone,
            repo_dir,
            clean_path,
            settings.max_file_size_kb,
        )
        return FileContentResponse(
            path=clean_path,
            name=clean_path.split("/")[-1] or clean_path,
            content=result.content,
            size=result.size,
            language=infer_language(clean_path),
            isBinary=result.is_binary,
            truncated=result.truncated,
        )
    except RepoLoadError as err:
        raise HTTPException(status_code=err.status, detail=err.message) from err
    except Exception as err:
        raise HTTPException(status_code=500, detail=str(err)) from err


@router.post("/repo/chat")
async def chat_with_repository(
    body: ChatRequest,
    rag_service: ChromaRagService = Depends(get_rag_service),
) -> StreamingResponse:
    """Answer repository questions using ChromaDB RAG retrieval + Gemini SSE streaming."""
    if not body.repoContext or not body.question.strip():
        raise HTTPException(
            status_code=400,
            detail="Repository context and question are required.",
        )

    repo_ctx = body.repoContext
    question = body.question.strip()
    repo_id = f"{repo_ctx.fullName.lower()}@{repo_ctx.defaultBranch}"

    async def chat_stream():
        try:
            # Lazily populate ChromaDB if repository came from browser localStorage
            if not await asyncio.to_thread(rag_service.has_repository, repo_id):
                fallback_chunks = chunk_repository_documents(
                    repo_id=repo_id,
                    overview=repo_ctx.overview,
                    files=repo_ctx.keyFiles,
                )
                if fallback_chunks:
                    await asyncio.to_thread(
                        rag_service.index_repository, repo_id, fallback_chunks
                    )

            rag_query = question
            if body.activeFile and body.activeFile.path:
                rag_query = f"{question}\nFile: {body.activeFile.path}"

            retrieved = await asyncio.to_thread(
                rag_service.query_repository, repo_id, rag_query, 8
            )

            loop = asyncio.get_running_loop()
            queue: asyncio.Queue[str | Exception | None] = asyncio.Queue()

            def produce() -> None:
                try:
                    for delta in stream_repo_chat(
                        repo_context=repo_ctx,
                        retrieved_chunks=retrieved,
                        messages=body.messages,
                        question=question,
                        active_file=body.activeFile,
                    ):
                        loop.call_soon_threadsafe(queue.put_nowait, delta)
                except Exception as exc:
                    loop.call_soon_threadsafe(queue.put_nowait, exc)
                finally:
                    loop.call_soon_threadsafe(queue.put_nowait, None)

            worker = asyncio.create_task(asyncio.to_thread(produce))

            while True:
                item = await queue.get()
                if item is None:
                    break
                if isinstance(item, Exception):
                    raise item
                yield _sse_line({"type": "delta", "text": item})

            await worker
            yield _sse_line({"type": "done"})
        except Exception as err:
            yield _sse_line({"type": "error", "error": format_gemini_error(err)})

    return StreamingResponse(
        chat_stream(),
        media_type="text/event-stream; charset=utf-8",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
