"""Qdrant Edge vector store and hybrid search (dense + BM25)."""

from __future__ import annotations

import logging
import uuid
from typing import Any

import numpy as np
from qdrant_edge import (
    Distance,
    EdgeConfig,
    EdgeOptimizersConfig,
    EdgeShard,
    EdgeVectorParams,
    Modifier,
    Point,
    Query,
    QueryRequest,
    UpdateOperation,
)

from saksham.config import settings
from saksham.models.embedding_model import get_embedding_model

logger = logging.getLogger(__name__)

DENSE_VECTOR_NAME = "dense"
SPARSE_VECTOR_NAME = "text"


class QdrantEdgeStore:
    """Embedded Qdrant Edge store with dense and BM25 sparse vectors."""

    _instance: QdrantEdgeStore | None = None
    _lock: bool = False

    def __new__(cls, shard_dir: str | None = None) -> QdrantEdgeStore:
        if cls._instance is None:
            cls._instance = super().__new__(cls)
            cls._instance.shard_dir = shard_dir or str(settings.qdrant_edge_dir)
            cls._instance._shard: EdgeShard | None = None
            cls._instance._embedding = get_embedding_model()
        return cls._instance

    def _get_or_create_shard(self) -> EdgeShard:
        if self._shard is not None:
            return self._shard

        try:
            self._shard = EdgeShard.load(self.shard_dir)
            logger.info("Loaded existing Qdrant Edge shard")
        except Exception as exc:
            logger.info(f"Creating new Qdrant Edge shard (load failed: {exc})")
            config = EdgeConfig(
                vectors={
                    DENSE_VECTOR_NAME: EdgeVectorParams(
                        size=self._embedding.dimension,
                        distance=Distance.Cosine,
                    )
                },
                optimizers=EdgeOptimizersConfig(
                    default_segment_number=2,
                ),
            )
            self._shard = EdgeShard.create(self.shard_dir, config)
            self._ensure_sparse_vector()

        return self._shard

    def _ensure_sparse_vector(self) -> None:
        shard = self._shard
        if shard is None:
            return
        try:
            shard.update(
                UpdateOperation.create_sparse_vector(
                    vector_name=SPARSE_VECTOR_NAME,
                    modifier=Modifier.Idf,
                )
            )
            logger.info("Created sparse BM25 vector")
        except Exception as exc:
            logger.debug(f"Sparse vector may already exist: {exc}")

    def ingest_documents(
        self,
        chunks: list[dict[str, Any]],
        batch_size: int = 32,
    ) -> list[str]:
        """Ingest text chunks into the vector store.

        Each chunk must have: text, and optionally metadata.
        Returns list of point IDs.
        """
        shard = self._get_or_create_shard()
        point_ids: list[str] = []

        for i in range(0, len(chunks), batch_size):
            batch = chunks[i : i + batch_size]
            texts = [c["text"] for c in batch]
            embeddings = self._embedding.encode(texts)

            points = []
            for chunk, emb in zip(batch, embeddings):
                point_id = str(uuid.uuid4())
                point_ids.append(point_id)
                points.append(
                    Point(
                        id=point_id,
                        vector={DENSE_VECTOR_NAME: emb.tolist()},
                        payload={
                            "text": chunk["text"],
                            **chunk.get("metadata", {}),
                        },
                    )
                )

            shard.update(UpdateOperation.upsert_points(points))
            logger.info(f"Ingested batch {i // batch_size + 1}")

        shard.optimize()
        return point_ids

    def hybrid_search(
        self,
        query: str,
        top_k: int | None = None,
        filter: Any | None = None,
    ) -> list[dict[str, Any]]:
        """Run dense + BM25 hybrid search and fuse with RRF."""
        top_k = top_k or settings.top_k
        shard = self._get_or_create_shard()

        query_embedding = self._embedding.encode(query).tolist()[0]

        # Dense search
        dense_results = shard.query(
            QueryRequest(
                query=Query.Nearest(query_embedding, using=DENSE_VECTOR_NAME),
                limit=top_k * 3,
                with_payload=True,
                with_vector=False,
                filter=filter,
            )
        )

        # Sparse BM25 search
        sparse_results = shard.query(
            QueryRequest(
                query=Query.Nearest(query, using=SPARSE_VECTOR_NAME),
                limit=top_k * 3,
                with_payload=True,
                with_vector=False,
                filter=filter,
            )
        )

        return self._rrf_fusion(dense_results, sparse_results, top_k)

    @staticmethod
    def _rrf_fusion(
        dense_results: Any,
        sparse_results: Any,
        top_k: int,
        k: int = 60,
    ) -> list[dict[str, Any]]:
        """Reciprocal Rank Fusion of dense and sparse results."""
        scores: dict[str, float] = {}
        payloads: dict[str, dict[str, Any]] = {}

        for rank, point in enumerate(dense_results):
            pid = str(point.id)
            scores[pid] = scores.get(pid, 0.0) + 1.0 / (k + rank + 1)
            payloads[pid] = point.payload

        for rank, point in enumerate(sparse_results):
            pid = str(point.id)
            scores[pid] = scores.get(pid, 0.0) + 1.0 / (k + rank + 1)
            if pid not in payloads:
                payloads[pid] = point.payload

        sorted_ids = sorted(scores, key=scores.get, reverse=True)[:top_k]
        return [
            {
                "id": pid,
                "score": scores[pid],
                "text": payloads[pid].get("text", ""),
                **{k: v for k, v in payloads[pid].items() if k != "text"},
            }
            for pid in sorted_ids
        ]

    def close(self) -> None:
        if self._shard is not None:
            try:
                self._shard.close()
            except Exception as exc:
                logger.warning(f"Error closing Qdrant Edge shard: {exc}")
            finally:
                self._shard = None


def get_store() -> QdrantEdgeStore:
    return QdrantEdgeStore()
