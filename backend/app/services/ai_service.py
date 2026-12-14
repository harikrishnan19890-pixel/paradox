from __future__ import annotations

import re
from collections.abc import Iterator

from google import genai
from google.genai import types

from app.config import Settings, get_settings
from app.schemas import (
    ActiveFileContext,
    ChatMessageInput,
    KeyFileSnippet,
    RepoChatContext,
    StructuredRepoAnalysisPayload,
)
from app.services.rag_service import RetrievedChunk


def get_gemini_client(settings: Settings | None = None) -> genai.Client:
    """Create a configured Google GenAI client."""
    cfg = settings or get_settings()
    if not cfg.gemini_api_key or cfg.gemini_api_key == "MY_GEMINI_API_KEY":
        raise ValueError(
            "GEMINI_API_KEY is not configured. Please add your Gemini API key in backend/.env."
        )
    return genai.Client(api_key=cfg.gemini_api_key)


def format_gemini_error(err: Exception) -> dict[str, str]:
    """Normalize Gemini / RAG errors into frontend-friendly error codes and messages."""
    raw = str(err)
    if "GEMINI_API_KEY" in raw:
        return {"code": "MISSING_API_KEY", "message": raw}
    if any(tok in raw for tok in ("PERMISSION_DENIED", "API_KEY_INVALID", "403", "400")):
        return {
            "code": "AI_AUTH_ERROR",
            "message": "Gemini API authentication failed. Please verify GEMINI_API_KEY in backend/.env.",
        }
    if "RESOURCE_EXHAUSTED" in raw or "429" in raw:
        return {
            "code": "AI_RATE_LIMIT",
            "message": "AI service rate limit reached. Please try again in a moment.",
        }
    return {
        "code": "AI_ERROR",
        "message": f"AI analysis failed: {raw[:220]}",
    }


def sanitize_mermaid_diagram(raw: str, full_name: str) -> str:
    """Strip markdown code fences and ensure a valid Mermaid diagram header."""
    cleaned = (raw or "").strip()
    fence_match = re.match(r"^```(?:mermaid)?\s*\n([\s\S]*?)\n```$", cleaned, re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()
    elif cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:mermaid)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned).strip()

    valid_starts = ("flowchart ", "graph ", "sequenceDiagram", "classDiagram", "stateDiagram")
    if not cleaned or not any(cleaned.startswith(prefix) for prefix in valid_starts):
        safe_name = full_name.replace('"', "'")
        return (
            "flowchart TD\n"
            f'  Repo["{safe_name}"] --> Core["Core Application Modules"]\n'
            '  Core --> Config["Configuration & Dependencies"]\n'
            '  Core --> Output["Runtime / API / CLI Output"]'
        )
    return cleaned


def generate_repo_overview(
    full_name: str,
    description: str,
    primary_language: str,
    topics: list[str],
    default_branch: str,
    total_files: int,
    flat_paths: list[str],
    key_files: list[KeyFileSnippet],
    client: genai.Client | None = None,
) -> StructuredRepoAnalysisPayload:
    """Generate structured repository overview, stack, setup guide, and questions."""
    settings = get_settings()
    ai = client or get_gemini_client(settings)

    tree_summary = "\n".join(flat_paths[:220])
    files_context = "\n\n".join(
        f"--- FILE: {f.path} ({f.size} bytes) ---\n{f.content}" for f in key_files
    )

    prompt = (
        "Analyze this GitHub repository accurately using ONLY the provided metadata, "
        "directory tree, and source files. Do not invent features or files that are not evidenced below.\n\n"
        f"Repository: {full_name}\n"
        f"Description: {description or 'None provided'}\n"
        f"Primary Language: {primary_language or 'Unknown'}\n"
        f"Topics: {', '.join(topics) if topics else 'None'}\n"
        f"Default Branch: {default_branch}\n"
        f"Total Files: {total_files}\n\n"
        "Directory Tree (first 220 files):\n"
        f"{tree_summary}\n\n"
        "Key File Contents:\n"
        f"{files_context}"
    )

    system_instruction = (
        "You are RepoMind, an expert software architect analyzing a GitHub codebase for developers.\n"
        "Produce accurate, clear, well-structured technical documentation grounded strictly in the repository files provided.\n"
        'For "overview", write clean Markdown with clear headings '
        "(## Purpose & Problem Solved, ## Core Features, ## Architecture & Data Flow, ## Key Modules & Responsibilities), "
        "bullet points, and inline code references (`path/to/file`).\n\n"
        'For "architectureDiagram", produce a complete, valid Mermaid diagram (`flowchart TD` or `flowchart LR`) '
        "showing the repository's real architecture and end-to-end execution/data workflow (clients/UI/CLI, entrypoints, "
        "routers/controllers, core services, databases/caches/external APIs) using actual module and file names.\n"
        "Strict Mermaid syntax rules for architectureDiagram:\n"
        "- Return raw Mermaid text ONLY (no ```mermaid markdown fences).\n"
        "- Start with `flowchart TD` or `flowchart LR`.\n"
        "- Use simple alphanumeric node IDs (e.g., `Client`, `Router`, `Service1`, `DB`).\n"
        '- Always wrap node labels in double quotes inside brackets, e.g., `Router["FastAPI Router (/repo/analyze)"]`, '
        "and avoid HTML tags (`<br>`, `<b>`) or unescaped double quotes inside labels.\n"
        "- Use 6 to 14 meaningful nodes and optional `subgraph` groups so the workflow is clear.\n\n"
        'For "gettingStarted", provide complete, practical instructions to run this repository on a developer\'s local system:\n'
        '- "cloneCommand": exact `git clone https://github.com/... && cd ...` command.\n'
        '- "systemSteps": 4 to 6 ordered steps (`title`, `description`, `command`, `windowsCommand`, `notes`) walking through: '
        "1) Clone repository, 2) Runtime/virtual environment setup, 3) Install dependencies, 4) Environment variables/config, "
        "5) Start/run the project, 6) Verify it works. Populate `windowsCommand` with exact PowerShell commands whenever Windows differs "
        "(e.g. `.venv\\Scripts\\Activate.ps1`, `Copy-Item .env.example .env`) or leave empty if identical to `command`.\n"
        '- "verificationSteps": concrete checks (URL, health endpoint, CLI help, or test command) to confirm it works locally.\n'
        '- "troubleshootingNotes": 2 to 3 concise system/platform tips (ports, required keys, native build/runtime prerequisites).'
    )

    response = ai.models.generate_content(
        model=settings.gemini_model,
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=system_instruction,
            response_mime_type="application/json",
            response_schema=StructuredRepoAnalysisPayload,
        ),
    )

    raw_text = (response.text or "{}").strip()
    return StructuredRepoAnalysisPayload.model_validate_json(raw_text)


