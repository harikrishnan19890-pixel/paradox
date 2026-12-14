"""Root ASGI entrypoint shim so `uvicorn main:app` works from backend/."""

from app.main import app, create_app

__all__ = ["app", "create_app"]
