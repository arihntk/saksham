"""Embedding model wrapper: Azure OpenAI primary, local sentence-transformers fallback."""

from __future__ import annotations

import logging
import os
from typing import Any

import numpy as np

from saksham.config import settings

logger = logging.getLogger(__name__)


class EmbeddingModel:
    """Lazy-loaded embedding model with Azure OpenAI primary and local fallback."""

    _instance: EmbeddingModel | None = None
    _azure_client: Any | None = None
    _local_model: Any | None = None
    _model_name: str | None = None

    def __new__(cls) -> EmbeddingModel:
        if cls._instance is None:
            cls._instance = super().__new__(cls)
        return cls._instance

    def _use_azure(self) -> bool:
        return bool(
            settings.azure_openai_api_key
            and settings.azure_openai_endpoint
            and settings.azure_openai_embedding_deployment
        )

    def _azure_encoded(self, texts: list[str]) -> np.ndarray:
        """Encode texts using Azure OpenAI embeddings endpoint (sync httpx)."""
        import httpx

        if self._azure_client is None:
            self._azure_client = httpx.Client(timeout=60.0)

        base_url = settings.azure_openai_endpoint.rstrip("/")
        url = (
            f"{base_url}/openai/deployments/{settings.azure_openai_embedding_deployment}"
            f"/embeddings?api-version={settings.azure_openai_api_version}"
        )
        headers = {
            "Content-Type": "application/json",
            "api-key": settings.azure_openai_api_key,
        }
        body = {"input": texts}
        resp = self._azure_client.post(url, headers=headers, json=body)
        resp.raise_for_status()
        data = resp.json()
        embeddings = sorted(data["data"], key=lambda x: x["index"])
        vectors = [item["embedding"] for item in embeddings]
        return np.array(vectors, dtype=np.float32)

    def _local_encoded(self, texts: list[str]) -> np.ndarray:
        """Encode texts using local sentence-transformers model (requires PyTorch)."""
        try:
            from sentence_transformers import SentenceTransformer
        except ImportError as exc:
            raise RuntimeError(
                "Local embedding fallback requires sentence-transformers. "
                "Install it with 'uv pip install -e \".[local]\"' or set Azure OpenAI embeddings."
            ) from exc

        if settings.hf_token:
            os.environ["HF_TOKEN"] = settings.hf_token
            logger.info("HF_TOKEN configured")

        model_name = settings.fallback_embedding_model
        if self._local_model is None:
            logger.info("Loading local embedding model: %s", model_name)
            self._local_model = SentenceTransformer(model_name)
            self._model_name = model_name

        encoded = self._local_model.encode(
            texts,
            normalize_embeddings=True,
            convert_to_numpy=True,
            show_progress_bar=False,
        )
        return np.asarray(encoded, dtype=np.float32)

    def encode(self, texts: str | list[str], normalize: bool = True) -> np.ndarray:
        """Encode text(s) into dense vectors."""
        texts_list = [texts] if isinstance(texts, str) else texts
        if not texts_list:
            return np.array([], dtype=np.float32)

        embeddings: np.ndarray
        if self._use_azure():
            try:
                embeddings = self._azure_encoded(texts_list)
                self._model_name = settings.azure_openai_embedding_deployment
            except Exception as exc:
                logger.warning("Azure OpenAI embedding failed: %s", exc)
                embeddings = self._local_encoded(texts_list)
        else:
            embeddings = self._local_encoded(texts_list)

        if normalize:
            norms = np.linalg.norm(embeddings, axis=1, keepdims=True)
            norms = np.where(norms == 0, 1.0, norms)
            embeddings = embeddings / norms
        return embeddings

    @property
    def dimension(self) -> int:
        """Return embedding dimension. Azure OpenAI uses fixed sizes; avoid an extra call."""
        if self._use_azure():
            # Fixed dimensions for Azure OpenAI embedding models.
            deployment = settings.azure_openai_embedding_deployment.lower()
            if "small" in deployment:
                return 1536
            if "large" in deployment:
                return 3072
            if "ada" in deployment:
                return 1536
            # Fallback: make one small call to discover the dimension.
            return int(self._azure_encoded(["test"]).shape[1])
        # Local fallback
        model = self._load_local_model()
        return int(model.get_sentence_embedding_dimension())

    def _load_local_model(self) -> Any:
        """Load local model for dimension discovery."""
        if self._local_model is None:
            self.encode("probe")
        return self._local_model

    @property
    def model_name(self) -> str | None:
        return self._model_name


def get_embedding_model() -> EmbeddingModel:
    return EmbeddingModel()
