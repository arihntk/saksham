"""Document ingestion and chunking utilities."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import fitz

from saksham.config import settings

# Blocks shorter than this are almost never useful content.
MIN_BLOCK_CHARS = 40
# Chunks shorter than this are too fragmentary to be useful for retrieval.
MIN_CHUNK_CHARS = 80

# Patterns that indicate non-content blocks.
_JUNK_PATTERNS = [
    re.compile(r"^[\d\s,.\-]+$"),  # just numbers/punctuation
    re.compile(r"@\w+\.\w+"),  # email addresses
    re.compile(r"^(arXiv|doi|https?://)\S*$", re.IGNORECASE),  # lone identifiers
    re.compile(r"^\d+\s*$"),  # page numbers
    re.compile(r"^(received|accepted|published|preprint)\b", re.IGNORECASE),
    re.compile(r"^(volume|vol\.|issn|isbn)\b", re.IGNORECASE),
]

# Patterns indicating author/affiliation blocks (typically at paper start).
_AUTHOR_PATTERN = re.compile(
    r"(university|institute|department|lab(oratory)?|school of|faculty|"
    r"professor|ph\.?d|email|corresponding|affiliation)",
    re.IGNORECASE,
)

_REFERENCE_HEADING = re.compile(r"^\s*(references|bibliography|works cited)\s*$", re.IGNORECASE)


def _is_junk_block(text: str, page: int, total_pages: int) -> bool:
    """Detect blocks that are not meaningful content."""
    if len(text) < MIN_BLOCK_CHARS:
        return True
    for pattern in _JUNK_PATTERNS:
        if pattern.search(text):
            return True
    # Author/affiliation blocks: short, contain names with commas, appear early.
    if page <= 1 and _AUTHOR_PATTERN.search(text) and len(text) < 500:
        return True
    # Reference section entries (last pages, short lines with years).
    if page > total_pages * 0.7 and re.search(r"\(\d{4}\)", text) and len(text) < 300:
        return True
    return False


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

    chunks: list[str] = []
    current_chunk: list[str] = []
    current_len = 0

    for sentence in sentences:
        sentence_len = len(sentence)
        if current_len + sentence_len > chunk_size and current_chunk:
            chunks.append(" ".join(current_chunk))
            overlap: list[str] = []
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

    return [c for c in chunks if len(c) >= MIN_CHUNK_CHARS]


def extract_pdf_text(path: str | Path, max_pages: int | None = None) -> list[dict[str, Any]]:
    """Extract text blocks from PDF preserving page and block structure."""
    doc = fitz.open(str(path))
    total_pages = len(doc)
    pages = min(total_pages, max_pages or total_pages)
    results = []
    in_references = False

    for page_num in range(pages):
        page = doc[page_num]
        blocks = page.get_text("blocks")
        for block in blocks:
            x0, y0, x1, y1, text, block_no, block_type = block
            text = text.strip()
            if not text or block_type != 0:  # skip image blocks
                continue
            if _REFERENCE_HEADING.match(text):
                in_references = True
                continue
            if in_references:
                continue
            if _is_junk_block(text, page_num + 1, total_pages):
                continue
            results.append(
                {
                    "page": page_num + 1,
                    "block": block_no,
                    "text": text,
                    "bbox": (x0, y0, x1, y1),
                }
            )

    return results


def _merge_page_blocks(blocks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Merge consecutive blocks on the same page into coherent paragraphs.

    Small blocks that appear consecutively are joined so the chunker produces
    meaningful segments instead of tiny fragments.
    """
    if not blocks:
        return []

    merged: list[dict[str, Any]] = []
    current_text = blocks[0]["text"]
    current_page = blocks[0]["page"]
    current_block = blocks[0]["block"]

    for block in blocks[1:]:
        same_page = block["page"] == current_page
        # Merge if same page and current accumulation is still short.
        if same_page and len(current_text) < settings.chunk_size:
            current_text += " " + block["text"]
        else:
            merged.append({"page": current_page, "block": current_block, "text": current_text})
            current_text = block["text"]
            current_page = block["page"]
            current_block = block["block"]

    merged.append({"page": current_page, "block": current_block, "text": current_text})
    return merged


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
    blocks = extract_pdf_text(path)
    merged = _merge_page_blocks(blocks)
    chunks = []
    for block in merged:
        for chunk in chunk_text(block["text"]):
            chunks.append(
                {
                    "text": chunk,
                    "metadata": {
                        "source": source_name,
                        "page": block["page"],
                        "block": block["block"],
                    },
                }
            )
    return chunks
