"""Regression tests for technical-term retrieval."""

from saksham.rag.document_ingest import chunk_text
from saksham.rag.qdrant_store import QdrantEdgeStore


def test_chunk_text_normalizes_hyphenated_pdf_line_wraps():
    text = (
        "Self-\nattention connects positions in a sequence. "
        "The dominant sequence transduction models are based on complex recurrent "
        "or convolutional neural networks that include an encoder and a decoder."
    )
    chunks = chunk_text(text)
    assert chunks
    assert "Self-attention" in chunks[0]


def test_query_variants_preserve_compound_terms():
    variants = QdrantEdgeStore._query_variants("Tell me about self attention")
    assert "self attention" in variants
    assert "self-attention" in variants
