"""Text-to-Speech with ElevenLabs primary and edge-tts fallback."""

from __future__ import annotations

import logging
import tempfile
from pathlib import Path
from typing import Any

import edge_tts
import httpx

from saksham.config import settings

logger = logging.getLogger(__name__)

ELEVENLABS_BASE = "https://api.elevenlabs.io/v1"
# A reliable multilingual voice that works across all supported languages.
ELEVENLABS_DEFAULT_VOICE = "21m00Tcm4TlvDq8ikWAM"


def get_voice_for_language(language: str) -> str:
    """Return edge-tts voice for a language code (fallback)."""
    return settings.tts_voices.get(language, settings.tts_voices["en"])


async def _elevenlabs_tts(text: str, language: str, output_path: Path) -> dict[str, Any]:
    """Generate speech via ElevenLabs. Raises on failure (rate limit, auth, etc.)."""
    if not settings.elevenlabs_api_key:
        raise RuntimeError("ElevenLabs API key not configured")

    voice_id = ELEVENLABS_DEFAULT_VOICE
    url = f"{ELEVENLABS_BASE}/text-to-speech/{voice_id}"

    headers = {
        "xi-api-key": settings.elevenlabs_api_key,
        "Content-Type": "application/json",
        "Accept": "audio/mpeg",
    }

    payload = {
        "text": text,
        "model_id": "eleven_multilingual_v2",
        "voice_settings": {"stability": 0.3, "similarity_boost": 0.7},
    }

    async with httpx.AsyncClient(timeout=60.0) as client:
        resp = await client.post(url, json=payload, headers=headers)
        if resp.status_code == 429:
            raise RuntimeError("ElevenLabs rate limited")
        resp.raise_for_status()
        output_path.write_bytes(resp.content)

    return {
        "path": str(output_path),
        "voice": f"elevenlabs-{voice_id}",
        "language": language,
        "text": text,
    }


async def _edge_tts(
    text: str, language: str, output_path: Path, rate: str = "+0%", pitch: str = "+0Hz"
) -> dict[str, Any]:
    """Generate speech via edge-tts (Microsoft fallback)."""
    voice = get_voice_for_language(language)
    communicate = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
    await communicate.save(str(output_path))
    return {"path": str(output_path), "voice": voice, "language": language, "text": text}


async def text_to_speech(
    text: str,
    language: str,
    output_path: str | Path,
    rate: str = "+0%",
    pitch: str = "+0Hz",
) -> dict[str, Any]:
    """Convert text to speech. Tries ElevenLabs first, falls back to edge-tts on failure."""
    output_path = Path(output_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    if settings.elevenlabs_api_key:
        try:
            return await _elevenlabs_tts(text, language, output_path)
        except Exception as exc:
            logger.info("ElevenLabs TTS failed (%s), falling back to edge-tts", exc)

    return await _edge_tts(text, language, output_path, rate=rate, pitch=pitch)


async def text_to_speech_bytes(
    text: str,
    language: str,
    rate: str = "+0%",
    pitch: str = "+0Hz",
) -> bytes:
    """Convert text to speech and return audio bytes."""
    with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tmp:
        tmp_path = tmp.name

    try:
        await text_to_speech(text, language, tmp_path, rate=rate, pitch=pitch)
        return Path(tmp_path).read_bytes()
    finally:
        Path(tmp_path).unlink(missing_ok=True)
