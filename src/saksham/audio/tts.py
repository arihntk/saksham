"""Text-to-Speech using edge-tts (Microsoft Edge voices)."""

from __future__ import annotations

import asyncio
import logging
from pathlib import Path
from typing import Any

import edge_tts

from saksham.config import settings

logger = logging.getLogger(__name__)


def get_voice_for_language(language: str) -> str:
    """Return edge-tts voice for a language code."""
    return settings.tts_voices.get(language, settings.tts_voices["en"])


async def text_to_speech(
    text: str,
    language: str,
    output_path: str | Path,
    rate: str = "+0%",
    pitch: str = "+0Hz",
) -> dict[str, Any]:
    """Convert text to speech and save to file."""
    voice = get_voice_for_language(language)
    output_path = Path(output_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    communicate = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
    await communicate.save(str(output_path))

    return {
        "path": str(output_path),
        "voice": voice,
        "language": language,
        "text": text,
    }


async def text_to_speech_bytes(
    text: str,
    language: str,
    rate: str = "+0%",
    pitch: str = "+0Hz",
) -> bytes:
    """Convert text to speech and return audio bytes."""
    import tempfile

    with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tmp:
        tmp_path = tmp.name

    try:
        await text_to_speech(text, language, tmp_path, rate=rate, pitch=pitch)
        return Path(tmp_path).read_bytes()
    finally:
        Path(tmp_path).unlink(missing_ok=True)
