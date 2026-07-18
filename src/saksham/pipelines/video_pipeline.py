"""Video lecture pipeline: download, transcribe, translate, dub, merge."""

from __future__ import annotations

import asyncio
import logging
import subprocess
from pathlib import Path
from typing import Any

import aiofiles
from yt_dlp import YoutubeDL

from saksham.audio.asr import transcribe_audio
from saksham.audio.tts import text_to_speech
from saksham.config import settings
from saksham.models.llm_client import llm_client

logger = logging.getLogger(__name__)


def _load_translate_prompt() -> str:
    return (settings.prompts_dir / "saksham_translate.txt").read_text(encoding="utf-8")


async def run_ffmpeg(args: list[str]) -> None:
    """Run ffmpeg asynchronously."""
    cmd = ["ffmpeg", "-y"] + args
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout, stderr = await proc.communicate()
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg failed: {stderr.decode()}")


async def download_youtube_video(url: str, output_dir: Path) -> Path:
    """Download a YouTube video to the output directory."""
    output_dir.mkdir(parents=True, exist_ok=True)
    output_template = str(output_dir / "%(title)s.%(ext)s")

    ydl_opts = {
        "format": "best[height<=720]",
        "outtmpl": output_template,
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
    }

    with YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=True)
        downloaded_path = Path(ydl.prepare_filename(info))
        return downloaded_path


async def extract_audio(video_path: Path, audio_path: Path) -> Path:
    """Extract audio from video using ffmpeg."""
    await run_ffmpeg(
        [
            "-i",
            str(video_path),
            "-vn",
            "-acodec",
            "libmp3lame",
            "-ar",
            "22050",
            "-ac",
            "1",
            "-q:a",
            "4",
            str(audio_path),
        ]
    )
    return audio_path


async def translate_text(
    text: str,
    language: str,
    language_name: str,
    prefer_local: bool = False,
) -> str:
    """Translate text using Gemma 4 in Saksham hybrid style."""
    prompt = _load_translate_prompt()
    prompt = prompt.replace("{{language_name}}", language_name)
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
    return response.text


async def create_dubbed_video(
    video_path: Path,
    translated_text: str,
    language: str,
    output_path: Path,
    tts_path: Path | None = None,
) -> dict[str, Any]:
    """Create dubbed video by replacing audio with TTS and burning subtitles."""
    output_path.parent.mkdir(parents=True, exist_ok=True)

    # Generate TTS audio if not provided
    if tts_path is None:
        tts_path = output_path.with_suffix(".mp3")
        await text_to_speech(translated_text, language, tts_path)

    # Create subtitles from translated text (chunked)
    subtitle_path = output_path.with_suffix(".srt")
    await _create_simple_srt(translated_text, subtitle_path)

    # Merge: replace original audio with TTS audio
    await run_ffmpeg(
        [
            "-i",
            str(video_path),
            "-i",
            str(tts_path),
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-shortest",
            str(output_path),
        ]
    )

    return {
        "video_path": str(output_path),
        "tts_path": str(tts_path),
        "subtitle_path": str(subtitle_path),
    }


async def _create_simple_srt(text: str, output_path: Path, duration: float = 300.0) -> Path:
    """Create a simple SRT file splitting text by sentences."""
    import re

    sentences = re.split(r"(?<=[.!?।])\s+", text.strip())
    sentences = [s for s in sentences if s]

    if not sentences:
        sentences = [text]

    chunk_duration = duration / max(len(sentences), 1)
    lines = []
    for i, sentence in enumerate(sentences):
        start = i * chunk_duration
        end = start + chunk_duration
        lines.append(f"{i + 1}")
        lines.append(f"{_format_srt_time(start)} --> {_format_srt_time(end)}")
        lines.append(sentence)
        lines.append("")

    async with aiofiles.open(output_path, "w", encoding="utf-8") as f:
        await f.write("\n".join(lines))
    return output_path


def _format_srt_time(seconds: float) -> str:
    hours = int(seconds // 3600)
    minutes = int((seconds % 3600) // 60)
    secs = int(seconds % 60)
    millis = int((seconds % 1) * 1000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{millis:03d}"


async def process_video_lecture(
    source: str | Path,
    language: str,
    language_name: str,
    output_dir: Path | None = None,
    prefer_local: bool = False,
    is_youtube: bool = False,
) -> dict[str, Any]:
    """End-to-end pipeline for video lecture dubbing."""
    output_dir = output_dir or settings.outputs_dir
    output_dir.mkdir(parents=True, exist_ok=True)

    job_id = _short_id()
    job_dir = output_dir / f"video_job_{job_id}"
    job_dir.mkdir(parents=True, exist_ok=True)

    # Step 1: obtain video
    if is_youtube:
        video_path = await download_youtube_video(str(source), job_dir)
    else:
        video_path = Path(source)

    # Step 2: extract audio
    audio_path = job_dir / "audio.mp3"
    await extract_audio(video_path, audio_path)

    # Step 3: transcribe
    transcription = transcribe_audio(audio_path)
    original_text = transcription["text"]

    # Step 4: translate
    translated_text = await translate_text(
        original_text,
        language,
        language_name,
        prefer_local=prefer_local,
    )

    # Step 5: dub
    output_video = job_dir / f"dubbed_{language}.mp4"
    result = await create_dubbed_video(
        video_path,
        translated_text,
        language,
        output_video,
    )

    return {
        "job_id": job_id,
        "original_text": original_text,
        "translated_text": translated_text,
        "language": language,
        **result,
    }


def _short_id() -> str:
    """Generate a short job ID."""
    import uuid

    return uuid.uuid4().hex[:8]