def stream_repo_chat(
    repo_context: RepoChatContext,
    retrieved_chunks: list[RetrievedChunk],
    messages: list[ChatMessageInput],
    question: str,
    active_file: ActiveFileContext | None = None,
    client: genai.Client | None = None,
) -> Iterator[str]:
    """Stream a RAG-grounded answer for a user question about a repository."""
    settings = get_settings()
    ai = client or get_gemini_client(settings)

    rag_section = "\n\n".join(
        f"### Retrieved Context: `{chunk.file_path}` (lines {chunk.start_line}-{chunk.end_line})\n"
        f"```{chunk.language}\n{chunk.content}\n```"
        for chunk in retrieved_chunks
    )

    fallback_files_section = ""
    if not retrieved_chunks and repo_context.keyFiles:
        fallback_files_section = "\n\n".join(
            f"### File: `{f.path}`\n```\n{f.content[:6000]}\n```"
            for f in repo_context.keyFiles
        )

    active_file_section = ""
    if active_file and active_file.content:
        active_file_section = (
            f"\nCurrently Viewed File (`{active_file.path}`):\n"
            f"```\n{active_file.content[:8000]}\n```\n"
        )

    tree_paths = "\n".join((repo_context.flatPaths or [])[:300])
    context_blocks = rag_section or fallback_files_section or "(No code chunks retrieved.)"

    system_instruction = (
        f'You are RepoMind, an expert codebase AI assistant helping a developer understand the GitHub repository "{repo_context.fullName}".\n'
        "Answer questions accurately and concisely based on the ChromaDB retrieved code chunks, repository overview, and source files below.\n"
        "Rules:\n"
        "- Cite specific file paths (in `backticks`), line ranges, symbols, functions, and modules from the repository.\n"
        "- Include clean, properly fenced code blocks with language identifiers when code snippets help explain the answer.\n"
        "- Maintain conversational context across follow-up questions.\n"
        "- If a specific file isn't in the retrieved context, mention what you can infer from the directory tree and suggest clicking that file in the Repository Structure explorer if the user wants line-by-line inspection. Never fabricate source code or claim a file contains logic you haven't seen.\n\n"
        "Repository Metadata:\n"
        f"- Name: {repo_context.fullName}\n"
        f"- Primary Language: {repo_context.primaryLanguage}\n"
        f"- Default Branch: {repo_context.defaultBranch}\n"
        f"- Description: {repo_context.description}\n\n"
        f"Repository Overview:\n{repo_context.overview}\n\n"
        f"File Tree (up to 300 paths):\n{tree_paths}\n\n"
        f"ChromaDB Retrieved Code Context:\n{context_blocks}\n"
        f"{active_file_section}"
    )

    history = [
        types.Content(
            role="model" if m.role == "assistant" else "user",
            parts=[types.Part.from_text(text=m.content)],
        )
        for m in messages[-12:]
    ]

    chat = ai.chats.create(
        model=settings.gemini_model,
        history=history,
        config=types.GenerateContentConfig(system_instruction=system_instruction),
    )

    for chunk in chat.send_message_stream(question.strip()):
        if chunk.text:
            yield chunk.text
