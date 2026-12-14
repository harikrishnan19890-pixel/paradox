from __future__ import annotations

from dataclasses import dataclass

from app.schemas import KeyFileSnippet
from app.services.github_service import infer_language


@dataclass(frozen=True)
class CodeChunk:
    """A single indexed text chunk from a repository file or overview."""

    chunk_id: str
    repo_id: str
    file_path: str
    start_line: int
    end_line: int
    language: str
    content: str


def chunk_text_file(
    repo_id: str,
    file_path: str,
    content: str,
    language: str,
    max_lines: int = 70,
    overlap_lines: int = 12,
    max_chars: int = 2400,
) -> list[CodeChunk]:
    """Split source or markdown text into overlapping line-bounded chunks for RAG."""
    stripped = content.strip()
    if not stripped:
        return []

    lines = content.splitlines()
    chunks: list[CodeChunk] = []
    start = 0
    idx = 0
    total_lines = len(lines)

    while start < total_lines:
        end = min(total_lines, start + max_lines)
        window = lines[start:end]

        # Enforce character ceiling while preserving whole lines when possible
        text = "\n".join(window)
        while len(text) > max_chars and len(window) > 1:
            window = window[:-1]
            text = "\n".join(window)

        actual_end = start + len(window)
        if text.strip():
            chunks.append(
                CodeChunk(
                    chunk_id=f"{repo_id}::{file_path}::chunk_{idx}",
                    repo_id=repo_id,
                    file_path=file_path,
                    start_line=start + 1,
                    end_line=actual_end,
                    language=language,
                    content=text,
                )
            )
            idx += 1

        if actual_end >= total_lines:
            break

        step = max(1, len(window) - overlap_lines)
        start += step

    return chunks


def chunk_repository_documents(
    repo_id: str,
    overview: str,
    files: list[KeyFileSnippet],
) -> list[CodeChunk]:
    """Chunk the generated overview plus all fetched repository files."""
    chunks: list[CodeChunk] = []
    if overview.strip():
        chunks.extend(
            chunk_text_file(
                repo_id=repo_id,
                file_path="REPOMIND_OVERVIEW.md",
                content=overview,
                language="markdown",
            )
        )

    for snippet in files:
        chunks.extend(
            chunk_text_file(
                repo_id=repo_id,
                file_path=snippet.path,
                content=snippet.content,
                language=infer_language(snippet.path),
            )
        )
    return chunks
