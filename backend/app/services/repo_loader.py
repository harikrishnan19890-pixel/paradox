from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
from urllib.parse import urlparse

from app.schemas import LanguageBreakdown, RepoNode

SAFE_NAME_RE = re.compile(r"^[A-Za-z0-9_.-]+$")
SAFE_BRANCH_RE = re.compile(r"^[A-Za-z0-9_./-]+$")

SKIP_DIRS = {
    ".git",
    "node_modules",
    "venv",
    ".venv",
    "__pycache__",
    "dist",
    "build",
    ".next",
    "target",
    "vendor",
    ".idea",
    ".vscode",
    "coverage",
    ".pytest_cache",
}

SKIP_BINARY_EXT = {
    "png", "jpg", "jpeg", "gif", "webp", "ico", "svg", "woff", "woff2", "ttf",
    "eot", "otf", "pdf", "zip", "tar", "gz", "mp4", "mp3", "wav", "exe", "dll",
    "so", "dylib", "lock", "bin", "pyc",
}

SKIP_LOCK_SUFFIXES = (
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    ".min.js",
    ".min.css",
)

IMPORTANT_FILE_PATTERNS = [
    re.compile(r"^readme(\.[a-z]+)?$", re.IGNORECASE),
    re.compile(r"^package\.json$", re.IGNORECASE),
    re.compile(r"^requirements\.txt$", re.IGNORECASE),
    re.compile(r"^pyproject\.toml$", re.IGNORECASE),
    re.compile(r"^cargo\.toml$", re.IGNORECASE),
    re.compile(r"^go\.mod$", re.IGNORECASE),
    re.compile(r"^pom\.xml$", re.IGNORECASE),
    re.compile(r"^build\.gradle(\.kts)?$", re.IGNORECASE),
    re.compile(r"^composer\.json$", re.IGNORECASE),
    re.compile(r"^gemfile$", re.IGNORECASE),
    re.compile(r"^dockerfile$", re.IGNORECASE),
    re.compile(r"^docker-compose\.ya?ml$", re.IGNORECASE),
    re.compile(r"^tsconfig(\..+)?\.json$", re.IGNORECASE),
    re.compile(r"^vite\.config\.(ts|js|mjs)$", re.IGNORECASE),
    re.compile(r"^next\.config\.(ts|js|mjs)$", re.IGNORECASE),
    re.compile(r"^webpack\.config\.(ts|js)$", re.IGNORECASE),
    re.compile(r"^\.env\.example$", re.IGNORECASE),
    re.compile(r"^(src/)?(main|app|index|server)\.(ts|tsx|js|jsx|py|go|rs|java)$", re.IGNORECASE),
    re.compile(r"^app/(main|__init__|routes|models)\.(py|ts|tsx)$", re.IGNORECASE),
]

LANGUAGE_MAP = {
    "ts": "typescript",
    "tsx": "tsx",
    "js": "javascript",
    "jsx": "jsx",
    "py": "python",
    "json": "json",
    "md": "markdown",
    "css": "css",
    "html": "html",
    "yml": "yaml",
    "yaml": "yaml",
    "toml": "toml",
    "rs": "rust",
    "go": "go",
    "java": "java",
    "sh": "bash",
    "sql": "sql",
    "txt": "text",
}

DISPLAY_LANGUAGE_MAP = {
    "py": "Python",
    "ts": "TypeScript",
    "tsx": "TypeScript",
    "js": "JavaScript",
    "jsx": "JavaScript",
    "go": "Go",
    "rs": "Rust",
    "java": "Java",
    "rb": "Ruby",
    "php": "PHP",
    "cs": "C#",
    "cpp": "C++",
    "c": "C",
    "html": "HTML",
    "css": "CSS",
    "scss": "SCSS",
    "sh": "Shell",
    "sql": "SQL",
}


