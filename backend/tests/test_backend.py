from __future__ import annotations

import json
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.routes.repo import get_rag_service
from app.schemas import (
    GettingStartedInfo,
    ImportantFile,
    KeyFileSnippet,
    StructuredRepoAnalysisPayload,
    SystemSetupStep,
    TechStack,
)
from app.services.chunker import chunk_repository_documents, chunk_text_file
from app.services.rag_service import ChromaRagService
from app.services.repo_loader import (
    ParsedGitHubRepo,
    RepoLoadError,
    clone_repository,
    parse_github_url,
    parse_github_url_details,
    read_file_from_clone,
    scan_local_repository,
)


def _deterministic_embed(texts: list[str]) -> list[list[float]]:
    """Lightweight deterministic 4D embedding for offline ChromaDB RAG tests."""
    vectors: list[list[float]] = []
    for t in texts:
        lower = t.lower()
        vectors.append(
            [
                float(lower.count("fastapi") + lower.count("router") + lower.count("endpoint")),
                float(lower.count("chroma") + lower.count("rag") + lower.count("vector")),
                float(lower.count("readme") + lower.count("install") + lower.count("pip")),
                0.1,
            ]
        )
    return vectors


def _parse_sse_events(body: str) -> list[dict]:
    events = []
    for block in body.strip().split("\n\n"):
        for line in block.splitlines():
            if line.startswith("data: "):
                events.append(json.loads(line[6:]))
    return events


def _create_local_bare_repo(tmp_path: Path) -> Path:
    """Create a real local bare git repository fixture for offline --depth 1 clone tests."""
    work_dir = tmp_path / "seed_work"
    bare_dir = tmp_path / "seed_bare.git"
    work_dir.mkdir(parents=True)
    (work_dir / "app").mkdir()
    (work_dir / "node_modules" / "ignored").mkdir(parents=True)

    (work_dir / "README.md").write_text("# Demo App\nLocal shallow clone test.\n", encoding="utf-8")
    (work_dir / "LICENSE").write_text("MIT License\nPermission is hereby granted, free of charge...", encoding="utf-8")
    (work_dir / "app" / "main.py").write_text(
        "from fastapi import FastAPI\n# chromadb rag endpoint\napp = FastAPI()\n",
        encoding="utf-8",
    )
    (work_dir / "node_modules" / "ignored" / "junk.js").write_text("console.log(1);", encoding="utf-8")

    subprocess.run(["git", "init", "-b", "main", str(work_dir)], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(work_dir), "config", "user.email", "test@example.com"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(work_dir), "config", "user.name", "Test User"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(work_dir), "add", "."], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(work_dir), "commit", "-m", "initial"], check=True, capture_output=True)
    subprocess.run(["git", "clone", "--bare", str(work_dir), str(bare_dir)], check=True, capture_output=True)
    return bare_dir


def test_parse_github_url_variants_and_security():
    assert parse_github_url("https://github.com/tiangolo/fastapi") == ("tiangolo", "fastapi")
    assert parse_github_url("github.com/pallets/flask.git") == ("pallets", "flask")

    tree_parsed = parse_github_url_details("https://github.com/vercel/swr/tree/main/src")
    assert tree_parsed is not None
    assert tree_parsed.owner == "vercel"
    assert tree_parsed.repo == "swr"
    assert tree_parsed.branch == "main"
    assert tree_parsed.clone_url == "https://github.com/vercel/swr.git"

    assert parse_github_url("https://gitlab.com/user/repo") is None
    assert parse_github_url("https://github.com/onlyowner") is None
    assert parse_github_url("https://github.com/owner/repo;rm -rf /") is None
    assert parse_github_url("https://github.com/../etc") is None
    assert parse_github_url_details("https://github.com/owner/repo/tree/-upload-pack=evil") is None


