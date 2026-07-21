"""Text cleanup helpers for model-generated content."""

from __future__ import annotations

import re


REASONING_TAGS = ("thought", "though", "think", "analysis")

PAREN_RE = re.compile(r"\s*\([^)]*\)")


def clean_reasoning_tokens(text: object) -> str:
    """Remove model reasoning blocks before text is shown or spoken."""
    cleaned = str(text or "")
    for tag in REASONING_TAGS:
        cleaned = re.sub(
            rf"<{tag}\b[^>]*>.*?</{tag}\s*>",
            "",
            cleaned,
            flags=re.IGNORECASE | re.DOTALL,
        )
        # Some local model responses stop after the opening reasoning tag.
        cleaned = re.sub(
            rf"<{tag}\b[^>]*>.*$",
            "",
            cleaned,
            flags=re.IGNORECASE | re.DOTALL,
        )
        cleaned = re.sub(rf"</?{tag}\s*>", "", cleaned, flags=re.IGNORECASE)
    return cleaned.strip()


def strip_parentheticals(text: str) -> str:
    """Remove parenthetical explanations for clean TTS output."""
    return PAREN_RE.sub("", text).strip()
