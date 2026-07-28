"""Automatic Speech Recognition using Azure Speech-to-Text."""

from __future__ import annotations

import logging
import shutil
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Any

from saksham.config import settings

logger = logging.getLogger(__name__)

# Azure Speech SDK supports these containers directly.
_AZURE_SUPPORTED_SUFFIXES = {".wav", ".mp3", ".ogg", ".oga", ".flac"}


def _speech_config() -> Any:
    """Build Azure Speech SDK config from settings."""
    import azure.cognitiveservices.speech as speechsdk

    if not settings.azure_speech_key or not settings.azure_speech_region:
        raise RuntimeError(
            "Azure Speech-to-Text is not configured. "
            "Set AZURE_SPEECH_KEY and AZURE_SPEECH_REGION."
        )

    return speechsdk.SpeechConfig(
        subscription=settings.azure_speech_key,
        region=settings.azure_speech_region,
    )


def _language_for_azure(language: str | None) -> str:
    """Map Saksham language code to Azure BCP-47 tag."""
    mapping = {
        "hi": "hi-IN",
        "te": "te-IN",
        "bn": "bn-IN",
        "en": "en-US",
    }
    return mapping.get(language or "en", "en-US")


def transcribe_audio(
    audio_path: str | Path,
    language: str | None = None,
    word_timestamps: bool = True,
) -> dict[str, Any]:
    """Transcribe an audio file to text with timestamps using Azure Speech SDK."""
    import azure.cognitiveservices.speech as speechsdk

    speech_config = _speech_config()
    speech_config.speech_recognition_language = _language_for_azure(language)
    # Request detailed output so we can build per-segment timestamps.
    speech_config.request_word_level_timestamps()

    audio_config = speechsdk.audio.AudioConfig(filename=str(audio_path))
    recognizer = speechsdk.SpeechRecognizer(
        speech_config=speech_config,
        audio_config=audio_config,
    )

    all_text: list[str] = []
    segments: list[dict[str, Any]] = []
    words: list[dict[str, Any]] = []

    def recognized(evt: Any) -> None:
        result = evt.result
        if result.reason == speechsdk.ResultReason.RecognizedSpeech:
            text = result.text.strip()
            if not text:
                return
            all_text.append(text)
            offset = result.offset / 10_000_000  # ticks -> seconds
            duration = result.duration / 10_000_000
            segments.append({"text": text, "start": offset, "end": offset + duration})
            if hasattr(result, "words") and result.words:
                for word in result.words:
                    words.append(
                        {
                            "word": word.word,
                            "start": word.offset / 10_000_000,
                            "end": (word.offset + word.duration) / 10_000_000,
                        }
                    )

    recognizer.recognized.connect(recognized)

    done = False

    def stop(_: Any) -> None:
        nonlocal done
        done = True

    recognizer.session_stopped.connect(stop)
    recognizer.canceled.connect(stop)

    recognizer.start_continuous_recognition()
    timeout = 120.0
    start = time.monotonic()
    while not done and time.monotonic() - start < timeout:
        time.sleep(0.25)
    recognizer.stop_continuous_recognition()

    full_text = " ".join(all_text)
    detected_lang = _language_for_azure(language).split("-")[0]
    return {
        "text": full_text,
        "language": detected_lang,
        "language_probability": 1.0 if full_text else 0.0,
        "segments": segments,
        "words": words,
    }


def _convert_to_wav(input_path: Path, output_path: Path) -> None:
    """Convert an audio file to WAV with ffmpeg for Azure Speech SDK."""
    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(input_path),
        "-ar",
        "16000",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        str(output_path),
    ]
    logger.info("Converting audio to WAV for Azure: %s", " ".join(cmd))
    subprocess.run(cmd, check=True, capture_output=True, text=True)


def transcribe_audio_bytes(
    audio_bytes: bytes,
    suffix: str = ".webm",
    **kwargs: Any,
) -> dict[str, Any]:
    """Transcribe audio from bytes.

    Browser audio is commonly WebM/Opus, which Azure Speech SDK does not
    support directly. When the input format is not in Azure's supported set,
    ffmpeg is used to convert it to a mono 16kHz WAV file before recognition.
    """
    tmp_path: Path | None = None
    wav_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
            tmp.write(audio_bytes)
            tmp_path = Path(tmp.name)

        if suffix.lower() in _AZURE_SUPPORTED_SUFFIXES:
            return transcribe_audio(tmp_path, **kwargs)

        if not shutil.which("ffmpeg"):
            logger.warning("ffmpeg not found; falling back to original audio format")
            return transcribe_audio(tmp_path, **kwargs)

        wav_path = Path(tempfile.mktemp(suffix=".wav"))
        try:
            _convert_to_wav(tmp_path, wav_path)
            return transcribe_audio(wav_path, **kwargs)
        except subprocess.CalledProcessError as exc:
            logger.warning(
                "ffmpeg conversion failed, falling back to original audio format: %s",
                exc.stderr,
            )
            return transcribe_audio(tmp_path, **kwargs)
    finally:
        if tmp_path is not None:
            tmp_path.unlink(missing_ok=True)
        if wav_path is not None:
            wav_path.unlink(missing_ok=True)
