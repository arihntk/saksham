"""Automatic Speech Recognition using faster-whisper."""

from __future__ import annotations

import logging
import tempfile
from pathlib import Path
from typing import Any

from faster_whisper import WhisperModel

from saksham.config import settings

logger = logging.getLogger(__name__)

# Lazy-loaded model
_model: WhisperModel | None = None


def get_whisper_model() -> WhisperModel:
    """Load Whisper model lazily."""
    global _model
    if _model is None:
        logger.info(f"Loading Whisper model: {settings.whisper_model_size}")
        _model = WhisperModel(
            settings.whisper_model_size,
            device="cpu",
            compute_type="int8",
        )
    return _model


def transcribe_audio(
    audio_path: str | Path,
    language: str | None = None,
    word_timestamps: bool = True,
) -> dict[str, Any]:
    """Transcribe an audio file to text with timestamps."""
    model = get_whisper_model()
    segments, info = model.transcribe(
        str(audio_path),
        language=language,
        word_timestamps=word_timestamps,
        vad_filter=True,
    )

    text_parts = []
    word_parts = []
    segment_parts = []
    for segment in segments:
        segment_text = segment.text.strip()
        if segment_text:
            text_parts.append(segment_text)
            segment_parts.append(
                {
                    "text": segment_text,
                    "start": segment.start,
                    "end": segment.end,
                }
            )
        if word_timestamps and segment.words:
            for word in segment.words:
                word_parts.append(
                    {
                        "word": word.word,
                        "start": word.start,
                        "end": word.end,
                    }
                )

    return {
        "text": " ".join(text_parts),
        "language": info.language,
        "language_probability": info.language_probability,
        "segments": segment_parts,
        "words": word_parts,
    }


def transcribe_audio_bytes(
    audio_bytes: bytes,
    suffix: str = ".webm",
    **kwargs: Any,
) -> dict[str, Any]:
    """Transcribe audio from bytes."""
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(audio_bytes)
        tmp_path = tmp.name

    try:
        return transcribe_audio(tmp_path, **kwargs)
    finally:
        Path(tmp_path).unlink(missing_ok=True)