def test_shallow_clone_scan_reuse_and_path_containment(tmp_path: Path):
    bare_repo = _create_local_bare_repo(tmp_path)
    repos_dir = tmp_path / "repos"

    parsed = ParsedGitHubRepo(
        owner="octo",
        repo="demo",
        branch="main",
        clone_url=bare_repo.as_uri(),
        html_url="https://github.com/octo/demo",
    )

    cloned1 = clone_repository(parsed, repos_dir=repos_dir, force_reindex=False)
    assert (cloned1.repo_dir / ".git").is_dir()
    assert cloned1.branch == "main"
    assert len(cloned1.commit_sha) == 40

    # Place sentinel file to confirm cached clone reuse when force_reindex=False
    sentinel = cloned1.repo_dir / ".cache_sentinel"
    sentinel.write_text("cached", encoding="utf-8")

    cloned2 = clone_repository(parsed, repos_dir=repos_dir, force_reindex=False)
    assert sentinel.exists()
    assert cloned2.repo_dir == cloned1.repo_dir

    # force_reindex=True wipes and re-clones cleanly
    cloned3 = clone_repository(parsed, repos_dir=repos_dir, force_reindex=True)
    assert not sentinel.exists()
    assert (cloned3.repo_dir / "app" / "main.py").is_file()

    scanned = scan_local_repository(cloned3.repo_dir, "octo", "demo")
    assert "README.md" in scanned.flat_paths
    assert "app/main.py" in scanned.flat_paths
    assert all("node_modules" not in p for p in scanned.flat_paths)
    assert scanned.primary_language == "Python"
    assert scanned.license_name == "MIT"

    # Safe read inside repo
    ok_file = read_file_from_clone(cloned3.repo_dir, "app/main.py")
    assert "FastAPI" in ok_file.content

    # Path traversal must be blocked
    with pytest.raises(RepoLoadError) as exc_info:
        read_file_from_clone(cloned3.repo_dir, "../../etc/passwd")
    assert exc_info.value.code == "INVALID_PATH"


def test_chunker_splits_with_overlap():
    lines = [f"line_{i} = {i}" for i in range(1, 101)]
    chunks = chunk_text_file(
        repo_id="owner/repo@main",
        file_path="app/main.py",
        content="\n".join(lines),
        language="python",
        max_lines=40,
        overlap_lines=10,
    )
    assert len(chunks) >= 3
    assert chunks[0].start_line == 1
    assert chunks[0].end_line == 40
    assert chunks[1].start_line == 31
    assert chunks[-1].end_line == 100


def test_chromadb_rag_index_and_query(tmp_path: Path):
    rag = ChromaRagService(persist_dir=tmp_path / "chroma", embed_fn=_deterministic_embed)
    repo_id = "demo/app@main"
    assert rag.has_repository(repo_id) is False

    chunks = chunk_repository_documents(
        repo_id=repo_id,
        overview="## Purpose\nUses FastAPI and ChromaDB RAG.",
        files=[
            KeyFileSnippet(
                path="backend/rag.py",
                content="def query_chroma():\n    # vector rag search in chromadb\n    return []",
                size=70,
            ),
            KeyFileSnippet(
                path="README.md",
                content="# Install\npip install -r requirements.txt",
                size=42,
            ),
        ],
    )
    indexed_count = rag.index_repository(repo_id, chunks)
    assert indexed_count == len(chunks)
    assert rag.has_repository(repo_id) is True

    results = rag.query_repository(repo_id, "How does chroma vector rag work?", top_k=2)
    assert len(results) >= 1
    assert any(r.file_path == "backend/rag.py" for r in results)


def test_health_and_error_routes(tmp_path: Path):
    app = create_app()
    rag = ChromaRagService(persist_dir=tmp_path / "chroma", embed_fn=_deterministic_embed)
    app.dependency_overrides[get_rag_service] = lambda: rag
    client = TestClient(app)

    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"

    api_res = client.get("/api/health")
    assert api_res.status_code == 200
    assert api_res.json()["status"] == "ok"

    bad_file = client.get("/repo/file")
    assert bad_file.status_code == 400
    assert "error" in bad_file.json()