class RepoLoadError(Exception):
    """Structured error raised when validating, cloning, or reading a repository."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


@dataclass(frozen=True)
class ParsedGitHubRepo:
    owner: str
    repo: str
    branch: Optional[str]
    clone_url: str
    html_url: str


@dataclass(frozen=True)
class ClonedRepoInfo:
    repo_key: str
    repo_dir: Path
    owner: str
    repo: str
    branch: str
    commit_sha: str
    updated_at: str
    clone_url: str
    html_url: str


@dataclass(frozen=True)
class ScannedRepository:
    tree: list[RepoNode]
    total_files: int
    total_folders: int
    flat_paths: list[str]
    languages_breakdown: list[LanguageBreakdown]
    primary_language: str
    description: str
    license_name: Optional[str]


@dataclass(frozen=True)
class RawFileResult:
    content: str
    size: int
    is_binary: bool
    truncated: bool


def parse_github_url_details(raw_url: str) -> Optional[ParsedGitHubRepo]:
    """Validate and parse a GitHub URL (supports .git and /tree/<branch>[/<subpath>])."""
    trimmed = raw_url.strip()
    if not trimmed or any(ch.isspace() for ch in trimmed):
        return None

    normalized = trimmed
    if not re.match(r"^https?://", normalized, re.IGNORECASE):
        if re.match(r"^github\.com/", normalized, re.IGNORECASE):
            normalized = f"https://{normalized}"
        else:
            return None

    try:
        parsed = urlparse(normalized)
        if parsed.scheme.lower() not in {"http", "https"}:
            return None
        host = (parsed.hostname or "").lower()
        if host not in {"github.com", "www.github.com"}:
            return None
        if parsed.username or parsed.password or parsed.query or parsed.fragment:
            return None

        parts = [seg for seg in parsed.path.split("/") if seg]
        if len(parts) < 2:
            return None

        owner = parts[0]
        repo = re.sub(r"\.git$", "", parts[1], flags=re.IGNORECASE)
        if (
            owner in {".", ".."}
            or repo in {".", ".."}
            or not SAFE_NAME_RE.match(owner)
            or not SAFE_NAME_RE.match(repo)
        ):
            return None

        branch: Optional[str] = None
        if len(parts) >= 4 and parts[2] == "tree":
            candidate_branch = parts[3]
            if (
                candidate_branch
                and not candidate_branch.startswith("-")
                and ".." not in candidate_branch
                and SAFE_BRANCH_RE.match(candidate_branch)
            ):
                branch = candidate_branch
            else:
                return None

        return ParsedGitHubRepo(
            owner=owner,
            repo=repo,
            branch=branch,
            clone_url=f"https://github.com/{owner}/{repo}.git",
            html_url=f"https://github.com/{owner}/{repo}",
        )
    except Exception:
        return None


def parse_github_url(raw_url: str) -> Optional[tuple[str, str]]:
    """Parse a GitHub URL into (owner, repo) or return None if invalid."""
    details = parse_github_url_details(raw_url)
    if not details:
        return None
    return details.owner, details.repo


def compute_repo_key(owner: str, repo: str, branch: Optional[str] = None) -> str:
    """Return deterministic 16-char hash key for local repository cache directories."""
    raw = f"{owner.lower()}/{repo.lower()}:{branch or 'default'}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def _force_remove_readonly(func, path, _exc_info) -> None:
    """Windows helper so shutil.rmtree can remove read-only .git pack files."""
    try:
        os.chmod(path, stat.S_IWRITE)
        func(path)
    except Exception:
        pass


def _remove_dir_safe(path: Path) -> None:
    if path.exists():
        shutil.rmtree(path, onerror=_force_remove_readonly)


def _scrub_token_text(text: str, token: str) -> str:
    cleaned = re.sub(r"AUTHORIZATION:\s*basic\s+\S+", "AUTHORIZATION: basic [REDACTED]", text, flags=re.IGNORECASE)
    if token:
        cleaned = cleaned.replace(token, "[REDACTED]")
    return cleaned


def _run_git(
    args: list[str],
    timeout_sec: int,
    token: str = "",
) -> subprocess.CompletedProcess[str]:
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0"}
    try:
        return subprocess.run(
            ["git", *args],
            env=env,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout_sec,
            check=False,
        )
    except FileNotFoundError as exc:
        raise RepoLoadError(
            500,
            "GIT_NOT_FOUND",
            "Git CLI is not installed or not available on PATH.",
        ) from exc
    except subprocess.TimeoutExpired as exc:
        raise RepoLoadError(
            408,
            "CLONE_TIMEOUT",
            f"Cloning repository timed out after {timeout_sec}s.",
        ) from exc


def clone_repository(
    parsed: ParsedGitHubRepo,
    repos_dir: Path,
    github_token: str = "",
    timeout_sec: int = 180,
    force_reindex: bool = False,
) -> ClonedRepoInfo:
    """Shallow-clone a GitHub repository (--depth 1) or reuse a cached local clone."""
    repos_dir.mkdir(parents=True, exist_ok=True)
    repo_key = compute_repo_key(parsed.owner, parsed.repo, parsed.branch)
    repo_dir = repos_dir / repo_key

    if force_reindex or not (repo_dir / ".git").is_dir():
        _remove_dir_safe(repo_dir)

        cmd: list[str] = ["-c", "core.longpaths=true"]
        clean_token = github_token.strip()
        if clean_token:
            b64 = base64.b64encode(f"x-access-token:{clean_token}".encode("utf-8")).decode("ascii")
            cmd.extend(["-c", f"http.https://github.com/.extraheader=AUTHORIZATION: basic {b64}"])

        cmd.extend(["clone", "--quiet", "--depth", "1", "--single-branch"])
        if parsed.branch:
            cmd.extend(["--branch", parsed.branch])
        cmd.extend(["--", parsed.clone_url, str(repo_dir)])

        result = _run_git(cmd, timeout_sec=timeout_sec, token=clean_token)
        if result.returncode != 0:
            _remove_dir_safe(repo_dir)
            raw_stderr = _scrub_token_text(result.stderr or result.stdout or "", clean_token)
            meaningful_lines = [
                line.strip()
                for line in raw_stderr.splitlines()
                if line.strip()
                and not line.strip().startswith(("Cloning into", "Updating files:", "Receiving objects:", "Resolving deltas:", "Enumerating objects:", "Counting objects:", "Compressing objects:"))
            ]
            stderr = "\n".join(meaningful_lines) if meaningful_lines else raw_stderr.strip()
            lower = stderr.lower()
            if "authentication failed" in lower or "could not read username" in lower or "invalid username or password" in lower:
                raise RepoLoadError(
                    401,
                    "UNAUTHORIZED",
                    "Repository requires authentication or the configured GitHub token failed.",
                )
            if "not found" in lower or "does not appear to be a git repository" in lower or "remote branch" in lower:
                raise RepoLoadError(
                    404,
                    "REPO_NOT_FOUND",
                    "Repository or branch not found (or is private). Verify the URL or add a GitHub token in Settings.",
                )
            raise RepoLoadError(
                500,
                "CLONE_ERROR",
                f"Git clone failed: {stderr[-350:] or 'Unknown error'}",
            )

    branch_res = _run_git(["-C", str(repo_dir), "rev-parse", "--abbrev-ref", "HEAD"], timeout_sec=15)
    branch = branch_res.stdout.strip() if branch_res.returncode == 0 and branch_res.stdout.strip() else (parsed.branch or "main")
    if branch == "HEAD":
        branch = parsed.branch or "main"

    sha_res = _run_git(["-C", str(repo_dir), "rev-parse", "HEAD"], timeout_sec=15)
    commit_sha = sha_res.stdout.strip() if sha_res.returncode == 0 else ""

    date_res = _run_git(["-C", str(repo_dir), "log", "-1", "--format=%cI"], timeout_sec=15)
    updated_at = (
        date_res.stdout.strip()
        if date_res.returncode == 0 and date_res.stdout.strip()
        else datetime.now(timezone.utc).isoformat()
    )

    return ClonedRepoInfo(
        repo_key=repo_key,
        repo_dir=repo_dir,
        owner=parsed.owner,
        repo=parsed.repo,
        branch=branch,
        commit_sha=commit_sha,
        updated_at=updated_at,
        clone_url=parsed.clone_url,
        html_url=parsed.html_url,
    )


def is_important_path(file_path: str) -> bool:
    """Return True if the file path matches common manifests, docs, or entrypoints."""
    base = file_path.split("/")[-1]
    return any(p.match(file_path) or p.match(base) for p in IMPORTANT_FILE_PATTERNS)


def _detect_local_license(repo_dir: Path) -> Optional[str]:
    for candidate in ("LICENSE", "LICENSE.md", "LICENSE.txt", "COPYING"):
        p = repo_dir / candidate
        if p.is_file():
            try:
                head = p.read_text(encoding="utf-8", errors="ignore")[:600].lower()
                if "mit license" in head or "permission is hereby granted, free of charge" in head:
                    return "MIT"
                if "apache license" in head and "2.0" in head:
                    return "Apache-2.0"
                if "gnu general public license" in head:
                    return "GPL"
                if "bsd" in head:
                    return "BSD"
                return "LICENSE"
            except Exception:
                return "LICENSE"
    return None


def _detect_local_description(repo_dir: Path, owner: str, repo: str) -> str:
    pkg = repo_dir / "package.json"
    if pkg.is_file():
        try:
            data = json.loads(pkg.read_text(encoding="utf-8", errors="ignore"))
            desc = str(data.get("description") or "").strip()
            if desc:
                return desc
        except Exception:
            pass

    pyproject = repo_dir / "pyproject.toml"
    if pyproject.is_file():
        try:
            content = pyproject.read_text(encoding="utf-8", errors="ignore")
            m = re.search(r'^description\s*=\s*"([^"]+)"', content, flags=re.MULTILINE)
            if m and m.group(1).strip():
                return m.group(1).strip()
        except Exception:
            pass

    for readme_name in ("README.md", "readme.md", "README.rst", "README.txt", "README"):
        rp = repo_dir / readme_name
        if rp.is_file():
            try:
                for line in rp.read_text(encoding="utf-8", errors="ignore").splitlines():
                    stripped = line.strip()
                    if stripped and not stripped.startswith("#") and not stripped.startswith("![") and not stripped.startswith("<"):
                        return stripped[:220]
            except Exception:
                pass

    return f"Local shallow clone of {owner}/{repo}"


def scan_local_repository(
    repo_dir: Path,
    owner: str,
    repo: str,
) -> ScannedRepository:
    """Walk a local cloned repository directory to build tree, paths, and language stats."""
    root: list[RepoNode] = []
    folder_map: dict[str, RepoNode] = {}
    total_files = 0
    total_folders = 0
    flat_paths: list[str] = []
    lang_bytes: dict[str, int] = {}

    def ensure_folder(folder_rel: str) -> RepoNode:
        nonlocal total_folders
        existing = folder_map.get(folder_rel)
        if existing is not None:
            return existing
        parts = folder_rel.split("/")
        node = RepoNode(name=parts[-1], path=folder_rel, type="tree", children=[])
        folder_map[folder_rel] = node
        total_folders += 1
        if len(parts) == 1:
            root.append(node)
        else:
            parent = ensure_folder("/".join(parts[:-1]))
            if parent.children is None:
                parent.children = []
            parent.children.append(node)
        return node

    resolved_root = repo_dir.resolve()
    for current_root, dirs, files in os.walk(resolved_root):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS and not d.startswith(".git"))
        files = sorted(files)

        rel_dir = Path(current_root).resolve().relative_to(resolved_root)
        rel_dir_posix = "" if rel_dir == Path(".") else rel_dir.as_posix()
        if rel_dir_posix:
            ensure_folder(rel_dir_posix)

        for fname in files:
            fpath = Path(current_root) / fname
            if fpath.is_symlink():
                continue
            rel_posix = f"{rel_dir_posix}/{fname}" if rel_dir_posix else fname
            try:
                size = fpath.stat().st_size
            except OSError:
                size = 0

            total_files += 1
            flat_paths.append(rel_posix)

            ext = fname.rsplit(".", 1)[-1].lower() if "." in fname else ""
            if ext in DISPLAY_LANGUAGE_MAP and size > 0:
                lang_name = DISPLAY_LANGUAGE_MAP[ext]
                lang_bytes[lang_name] = lang_bytes.get(lang_name, 0) + size

            node = RepoNode(
                name=fname,
                path=rel_posix,
                type="blob",
                size=size,
                isImportant=is_important_path(rel_posix),
            )
            if not rel_dir_posix:
                root.append(node)
            else:
                parent = ensure_folder(rel_dir_posix)
                if parent.children is None:
                    parent.children = []
                parent.children.append(node)

    def sort_nodes(nodes: list[RepoNode]) -> None:
        nodes.sort(key=lambda n: (0 if n.type == "tree" else 1, n.name.lower()))
        for node in nodes:
            if node.children:
                sort_nodes(node.children)

    sort_nodes(root)
    flat_paths.sort()

    total_lang_bytes = sum(lang_bytes.values())
    sorted_langs = sorted(lang_bytes.items(), key=lambda kv: kv[1], reverse=True)[:6]
    languages_breakdown = [
        LanguageBreakdown(
            name=name,
            bytes=b,
            percentage=round((b / total_lang_bytes) * 1000) / 10 if total_lang_bytes > 0 else 0.0,
        )
        for name, b in sorted_langs
    ]
    primary_language = languages_breakdown[0].name if languages_breakdown else "Multiple"

    return ScannedRepository(
        tree=root,
        total_files=total_files,
        total_folders=total_folders,
        flat_paths=flat_paths,
        languages_breakdown=languages_breakdown,
        primary_language=primary_language,
        description=_detect_local_description(repo_dir, owner, repo),
        license_name=_detect_local_license(repo_dir),
    )


def select_files_to_fetch(flat_paths: list[str], limit: int = 24) -> list[str]:
    """Rank repository files by importance and return top candidate text files to read."""

    def priority_score(path_str: str) -> int:
        lower = path_str.lower()
        ext = lower.rsplit(".", 1)[-1] if "." in lower else ""
        if ext in SKIP_BINARY_EXT or any(lower.endswith(sfx) for sfx in SKIP_LOCK_SUFFIXES):
            return -1
        if re.match(r"^readme(\.md|\.txt)?$", lower):
            return 100
        if re.match(r"^(package\.json|pyproject\.toml|requirements\.txt|cargo\.toml|go\.mod|pom\.xml)$", lower):
            return 95
        if re.match(r"^(dockerfile|docker-compose\.ya?ml|\.env\.example|tsconfig\.json|vite\.config\.\w+|next\.config\.\w+)$", lower):
            return 85
        if re.match(r"^(src/)?(main|app|index|server|routes|api|config)\.(ts|tsx|js|jsx|py|go|rs)$", lower):
            return 80
        if re.match(r"^app/(main|__init__|api|routes|core|config)\.(py|ts|tsx)$", lower):
            return 78
        if is_important_path(path_str):
            return 70
        depth = len(path_str.split("/"))
        if depth <= 2 and re.search(r"\.(ts|tsx|js|jsx|py|go|rs|java|rb|php)$", lower):
            return 55
        if depth <= 4 and re.search(r"\.(ts|tsx|js|jsx|py|go|rs|java|md)$", lower):
            return 42
        return 10

    scored = [(p, priority_score(p)) for p in flat_paths]
    eligible = [item for item in scored if item[1] >= 40]
    eligible.sort(key=lambda item: (-item[1], len(item[0])))
    return [item[0] for item in eligible[:limit]]


def read_file_from_clone(
    repo_dir: Path,
    rel_path: str,
    max_file_size_kb: int = 250,
) -> RawFileResult:
    """Safely read a file from a cloned repository directory with strict path containment."""
    clean_rel = rel_path.strip().lstrip("/\\")
    if not clean_rel:
        raise RepoLoadError(400, "INVALID_PATH", "File path cannot be empty.")

    repo_root = repo_dir.resolve()
    target = (repo_root / clean_rel).resolve()
    if not target.is_relative_to(repo_root):
        raise RepoLoadError(400, "INVALID_PATH", "Invalid file path outside repository root.")
    if not target.exists() or not target.is_file():
        raise RepoLoadError(404, "FILE_NOT_FOUND", f'File "{rel_path}" not found in repository.')

    raw_bytes = target.read_bytes()
    if b"\x00" in raw_bytes[:4096]:
        return RawFileResult(content="", size=len(raw_bytes), is_binary=True, truncated=False)

    max_bytes = max(1, max_file_size_kb) * 1024
    truncated = len(raw_bytes) > max_bytes
    text = raw_bytes[:max_bytes].decode("utf-8", errors="replace")
    return RawFileResult(content=text, size=len(raw_bytes), is_binary=False, truncated=truncated)


def resolve_or_clone_repo_dir(
    repos_dir: Path,
    owner: str,
    repo: str,
    branch: Optional[str],
    github_token: str = "",
    timeout_sec: int = 90,
) -> Path:
    """Locate an existing local clone (matching branch or default) or shallow-clone it."""
    if not SAFE_NAME_RE.match(owner) or not SAFE_NAME_RE.match(repo):
        raise RepoLoadError(400, "INVALID_URL", "Invalid repository owner or name.")

    candidates = [repos_dir / compute_repo_key(owner, repo, None)]
    if branch:
        candidates.insert(0, repos_dir / compute_repo_key(owner, repo, branch))

    for candidate in candidates:
        if (candidate / ".git").is_dir():
            return candidate

    parsed = ParsedGitHubRepo(
        owner=owner,
        repo=repo,
        branch=branch or None,
        clone_url=f"https://github.com/{owner}/{repo}.git",
        html_url=f"https://github.com/{owner}/{repo}",
    )
    info = clone_repository(
        parsed=parsed,
        repos_dir=repos_dir,
        github_token=github_token,
        timeout_sec=timeout_sec,
        force_reindex=False,
    )
    return info.repo_dir


def infer_language(file_path: str) -> str:
    """Infer a display/syntax language identifier from a file extension."""
    if "." not in file_path:
        return "text"
    ext = file_path.rsplit(".", 1)[-1].lower()
    return LANGUAGE_MAP.get(ext, "text")
