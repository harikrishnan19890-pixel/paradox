from __future__ import annotations

import os
import tempfile
from dataclasses import dataclass
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


@dataclass(frozen=True)
class Settings:
    """Application configuration loaded from environment variables."""

    gemini_api_key: str
    gemini_model: str
    gemini_embedding_model: str
    github_token: str
    chroma_persist_dir: Path
    repos_dir: Path
    git_clone_timeout_sec: int
    max_file_size_kb: int
    allowed_origins: list[str]


def get_settings() -> Settings:
    """Return the current environment-backed settings, prioritizing backend/.env."""
    load_dotenv(BASE_DIR / ".env", override=True)
    raw_origins = os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000",
    )
    origins = [origin.strip() for origin in raw_origins.split(",") if origin.strip()]
    chroma_dir = Path(os.getenv("CHROMA_PERSIST_DIR", str(BASE_DIR / "chroma_data")))
    if not chroma_dir.is_absolute():
        chroma_dir = BASE_DIR / chroma_dir

    default_repos_dir = Path(tempfile.gettempdir()) / "repomind_repos"
    repos_dir = Path(os.getenv("REPOS_DIR", str(default_repos_dir)))
    if not repos_dir.is_absolute():
        repos_dir = BASE_DIR / repos_dir

    return Settings(
        gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
        gemini_model=(
            os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip()
            or "gemini-3.5-flash-lite"
        ),
        gemini_embedding_model=(
            os.getenv("GEMINI_EMBEDDING_MODEL", "gemini-embedding-001").strip()
            or "gemini-embedding-001"
        ),
        github_token=os.getenv("GITHUB_TOKEN", "").strip(),
        chroma_persist_dir=chroma_dir,
        repos_dir=repos_dir,
        git_clone_timeout_sec=int(os.getenv("GIT_CLONE_TIMEOUT_SEC", "180")),
        max_file_size_kb=int(os.getenv("MAX_FILE_SIZE_KB", "250")),
        allowed_origins=origins,
    )
