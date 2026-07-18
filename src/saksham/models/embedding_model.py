"""Embedding model wrapper using embeddinggemma-300m with fallback."""

from __future__ import annotations

import logging
import os
from typing import Any

import numpy as np
from sentence_transformers import SentenceTransformer

from saksham.config import settings

logger = logging.getLogger(__name__)


class EmbeddingModel:
    """Lazy-loaded embedding model with caching and fallback support."""

    _instance: EmbeddingModel | None = None

    def __new__(cls) -> EmbeddingModel:
        if cls._instance is None:
            cls._instance = super().__new__(cls)
            cls._instance._model: SentenceTransformer | None = None
            cls._instance._model_name: str | None = None
        return cls._instance

    def load(self) -> SentenceTransformer:
        """Load the model on first call, with fallback for gated models."""
        if self._model is None:
            # Apply HF token if provided
            if settings.hf_token:
                os.environ["HF_TOKEN"] = settings.hf_token
                logger.info("HF_TOKEN configured")

            model_name = settings.embedding_model
            try:
                logger.info(f"Loading embedding model: {model_name}")
                self._model = SentenceTransformer(model_name)
                self._model_name = model_name
            except Exception as exc:
                logger.warning(f"Failed to load {model_name}: {exc}")
                logger.warning(f"Falling back to {settings.fallback_embedding_model}")
                self._model = SentenceTransformer(settings.fallback_embedding_model)
                self._model_name = settings.fallback_embedding_model

        return self._model

    def encode(self, texts: str | list[str], normalize: bool = True) -> np.ndarray:
        """Encode text(s) into dense vectors."""
        model = self.load()
        texts_list = [texts] if isinstance(texts, str) else texts
        embeddings = model.encode(
            texts_list,
            normalize_embeddings=normalize,
            convert_to_numpy=True,
            show_progress_bar=False,
        )
        return embeddings

    @property
    def dimension(self) -> int:
        model = self.load()
        return model.get_sentence_embedding_dimension()

    @property
    def model_name(self) -> str | None:
        return self._model_name


def get_embedding_model() -> EmbeddingModel:
    return EmbeddingModel()
