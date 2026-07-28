"""Study material converter: PDF → translated PDF with original images preserved."""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import os
import platform
import re
import uuid
from pathlib import Path
from typing import Any

import fitz
import httpx

from saksham.config import settings
from saksham.models.llm_client import llm_client
from saksham.pipelines.progress import set_progress
from saksham.utils.text import clean_reasoning_tokens

logger = logging.getLogger(__name__)

LANGUAGE_NAMES = {
    "hi": "Hindi",
    "te": "Telugu",
    "bn": "Bengali",
    "en": "English",
}

MIN_BLOCK_CHARS = 20

# Batching limits for the LLM translation step.
_BATCH_SIZE = 4
_BATCH_MAX_CHARS = 3000
_MAX_CONCURRENT_BATCHES = 3
_MAX_RETRIES = 3
_RETRY_BACKOFF_BASE = 1.0

_TRANSLATE_SEMAPHORE = asyncio.Semaphore(_MAX_CONCURRENT_BATCHES)

_FONT_DIRS: list[str] = []
_FONT_CANDIDATES: dict[str, list[str]] = {
    "hi": ["NotoSansDevanagari-Regular.ttf", "NotoSansDevanagari.ttc"],
    "te": ["NotoSansTelugu-Regular.ttf", "NotoSansTelugu.ttc"],
    "bn": ["NotoSansBengali-Regular.ttf", "NotoSansBengali.ttc"],
    "en": ["NotoSans-Regular.ttf"],
}


def _init_font_dirs() -> None:
    global _FONT_DIRS
    if _FONT_DIRS:
        return
    system = platform.system()
    if system == "Darwin":
        _FONT_DIRS = [
            "/System/Library/Fonts/Supplemental",
            "/Library/Fonts",
            os.path.expanduser("~/Library/Fonts"),
        ]
    elif system == "Linux":
        _FONT_DIRS = [
            "/usr/share/fonts/truetype/noto",
            "/usr/share/fonts/opentype/noto",
            "/usr/share/fonts/truetype",
            "/usr/share/fonts",
        ]
    _FONT_DIRS.append(str(settings.models_dir))


def _find_font_path(language: str) -> str | None:
    _init_font_dirs()
    candidates = _FONT_CANDIDATES.get(language, _FONT_CANDIDATES["en"])
    for font_dir in _FONT_DIRS:
        for candidate in candidates:
            path = os.path.join(font_dir, candidate)
            if os.path.exists(path):
                return path
    return None


# Cache Font objects by path so we don't reload the TTF for every page.
_FONT_CACHE: dict[str | None, fitz.Font] = {}


def _get_font(font_path: str | None) -> fitz.Font:
    if font_path not in _FONT_CACHE:
        _FONT_CACHE[font_path] = (
            fitz.Font(fontfile=font_path) if font_path else fitz.Font(fontname="helv")
        )
    return _FONT_CACHE[font_path]


def _register_font(page: fitz.Page, language: str) -> tuple[str, fitz.Font]:
    font_path = _find_font_path(language)
    if font_path:
        try:
            page.insert_font(fontname="CustF", fontfile=font_path)
            return "CustF", _get_font(font_path)
        except Exception as exc:
            logger.debug("Font registration failed: %s", exc)
    return "helv", _get_font(None)


def _load_prompt() -> str:
    return (settings.prompts_dir / "study_material.txt").read_text(encoding="utf-8")


def _load_batch_prompt() -> str:
    return (settings.prompts_dir / "study_material_batch.txt").read_text(encoding="utf-8")


def _is_rate_limit_error(exc: BaseException) -> bool:
    """Detect HTTP 429 rate-limit errors from common LLM client exceptions."""
    status: int | None = None
    if isinstance(exc, httpx.HTTPStatusError):
        status = exc.response.status_code
    elif hasattr(exc, "status_code"):
        status = exc.status_code
    return status == 429


