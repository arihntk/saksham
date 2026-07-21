"""Study material converter: PDF → hybrid original+translation HTML."""

from __future__ import annotations

import base64
import html
import io
import logging
from pathlib import Path
from typing import Any

import fitz

from saksham.config import settings
from saksham.models.llm_client import llm_client
from saksham.pipelines.progress import set_progress
from saksham.utils.text import clean_reasoning_tokens, markdown_to_html

logger = logging.getLogger(__name__)

LANGUAGE_NAMES = {
    "hi": "Hindi",
    "te": "Telugu",
    "bn": "Bengali",
    "en": "English",
}

# Blocks shorter than this (and not headings) are skipped to avoid
# wasting LLM calls on page numbers, labels, and fragments.
MIN_BLOCK_CHARS = 20


def _load_prompt() -> str:
    return (settings.prompts_dir / "study_material.txt").read_text(encoding="utf-8")


async def translate_section(
    text: str,
    language_name: str,
    input_format: str = "English textbook section",
    output_format: str = "Hybrid translation in {language_name} with English technical terms preserved",
    prefer_local: bool = False,
) -> str:
    """Translate a single section using Gemma 4."""
    prompt = _load_prompt()
    prompt = prompt.replace("{{language_name}}", language_name)
    prompt = prompt.replace("{{input_format}}", input_format)
    prompt = prompt.replace("{{output_format}}", output_format.format(language_name=language_name))
    prompt = prompt.replace("{{text}}", text)

    messages = [
        {"role": "system", "content": prompt},
        {"role": "user", "content": text},
    ]

    response = await llm_client.generate(
        messages,
        temperature=0.3,
        max_tokens=2048,
        prefer_local=prefer_local,
    )
    return clean_reasoning_tokens(response.text)


async def convert_pdf_to_hybrid_html(
    pdf_path: str | Path,
    language: str,
    max_pages: int = 2,
    prefer_local: bool = False,
    job_id: str | None = None,
) -> dict[str, Any]:
    """Convert first N pages of a PDF to hybrid HTML."""
    pdf_path = Path(pdf_path)
    language_name = LANGUAGE_NAMES.get(language, language)

    doc = fitz.open(str(pdf_path))
    pages = min(len(doc), max_pages)

    if job_id:
        set_progress(job_id, "processing", pages=pages, translated=0, failed=0)

    html_parts = [
        "<!DOCTYPE html>",
        "<html><head>",
        f"<title>Saksham Study Material - {html.escape(language_name)}</title>",
        "<style>",
        "body { font-family: system-ui, sans-serif; max-width: 900px; margin: 0 auto; padding: 20px; }",
        ".page { border: 1px solid #ddd; margin-bottom: 30px; padding: 20px; border-radius: 8px; }",
        ".section { margin-bottom: 24px; }",
        ".original { background: #f8f9fa; padding: 12px; border-left: 4px solid #007bff; margin-bottom: 8px; white-space: pre-wrap; }",
        ".translation { background: #fff3cd; padding: 12px; border-left: 4px solid #ffc107; white-space: pre-wrap; }",
        ".heading { font-weight: bold; font-size: 1.1em; margin-bottom: 6px; color: #333; }",
        ".page-image { max-width: 100%; height: auto; margin: 16px 0; border: 1px solid #eee; }",
        ".meta { color: #666; font-size: 0.9em; margin-bottom: 12px; }",
        ".error { color: #dc3545; font-style: italic; }",
        "</style></head><body>",
        f"<h1>Saksham Study Material ({html.escape(language_name)})</h1>",
    ]

    translated_count = 0
    failed_count = 0

    for page_num in range(pages):
        page = doc[page_num]
        html_parts.append(f'<div class="page"><div class="meta">Page {page_num + 1}</div>')

        # Render page as image
        pix = page.get_pixmap(dpi=150)
        img_bytes = pix.tobytes("png")
        img_b64 = base64.b64encode(img_bytes).decode("utf-8")
        html_parts.append(
            f'<img class="page-image" src="data:image/png;base64,{img_b64}" alt="Page {page_num + 1}">'
        )

        # Extract blocks and translate
        blocks = page.get_text("blocks")
        for block in blocks:
            x0, y0, x1, y1, text, block_no, block_type = block
            text = text.strip()
            if not text or block_type != 0:
                continue

            is_heading = len(text) < 120 and text.isupper()
            if not is_heading and len(text) < MIN_BLOCK_CHARS:
                continue

            try:
                translation = await translate_section(
                    text,
                    language_name,
                    input_format="English textbook section",
                    output_format="Hybrid translation in {language_name}",
                    prefer_local=prefer_local,
                )
                translated_count += 1
            except Exception as exc:
                logger.error("Translation failed for page %d block %d: %s", page_num + 1, block_no, exc)
                translation = f"[Translation unavailable: {exc}]"
                failed_count += 1

            if job_id:
                set_progress(job_id, "processing", pages=pages, translated=translated_count, failed=failed_count)

            heading_class = " heading" if is_heading else ""
            html_parts.append('<div class="section">')
            html_parts.append(
                f'<div class="original{heading_class}">{html.escape(text)}</div>'
            )
            html_parts.append(
                f'<div class="translation{heading_class}">{markdown_to_html(translation)}</div>'
            )
            html_parts.append("</div>")

        html_parts.append("</div>")

    html_parts.append("</body></html>")
    doc.close()

    logger.info(
        "Study material: %d pages, %d sections translated, %d failed",
        pages,
        translated_count,
        failed_count,
    )

    html_content = "\n".join(html_parts)
    return {
        "language": language,
        "pages_processed": pages,
        "translated_count": translated_count,
        "failed_count": failed_count,
        "html": html_content,
    }