def test_analyze_file_and_chat_sse_from_local_clone(tmp_path: Path, monkeypatch):
    import app.routes.repo as repo_routes
    from app.config import Settings

    bare_repo = _create_local_bare_repo(tmp_path)
    repos_dir = tmp_path / "repos"

    app = create_app()
    rag = ChromaRagService(persist_dir=tmp_path / "chroma", embed_fn=_deterministic_embed)
    app.dependency_overrides[get_rag_service] = lambda: rag
    app.dependency_overrides[repo_routes.get_settings] = lambda: Settings(
        gemini_api_key="test-key",
        gemini_model="gemini-3.5-flash-lite",
        gemini_embedding_model="gemini-embedding-001",
        github_token="",
        chroma_persist_dir=tmp_path / "chroma",
        repos_dir=repos_dir,
        git_clone_timeout_sec=30,
        max_file_size_kb=250,
        allowed_origins=["*"],
    )

    # Redirect parsed clone_url to local bare repo so zero external network calls happen
    def fake_parse_details(url: str):
        return ParsedGitHubRepo(
            owner="octo",
            repo="demo",
            branch="main",
            clone_url=bare_repo.as_uri(),
            html_url="https://github.com/octo/demo",
        )

    def fake_generate_overview(**_kwargs):
        return StructuredRepoAnalysisPayload(
            overview="## Purpose & Problem Solved\nFastAPI + ChromaDB demo.",
            architectureDiagram='```mermaid\nflowchart TD\n  Client["User"] --> API["FastAPI (app/main.py)"]\n```',
            techStack=TechStack(
                languages=["Python"],
                frameworks=["FastAPI"],
                libraries=["chromadb"],
                databases=["ChromaDB"],
                tools=["pytest"],
            ),
            gettingStarted=GettingStartedInfo(
                prerequisites=["Python 3.12"],
                cloneCommand="",
                installation=["pip install -r requirements.txt"],
                dependenciesSummary="Python packages",
                envVariables=[],
                runCommands=[],
                systemSteps=[
                    SystemSetupStep(
                        title="Create virtual environment",
                        description="Isolate Python dependencies.",
                        command="python -m venv .venv && source .venv/bin/activate",
                        windowsCommand="python -m venv .venv; .\\.venv\\Scripts\\Activate.ps1",
                        notes="Run inside repository root.",
                    )
                ],
                verificationSteps=["Open http://localhost:8000/health"],
                troubleshootingNotes=["Use Python 3.11+."],
            ),
            importantFiles=[ImportantFile(path="app/main.py", role="Entry point")],
            suggestedQuestions=["Where is FastAPI initialized?"],
        )

    captured_chunks = []

    def fake_stream_chat(repo_context, retrieved_chunks, messages, question, active_file=None):
        captured_chunks.extend(retrieved_chunks)
        yield "FastAPI is initialized "
        yield "in `app/main.py`."

    monkeypatch.setattr(repo_routes, "parse_github_url_details", fake_parse_details)
    monkeypatch.setattr(repo_routes, "generate_repo_overview", fake_generate_overview)
    monkeypatch.setattr(repo_routes, "stream_repo_chat", fake_stream_chat)

    client = TestClient(app)

    # 1. Analyze repo via SSE (clones locally, scans disk, reads files, indexes ChromaDB)
    analyze_res = client.post("/api/repo/analyze", json={"url": "https://github.com/octo/demo"})
    assert analyze_res.status_code == 200
    events = _parse_sse_events(analyze_res.text)
    stages = [e["stage"] for e in events if e["type"] == "progress"]
    assert stages == [
        "fetching_info",
        "exploring_structure",
        "analyzing_code",
        "generating_overview",
        "preparing_assistant",
    ]
    complete_event = events[-1]
    assert complete_event["type"] == "complete"
    analysis = complete_event["data"]
    assert analysis["id"] == "octo/demo@main"
    assert analysis["architectureDiagram"].startswith("flowchart TD")
    assert "```" not in analysis["architectureDiagram"]
    assert len(analysis["gettingStarted"]["systemSteps"]) == 1
    assert rag.has_repository("octo/demo@main") is True

    # 2. Read file strictly from local disk clone
    file_res = client.get(
        "/api/repo/file",
        params={"owner": "octo", "repo": "demo", "branch": "main", "path": "app/main.py"},
    )
    assert file_res.status_code == 200
    assert "FastAPI" in file_res.json()["content"]

    # Path traversal via API must fail cleanly with 400
    traversal_res = client.get(
        "/api/repo/file",
        params={"owner": "octo", "repo": "demo", "branch": "main", "path": "../../secret.txt"},
    )
    assert traversal_res.status_code == 400

    # 3. Chat via SSE using ChromaDB RAG chunks
    chat_res = client.post(
        "/api/repo/chat",
        json={
            "repoContext": {
                "fullName": "octo/demo",
                "description": "Demo repo",
                "primaryLanguage": "Python",
                "defaultBranch": "main",
                "overview": analysis["overview"],
                "flatPaths": analysis["flatPaths"],
                "keyFiles": analysis["keyFiles"],
            },
            "messages": [],
            "question": "How does FastAPI and ChromaDB RAG work here?",
            "activeFile": None,
        },
    )
    assert chat_res.status_code == 200
    chat_events = _parse_sse_events(chat_res.text)
    deltas = [e["text"] for e in chat_events if e["type"] == "delta"]
    assert "".join(deltas) == "FastAPI is initialized in `app/main.py`."
    assert chat_events[-1]["type"] == "done"
    assert len(captured_chunks) > 0