async def _generate_with_retry(
    messages: list[dict[str, str]],
    max_tokens: int,
    prefer_local: bool,
) -> Any:
    """Call the LLM with exponential backoff on 429 rate-limit errors."""
    last_error: BaseException | None = None
    backoff = _RETRY_BACKOFF_BASE

    for attempt in range(_MAX_RETRIES):
        try:
            return await llm_client.generate(
                messages,
                temperature=0.3,
                max_tokens=max_tokens,
                prefer_local=prefer_local,
            )
        except Exception as exc:  # noqa: BLE001
            last_error = exc
            if _is_rate_limit_error(exc):
                logger.warning(
                    "Rate limit (429) on attempt %d/%d, backing off %.1fs",
                    attempt + 1,
                    _MAX_RETRIES,
                    backoff,
                )
                await asyncio.sleep(backoff)
                backoff *= 2
            else:
                raise

    raise last_error or RuntimeError("All LLM retries exhausted")


def _make_batches(texts: list[str], batch_size: int, max_chars: int) -> list[list[str]]:
    """Group texts into batches bounded by count and total character length."""
    batches: list[list[str]] = []
    current: list[str] = []
    current_chars = 0

    for text in texts:
        if current and (len(current) >= batch_size or current_chars + len(text) > max_chars):
            batches.append(current)
            current = [text]
            current_chars = len(text)
        else:
            current.append(text)
            current_chars += len(text)

    if current:
        batches.append(current)

    return batches


def _parse_batch_response(response_text: str, count: int) -> list[str]:
    """Extract one translation per input section from the model response.

    Supports a JSON array or a numbered list. Falls back to the original text
    if fewer translations than requested are found.
    """
    cleaned = clean_reasoning_tokens(response_text).strip()

    # Try a JSON array first.
    try:
        data = json.loads(cleaned)
        if isinstance(data, list):
            results = [str(item).strip() for item in data[:count]]
            if len(results) < count:
                results.extend([""] * (count - len(results)))
            return results
    except json.JSONDecodeError:
        pass

    # Parse a numbered list (e.g. "1. ...\n2. ...").
    entries: list[str] = []
    current: list[str] = []
    current_num: int | None = None

    for line in cleaned.splitlines():
        line = line.rstrip()
        match = re.match(r"^\s*(\d+)[\.\)]\s+(.*)$", line)
        if match:
            if current_num is not None:
                entries.append("\n".join(current).strip())
            current_num = int(match.group(1))
            current = [match.group(2)]
        elif current_num is not None:
            current.append(line)

    if current_num is not None:
        entries.append("\n".join(current).strip())

    # If the model returned plain text for a single section, use it as-is.
    if not entries and count == 1:
        return [cleaned]

    if len(entries) < count:
        entries.extend([""] * (count - len(entries)))

    return entries[:count]


async def translate_sections(
    texts: list[str],
    language_name: str,
    prefer_local: bool = False,
) -> list[str]:
    """Translate multiple text sections in a single LLM call.

    Returns a list of translations in the same order as ``texts``. Missing
    translations are returned as empty strings.
    """
    if not texts:
        return []

    prompt = _load_batch_prompt()
    prompt = prompt.replace("{{language_name}}", language_name)
    sections_text = "\n\n".join(f"{i + 1}. {text}" for i, text in enumerate(texts))
    prompt = prompt.replace("{{sections}}", sections_text)

    messages = [
        {"role": "system", "content": prompt},
        {"role": "user", "content": "Return the numbered translations only."},
    ]
    max_tokens = max(1024, 512 * len(texts))

    response = await _generate_with_retry(
        messages,
        max_tokens=max_tokens,
        prefer_local=prefer_local,
    )
    return _parse_batch_response(response.text, len(texts))


