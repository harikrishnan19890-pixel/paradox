from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import chromadb
from chromadb.config import Settings as ChromaSettings
from google import genai

from app.config import Settings, get_settings
from app.services.chunker import CodeChunk


@dataclass(frozen=True)
class RetrievedChunk:
    """A single ChromaDB-retrieved repository context chunk."""

    file_path: str
    start_line: int
    end_line: int
    language: str
    content: str
    distance: float


EmbedFunction = Callable[[list[str]], list[list[float]]]


def sanitize_collection_name(repo_id: str) -> str:
    """Convert a repository id into a valid ChromaDB collection name (3-63 chars)."""
    digest = hashlib.sha256(repo_id.lower().encode("utf-8")).hexdigest()[:10]
    slug = re.sub(r"[^a-zA-Z0-9._-]+", "_", repo_id.lower()).strip("._-")
    slug = slug[:40] if slug else "repo"
    return f"rm_{slug}_{digest}"


def create_gemini_embedder(settings: Settings) -> EmbedFunction:
    """Create an embedding function backed by the Google Gemini Embeddings API."""
    if not settings.gemini_api_key or settings.gemini_api_key == "MY_GEMINI_API_KEY":
        raise ValueError(
            "GEMINI_API_KEY is not configured. Please add your Gemini API key in backend/.env."
        )
    client = genai.Client(api_key=settings.gemini_api_key)

    def embed_texts(texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        vectors: list[list[float]] = []
        batch_size = 50
        for i in range(0, len(texts), batch_size):
            batch = texts[i : i + batch_size]
            resp = client.models.embed_content(
                model=settings.gemini_embedding_model,
                contents=batch,
            )
            if not resp.embeddings:
                raise RuntimeError("Gemini embedding API returned no embeddings.")
            vectors.extend(list(emb.values) for emb in resp.embeddings)
        return vectors

    return embed_texts


class ChromaRagService:
    """Persistent ChromaDB vector store manager for per-repository RAG."""

    def __init__(
        self,
        persist_dir: Path | None = None,
        embed_fn: EmbedFunction | None = None,
    ) -> None:
        settings = get_settings()
        target_dir = persist_dir or settings.chroma_persist_dir
        target_dir.mkdir(parents=True, exist_ok=True)
        self._client = chromadb.PersistentClient(
            path=str(target_dir),
            settings=ChromaSettings(
                chroma_api_impl="chromadb.api.segment.SegmentAPI",
                anonymized_telemetry=False,
            ),
        )
        self._embed_fn = embed_fn

    def _get_embedder(self) -> EmbedFunction:
        if self._embed_fn is not None:
            return self._embed_fn
        return create_gemini_embedder(get_settings())

    def has_repository(self, repo_id: str) -> bool:
        """Return True if ChromaDB already holds indexed chunks for this repository."""
        name = sanitize_collection_name(repo_id)
        try:
            col = self._client.get_collection(name=name)
            return col.count() > 0
        except Exception:
            return False

    def index_repository(self, repo_id: str, chunks: list[CodeChunk]) -> int:
        """Replace and index all chunks for a repository inside ChromaDB."""
        name = sanitize_collection_name(repo_id)
        try:
            self._client.delete_collection(name=name)
        except Exception:
            pass

        if not chunks:
            return 0

        collection = self._client.create_collection(
            name=name,
            metadata={"repo_id": repo_id, "hnsw:space": "cosine"},
        )
        embedder = self._get_embedder()
        documents = [c.content for c in chunks]
        embeddings = embedder(documents)

        collection.upsert(
            ids=[c.chunk_id for c in chunks],
            documents=documents,
            embeddings=embeddings,
            metadatas=[
                {
                    "repo_id": c.repo_id,
                    "file_path": c.file_path,
                    "start_line": c.start_line,
                    "end_line": c.end_line,
                    "language": c.language,
                }
                for c in chunks
            ],
        )
        return len(chunks)

    def query_repository(
        self,
        repo_id: str,
        query_text: str,
        top_k: int = 8,
    ) -> list[RetrievedChunk]:
        """Retrieve top-k semantically relevant chunks for a repository question."""
        name = sanitize_collection_name(repo_id)
        try:
            collection = self._client.get_collection(name=name)
        except Exception:
            return []

        count = collection.count()
        if count == 0:
            return []

        embedder = self._get_embedder()
        query_vec = embedder([query_text])[0]
        result = collection.query(
            query_embeddings=[query_vec],
            n_results=min(top_k, count),
            include=["documents", "metadatas", "distances"],
        )

        docs = (result.get("documents") or [[]])[0]
        metas = (result.get("metadatas") or [[]])[0]
        dists = (result.get("distances") or [[]])[0]

        retrieved: list[RetrievedChunk] = []
        for doc, meta, dist in zip(docs, metas, dists):
            meta = meta or {}
            retrieved.append(
                RetrievedChunk(
                    file_path=str(meta.get("file_path", "")),
                    start_line=int(meta.get("start_line", 1)),
                    end_line=int(meta.get("end_line", 1)),
                    language=str(meta.get("language", "text")),
                    content=str(doc),
                    distance=float(dist),
                )
            )
        return retrieved
