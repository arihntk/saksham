"""Qdrant Edge vector store and hybrid search (dense + BM25)."""

from __future__ import annotations

import logging
import re
import uuid
from typing import Any

from qdrant_edge import (
    Bm25,
    Bm25Config,
    Distance,
    EdgeConfig,
    EdgeOptimizersConfig,
    EdgeShard,
    EdgeSparseVectorParams,
    EdgeVectorParams,
    Modifier,
    Point,
    Query,
    QueryRequest,
    ScrollRequest,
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
    shard_dir: str
    _shard: EdgeShard | None
    _embedding: Any
    _bm25: Any

    def __new__(cls, shard_dir: str | None = None) -> QdrantEdgeStore:
        if cls._instance is None:
            cls._instance = super().__new__(cls)
            cls._instance.shard_dir = shard_dir or str(settings.qdrant_edge_dir)
            cls._instance._shard = None
            cls._instance._embedding = get_embedding_model()
            cls._instance._bm25 = Bm25(Bm25Config(language="english"))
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
                sparse_vectors={
                    SPARSE_VECTOR_NAME: EdgeSparseVectorParams(modifier=Modifier.Idf),
                },
                optimizers=EdgeOptimizersConfig(
                    default_segment_number=2,
                ),
            )
            self._shard = EdgeShard.create(self.shard_dir, config)

        return self._shard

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
                sparse_vec = self._bm25.embed_document(chunk["text"])
                points.append(
                    Point(
                        id=point_id,
                        vector={
                            DENSE_VECTOR_NAME: emb.tolist(),
                            SPARSE_VECTOR_NAME: sparse_vec,
                        },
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

    def clear(self) -> int:
        """Delete every indexed chunk and return the number removed."""
        shard = self._get_or_create_shard()
        point_ids: list[int | uuid.UUID | str] = []
        offset = None
        while True:
            records, next_offset = shard.scroll(
                ScrollRequest(
                    offset=offset,
                    limit=256,
                    with_payload=False,
                    with_vector=False,
                )
            )
            point_ids.extend(record.id for record in records)
            if next_offset is None or not records:
                break
            offset = next_offset

        if point_ids:
            shard.update(UpdateOperation.delete_points(point_ids))
            shard.optimize()
        logger.info("Cleared %d knowledge-base chunks", len(point_ids))
        return len(point_ids)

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

        retrieval_limit = max(top_k * 10, 100)

        # Dense search keeps the user's natural wording for semantic matching.
        dense_results = shard.query(
            QueryRequest(
                query=Query.Nearest(query_embedding, using=DENSE_VECTOR_NAME),
                limit=retrieval_limit,
                with_payload=True,
                with_vector=False,
                filter=filter,
            )
        )

        # Run sparse search over focused and punctuation-normalized variants.
        # This matters for paper terminology such as "self-attention" vs
        # "self attention", and avoids letting conversational filler dominate
        # the lexical match.
        sparse_results = []
        for query_variant in self._query_variants(query):
            sparse_query = self._bm25.embed_query(query_variant)
            sparse_results.append(
                shard.query(
                    QueryRequest(
                        query=Query.Nearest(sparse_query, using=SPARSE_VECTOR_NAME),
                        limit=retrieval_limit,
                        with_payload=True,
                        with_vector=False,
                        filter=filter,
                    )
                )
            )

        return self._rrf_fusion([dense_results, *sparse_results], top_k, query=query)

    @staticmethod
    def _is_quality_result(text: str) -> bool:
        """Filter out fragments too short or too noisy to be useful context."""
        if len(text) < 80:
            return False
        words = text.split()
        if len(words) < 10:
            return False
        # Mostly commas/numbers suggests an author list or table fragment.
        alpha_ratio = sum(c.isalpha() or c.isspace() for c in text) / max(len(text), 1)
        return alpha_ratio > 0.6

    @staticmethod
    def _query_variants(query: str) -> list[str]:
        """Create lexical variants for technical terms and conversational queries."""
        query = query.strip()
        if not query:
            return [query]

        variants = [query]
        spaced = re.sub(r"[-‐‑‒–—]", " ", query)
        variants.append(spaced)

        stop_words = {
            "a", "about", "an", "and", "can", "explain", "how", "is", "me",
            "of", "please", "tell", "the", "to", "what", "why",
        }
        focused = " ".join(
            token for token in re.findall(r"[\w-]+", spaced.lower()) if token not in stop_words
        )
        if focused:
            variants.append(focused)

        for phrase in (
            "self attention",
            "multi head",
            "dot product",
            "feed forward",
            "cross attention",
        ):
            if phrase in focused:
                variants.append(focused.replace(phrase, phrase.replace(" ", "-")))

        return list(dict.fromkeys(variants))

    @staticmethod
    def _rrf_fusion(
        result_sets: list[Any],
        top_k: int,
        k: int = 60,
        query: str = "",
    ) -> list[dict[str, Any]]:
        """Fuse results while strongly preferring exact query-term evidence."""
        scores: dict[str, float] = {}
        payloads: dict[str, dict[str, Any]] = {}
        query_terms = QdrantEdgeStore._focused_terms(query)

        for result_set in result_sets:
            for rank, point in enumerate(result_set):
                pid = str(point.id)
                scores[pid] = scores.get(pid, 0.0) + 1.0 / (k + rank + 1)
                if pid not in payloads:
                    payloads[pid] = point.payload

        # Dense similarity can rank author lists or references above the
        # paragraph that actually defines a requested term. Add a deterministic
        # evidence boost so "self attention" surfaces chunks containing both
        # words, including source text written as "self-attention".
        if query_terms:
            for pid, payload in payloads.items():
                text = re.sub(r"[-‐‑‒–—]", " ", payload.get("text", "").lower())
                text_terms = set(re.findall(r"[\w]+", text))
                matched = sum(term in text_terms for term in query_terms)
                if matched:
                    scores[pid] += 0.5 * matched / len(query_terms)

        sorted_ids = sorted(scores, key=lambda pid: scores[pid], reverse=True)
        results = []
        for pid in sorted_ids:
            text = payloads[pid].get("text", "")
            if not QdrantEdgeStore._is_quality_result(text):
                continue
            results.append(
                {
                    "id": pid,
                    "score": scores[pid],
                    "text": text,
                    **{k: v for k, v in payloads[pid].items() if k != "text"},
                }
            )
            if len(results) >= top_k:
                break
        return results

    @staticmethod
    def _focused_terms(query: str) -> list[str]:
        """Return meaningful query terms for exact evidence scoring."""
        stop_words = {
            "a", "about", "an", "and", "can", "explain", "how", "is", "me",
            "of", "please", "tell", "the", "to", "what", "why",
        }
        return list(
            dict.fromkeys(
                token
                for token in re.findall(
                    r"[\w-]+", re.sub(r"[-‐‑‒–—]", " ", query.lower())
                )
                if token not in stop_words
            )
        )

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
