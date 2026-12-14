"""Compatibility wrapper re-exporting local git clone repository loader utilities.

All GitHub REST API (`api.github.com` / `raw.githubusercontent.com`) calls have been
replaced with local shallow `git clone --depth 1` and disk reads in `repo_loader.py`.
"""

from app.services.repo_loader import (
    ClonedRepoInfo,
    ParsedGitHubRepo,
    RawFileResult,
    RepoLoadError,
    ScannedRepository,
    clone_repository,
    compute_repo_key,
    infer_language,
    is_important_path,
    parse_github_url,
    parse_github_url_details,
    read_file_from_clone,
    resolve_or_clone_repo_dir,
    scan_local_repository,
    select_files_to_fetch,
)

GitHubApiError = RepoLoadError

__all__ = [
    "ClonedRepoInfo",
    "GitHubApiError",
    "ParsedGitHubRepo",
    "RawFileResult",
    "RepoLoadError",
    "ScannedRepository",
    "clone_repository",
    "compute_repo_key",
    "infer_language",
    "is_important_path",
    "parse_github_url",
    "parse_github_url_details",
    "read_file_from_clone",
    "resolve_or_clone_repo_dir",
    "scan_local_repository",
    "select_files_to_fetch",
]
