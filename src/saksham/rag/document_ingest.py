"""Document ingestion and chunking utilities."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import fitz

from saksham.config import settings


def chunk_text(
    text: str,
    chunk_size: int | None = None,
    chunk_overlap: int | None = None,
) -> list[str]:
    """Chunk text into overlapping segments by sentences."""
    chunk_size = chunk_size or settings.chunk_size
    chunk_overlap = chunk_overlap or settings.chunk_overlap

    # Normalize PDF line wrapping before splitting. Academic PDFs commonly
    # insert newlines between words, which can otherwise hide terms from BM25.
    text = " ".join(text.replace("\u00ad", "").split())
    text = re.sub(
        r"\b(self|multi|cross|scaled|dot|feed)\s*-\s*(attention|head|product|forward)\b",
        r"\1-\2",
        text,
        flags=re.IGNORECASE,
    )

    # Split into sentences
    sentences = re.split(r"(?<=[.!?।])\s+", text.strip())
    sentences = [s.strip() for s in sentences if s.strip()]

    chunks = []
    current_chunk = []
    current_len = 0

    for sentence in sentences:
        sentence_len = len(sentence)
        if current_len + sentence_len > chunk_size and current_chunk:
            chunks.append(" ".join(current_chunk))
            overlap = []
            overlap_len = 0
            for s in reversed(current_chunk):
                if overlap_len + len(s) > chunk_overlap:
                    break
                overlap.insert(0, s)
                overlap_len += len(s) + 1
            current_chunk = overlap
            current_len = overlap_len
        current_chunk.append(sentence)
        current_len += sentence_len + 1

    if current_chunk:
        chunks.append(" ".join(current_chunk))

    return chunks


def extract_pdf_text(path: str | Path, max_pages: int | None = None) -> list[dict[str, Any]]:
    """Extract text blocks from PDF preserving page and block structure."""
    doc = fitz.open(str(path))
    pages = min(len(doc), max_pages or len(doc))
    results = []

    for page_num in range(pages):
        page = doc[page_num]
        blocks = page.get_text("blocks")
        for block in blocks:
            x0, y0, x1, y1, text, block_no, block_type = block
            text = text.strip()
            if not text:
                continue
            results.append(
                {
                    "page": page_num + 1,
                    "block": block_no,
                    "text": text,
                    "bbox": (x0, y0, x1, y1),
                    "is_heading": block_type == 0 and len(text) < 120 and text.isupper(),
                }
            )

    return results


def ingest_text_documents(
    texts: list[str],
    metadata: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Prepare text chunks for ingestion."""
    metadata = metadata or [{} for _ in texts]
    chunks = []
    for text, meta in zip(texts, metadata):
        for chunk in chunk_text(text):
            chunks.append(
                {
                    "text": chunk,
                    "metadata": meta,
                }
            )
    return chunks


def ingest_pdf_document(path: str | Path, source_name: str | None = None) -> list[dict[str, Any]]:
    """Extract and chunk a PDF document for ingestion."""
    source_name = source_name or Path(path).name
    # Index the complete uploaded document. A hard ten-page cap silently drops
    # sections from research papers and makes valid questions look unsupported.
    blocks = extract_pdf_text(path)
    chunks = []
    for block in blocks:
        for chunk in chunk_text(block["text"]):
            chunks.append(
                {
                    "text": chunk,
                    "metadata": {
                        "source": source_name,
                        "page": block["page"],
                        "block": block["block"],
                        "is_heading": block["is_heading"],
                    },
                }
            )
    return chunks
