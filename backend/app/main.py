from __future__ import annotations

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.routes.repo import router as repo_router


def create_app() -> FastAPI:
    """Construct and configure the FastAPI application."""
    settings = get_settings()
    app = FastAPI(
        title="RepoMind API",
        description="FastAPI + ChromaDB RAG backend for GitHub repository analysis and chat.",
        version="1.0.0",
    )

    @app.exception_handler(HTTPException)
    async def http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": str(exc.detail), "detail": exc.detail},
        )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins or ["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Support both root paths (/health, /repo/*) and /api-prefixed paths (/api/health, /api/repo/*)
    app.include_router(repo_router)
    app.include_router(repo_router, prefix="/api")
    return app


app = create_app()