async def translate_section(
    text: str,
    language_name: str,
    input_format: str = "English textbook section",
    output_format: str = "Translation in {language_name} for PDF overlay",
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


async def convert_pdf_to_translated_pdf(
    pdf_path: str | Path,
    language: str,
    max_pages: int = 2,
    prefer_local: bool = False,
    job_id: str | None = None,
) -> dict[str, Any]:
    """Convert first N pages of a PDF to a translated PDF preserving images.

    Only the first 2 pages are converted due to resource constraints.
    """
    pdf_path = Path(pdf_path)
    language_name = LANGUAGE_NAMES.get(language, language)

    doc = fitz.open(str(pdf_path))
    pages = min(len(doc), max_pages)

    if job_id:
        set_progress(job_id, "processing", pages=pages, translated=0, failed=0)

    output_doc = fitz.open()
    translated_count = 0
    failed_count = 0

    for page_num in range(pages):
        page = doc[page_num]
        rect = page.rect

        pix = page.get_pixmap(dpi=200)
        img_bytes = pix.tobytes("png")

        new_page = output_doc.new_page(width=rect.width, height=rect.height)
        new_page.insert_image(rect, stream=img_bytes)

        font_name, font_obj = _register_font(new_page, language)

        blocks = page.get_text("blocks")
        page_blocks: list[tuple[tuple[Any, ...], str]] = []
        for block in blocks:
            x0, y0, x1, y1, text, block_no, block_type = block
            text = text.strip()
            if not text or block_type != 0:
                continue

            is_heading = len(text) < 120 and text.isupper()
            if not is_heading and len(text) < MIN_BLOCK_CHARS:
                continue

            page_blocks.append((block, text))

        if page_blocks:
            texts = [text for _, text in page_blocks]
            batched_texts = _make_batches(texts, batch_size=_BATCH_SIZE, max_chars=_BATCH_MAX_CHARS)
            translations: list[str] = [""] * len(texts)

            async def _translate_batch(
                batch_idx: int, batch: list[str]
            ) -> tuple[int, list[str], int]:
                async with _TRANSLATE_SEMAPHORE:
                    try:
                        batch_translations = await translate_sections(
                            batch,
                            language_name,
                            prefer_local=prefer_local,
                        )
                        raw_count = len(batch_translations)
                        if raw_count < len(batch):
                            batch_translations.extend(batch[raw_count:])
                        return batch_idx, batch_translations, raw_count
                    except Exception as exc:
                        logger.error(
                            "Translation failed for page %d batch %d: %s",
                            page_num + 1,
                            batch_idx,
                            exc,
                        )
                        return batch_idx, batch[:], 0

            tasks = [_translate_batch(i, batch) for i, batch in enumerate(batched_texts)]
            for coro in asyncio.as_completed(tasks):
                batch_idx, batch_translations, raw_count = await coro
                start = sum(len(b) for b in batched_texts[:batch_idx])
                for offset, trans in enumerate(batch_translations):
                    translations[start + offset] = trans
                translated_count += raw_count
                failed_count += len(batched_texts[batch_idx]) - raw_count

            for (block, original), translation in zip(page_blocks, translations):
                x0, y0, x1, y1, _, _, _ = block
                translation = translation or original
                block_rect = fitz.Rect(x0, y0, x1, y1)
                new_page.draw_rect(block_rect, color=(1, 1, 1), fill=(1, 1, 1), width=0)

                block_w = x1 - x0
                block_h = y1 - y0
                base_size = min(block_h * 0.8, 13)

                text_w = font_obj.text_length(translation, fontsize=base_size)
                if text_w > block_w and block_w > 0:
                    base_size *= block_w / text_w

                line_h = font_obj.text_length("Ay", fontsize=base_size) * 0.55
                max_lines = max(1, int(block_h / line_h)) if line_h > 0 else 1
                est_lines = max(1, text_w / block_w) if block_w > 0 else 1
                if est_lines > max_lines:
                    base_size *= max_lines / est_lines

                base_size = max(4, min(base_size, block_h * 0.85))

                new_page.insert_textbox(
                    block_rect,
                    translation,
                    fontsize=base_size,
                    fontname=font_name,
                    color=(0, 0, 0),
                )

        if job_id:
            set_progress(
                job_id, "processing", pages=pages, translated=translated_count, failed=failed_count
            )

    output_filename = f"translated_{pdf_path.stem}_{language}_{uuid.uuid4().hex[:8]}.pdf"
    output_path = settings.outputs_dir / output_filename
    output_doc.save(output_path, garbage=4, deflate=True)
    output_doc.close()
    doc.close()

    pdf_bytes = output_path.read_bytes()
    pdf_base64 = base64.b64encode(pdf_bytes).decode("utf-8")

    logger.info(
        "Study material: %d pages, %d sections translated, %d failed",
        pages,
        translated_count,
        failed_count,
    )

    return {
        "language": language,
        "pages_processed": pages,
        "translated_count": translated_count,
        "failed_count": failed_count,
        "pdf_base64": pdf_base64,
    }
