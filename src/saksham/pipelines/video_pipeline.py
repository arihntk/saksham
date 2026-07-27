"""Video lecture pipeline: download, transcribe, translate, dub, merge."""

from __future__ import annotations

import asyncio
import logging
import re
from pathlib import Path
from typing import Any

import aiofiles
import httpx
from yt_dlp import YoutubeDL

from saksham.audio.asr import transcribe_audio
from saksham.audio.tts import text_to_speech
from saksham.config import settings
from saksham.models.llm_client import llm_client
from saksham.utils.text import (
    clean_for_speech,
    clean_reasoning_tokens,
    strip_markdown,
    strip_parentheticals,
)

logger = logging.getLogger(__name__)

# In-memory progress store keyed by job_id for frontend polling.
# Each value is {"stage": str, "detail": dict} with rich metadata.
job_progress: dict[str, dict[str, Any]] = {}

MAX_DUB_DURATION = 60  # seconds — cap for free-tier resource constraints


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


async def probe_duration(media_path: Path) -> float:
    """Return a media file's duration in seconds."""
    proc = await asyncio.create_subprocess_exec(
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        str(media_path),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout, stderr = await proc.communicate()
    if proc.returncode != 0:
        raise RuntimeError(f"ffprobe failed: {stderr.decode().strip()}")
    try:
        return float(stdout.decode().strip())
    except ValueError as exc:
        raise RuntimeError(f"Could not read duration for {media_path}") from exc


def _extract_youtube_video_id(url: str) -> str | None:
    """Extract the 11-character YouTube video ID from a URL."""
    patterns = [
        r"(?:v=|\/)([0-9A-Za-z_-]{11}).*",
        r"(?:embed\/)([0-9A-Za-z_-]{11})",
        r"(?:youtu\.be\/)([0-9A-Za-z_-]{11})",
        r"^([0-9A-Za-z_-]{11})$",
    ]
    for pattern in patterns:
        match = re.search(pattern, url)
        if match:
            return match.group(1)
    return None


async def _download_with_yt_dlp(url: str, output_dir: Path, cookie_file: Path | None) -> Path:
    """Download a YouTube video using yt-dlp."""
    output_dir.mkdir(parents=True, exist_ok=True)
    output_template = str(output_dir / "%(title)s.%(ext)s")

    ydl_opts: dict[str, Any] = {
        "format": "best[ext=mp4]/best",
        "outtmpl": output_template,
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "user_agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
        ),
    }

    if cookie_file and cookie_file.exists():
        ydl_opts["cookiefile"] = str(cookie_file)

    # YouTube now requires po_token + visitor_data alongside cookies on many IPs.
    # yt-dlp expects po_token in the format "CLIENT+TOKEN" (e.g. "web+TOKEN").
    po_token = settings.youtube_po_token
    visitor_data = settings.youtube_visitor_data
    if po_token or visitor_data:
        ydl_opts["extractor_args"] = {
            "youtube": {
                "player_client": ["web"],
            }
        }
        if po_token:
            formatted_po_token = po_token if "+" in po_token else f"web+{po_token}"
            ydl_opts["extractor_args"]["youtube"]["po_token"] = [formatted_po_token]
        if visitor_data:
            ydl_opts["extractor_args"]["youtube"]["visitor_data"] = [visitor_data]

    with YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=True)
        downloaded_path = Path(ydl.prepare_filename(info))
        return downloaded_path


async def _download_stream(url: str, output_path: Path, timeout: float = 120.0) -> Path:
    """Download a media file from a direct URL and save it to disk."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as client:
        async with client.stream("GET", url, headers={"User-Agent": "Mozilla/5.0"}) as response:
            response.raise_for_status()
            async with aiofiles.open(output_path, "wb") as f:
                async for chunk in response.aiter_bytes(chunk_size=8192):
                    await f.write(chunk)
    return output_path


async def _download_from_piped(url: str, output_dir: Path) -> Path:
    """Download a YouTube video via a public Piped instance."""
    video_id = _extract_youtube_video_id(url)
    if not video_id:
        raise ValueError("Could not extract YouTube video ID")

    for instance in settings.piped_instances:
        try:
            api_url = f"{instance}/streams/{video_id}"
            async with httpx.AsyncClient(timeout=20.0) as client:
                resp = await client.get(api_url)
                resp.raise_for_status()
                if "application/json" not in resp.headers.get("content-type", ""):
                    raise ValueError(f"Non-JSON response from Piped instance: {resp.text[:200]}")
                data = resp.json()

            # Prefer a combined stream if available, otherwise fall back to any video stream.
            stream_url: str | None = None
            for stream in data.get("videoStreams", []):
                if stream.get("url") and not stream.get("videoOnly", True):
                    stream_url = stream["url"]
                    break
            if not stream_url:
                for stream in data.get("videoStreams", []):
                    if stream.get("url"):
                        stream_url = stream["url"]
                        break

            if not stream_url:
                continue

            title = re.sub(r"[^\w\-_.]", "_", data.get("title", video_id))[:80]
            output_path = output_dir / f"{title}_{video_id}.mp4"
            return await _download_stream(stream_url, output_path)
        except Exception as exc:
            logger.warning("Piped instance %s failed: %s", instance, exc)
            continue

    raise RuntimeError("All Piped instances failed")


async def _download_from_invidious(url: str, output_dir: Path) -> Path:
    """Download a YouTube video via a public Invidious instance."""
    video_id = _extract_youtube_video_id(url)
    if not video_id:
        raise ValueError("Could not extract YouTube video ID")

    for instance in settings.invidious_instances:
        try:
            api_url = f"{instance}/api/v1/videos/{video_id}"
            async with httpx.AsyncClient(timeout=20.0) as client:
                resp = await client.get(api_url)
                resp.raise_for_status()
                if "application/json" not in resp.headers.get("content-type", ""):
                    snippet = resp.text[:200]
                    raise ValueError(f"Non-JSON response from Invidious instance: {snippet}")
                data = resp.json()

            # formatStreams usually contains combined video+audio formats.
            stream_url: str | None = None
            for stream in data.get("formatStreams", []):
                if stream.get("url"):
                    stream_url = stream["url"]
                    break

            if not stream_url:
                continue

            title = re.sub(r"[^\w\-_.]", "_", data.get("title", video_id))[:80]
            output_path = output_dir / f"{title}_{video_id}.mp4"
            return await _download_stream(stream_url, output_path)
        except Exception as exc:
            logger.warning("Invidious instance %s failed: %s", instance, exc)
            continue

    raise RuntimeError("All Invidious instances failed")


async def download_youtube_video(url: str, output_dir: Path) -> Path:
    """Download a YouTube video, falling back through multiple methods."""
    cookie_file = settings.youtube_cookie_file
    cookie_file_exists = cookie_file and cookie_file.exists()

    # 1. yt-dlp with cookies.
    if cookie_file_exists:
        try:
            logger.info("Trying yt-dlp with cookies")
            return await _download_with_yt_dlp(url, output_dir, cookie_file)
        except Exception as exc:
            logger.warning("yt-dlp with cookies failed: %s", exc)

    # 2. yt-dlp without cookies.
    try:
        logger.info("Trying yt-dlp without cookies")
        return await _download_with_yt_dlp(url, output_dir, None)
    except Exception as exc:
        logger.warning("yt-dlp without cookies failed: %s", exc)

    # 3. Public Piped instances.
    try:
        logger.info("Trying Piped fallback")
        return await _download_from_piped(url, output_dir)
    except Exception as exc:
        logger.warning("Piped fallback failed: %s", exc)

    # 4. Public Invidious instances.
    try:
        logger.info("Trying Invidious fallback")
        return await _download_from_invidious(url, output_dir)
    except Exception as exc:
        logger.warning("Invidious fallback failed: %s", exc)

    raise RuntimeError("All YouTube download methods failed")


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
    return clean_reasoning_tokens(response.text)


async def translate_segments(
    segments: list[dict[str, Any]],
    language: str,
    language_name: str,
    prefer_local: bool = False,
    concurrency: int = 4,
) -> list[dict[str, Any]]:
    """Translate each ASR segment independently so speech can follow its timeline.

    Segments are translated concurrently with a bounded semaphore so one slow
    or hung LLM provider does not stall the whole dubbed-video pipeline. The
    returned list preserves the original segment order.
    """
    semaphore = asyncio.Semaphore(max(1, concurrency))

    non_empty = [
        (index, segment)
        for index, segment in enumerate(segments)
        if str(segment.get("text", "")).strip()
    ]
    total = len(non_empty)
    logger.info(
        "Translating %d ASR segments into %s (concurrency=%d)",
        total,
        language_name,
        max(1, concurrency),
    )

    async def translate_one(index: int, segment: dict[str, Any]) -> dict[str, Any] | None:
        async with semaphore:
            source_text = str(segment.get("text", "")).strip()
            try:
                translated = await translate_text(
                    source_text,
                    language,
                    language_name,
                    prefer_local=prefer_local,
                )
            except Exception as exc:
                logger.error(
                    "Translation failed for segment %d / %d: %s",
                    index + 1,
                    total,
                    exc,
                )
                return None
            logger.info(
                "Translated segment %d / %d (%.1fs-%.1ss)",
                index + 1,
                total,
                float(segment.get("start", 0.0)),
                float(segment.get("end", 0.0)),
            )
            return {
                "text": translated,
                "start": float(segment.get("start", 0.0)),
                "end": float(segment.get("end", 0.0)),
            }

    results = await asyncio.gather(
        *(translate_one(index, segment) for index, segment in non_empty)
    )
    return [item for item in results if item is not None]


async def create_dubbed_video(
    video_path: Path,
    translated_text: str,
    language: str,
    output_path: Path,
    tts_path: Path | None = None,
    translated_segments: list[dict[str, Any]] | None = None,
    video_duration: float | None = None,
) -> dict[str, Any]:
    """Create a dubbed video with each translated utterance placed on its ASR timeline."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    source_duration = video_duration or await probe_duration(video_path)

    if not translated_segments:
        translated_segments = [
            {"text": translated_text, "start": 0.0, "end": source_duration}
        ]

    # Generate one voice clip per source segment, then mix those clips into a
    # track with the same duration as the source video. This prevents a single
    # unconstrained TTS recording from drifting or being cut by -shortest.
    segment_dir = output_path.parent / "tts_segments"
    segment_dir.mkdir(parents=True, exist_ok=True)

    # Prepare TTS tasks: strip parenthetical explanations for speech but keep
    # the full text for subtitle display. Segments whose estimated speech
    # duration exceeds their slot are generated at a faster TTS rate so less
    # post-hoc tempo stretching is needed.
    tts_tasks: list[dict[str, Any]] = []
    for index, segment in enumerate(translated_segments):
        start = max(0.0, min(float(segment.get("start", 0.0)), source_duration))
        end = max(start, min(float(segment.get("end", source_duration)), source_duration))
        if end <= start:
            continue
        full_text = clean_reasoning_tokens(str(segment.get("text", "")).strip())
        if not full_text:
            continue
        speech_text = strip_parentheticals(full_text)
        if not speech_text:
            speech_text = full_text
        speech_text = clean_for_speech(speech_text)
        slot = end - start
        tts_tasks.append(
            {
                "index": index,
                "speech_text": speech_text,
                "full_text": full_text,
                "start": start,
                "end": end,
                "duration": slot,
                "rate": _estimate_tts_rate(speech_text, slot),
                "clip_path": segment_dir / f"segment_{index:04d}.mp3",
            }
        )

    # Generate TTS clips concurrently for speed.
    sem = asyncio.Semaphore(6)

    async def _gen_clip(task: dict[str, Any]) -> dict[str, Any] | None:
        async with sem:
            try:
                await text_to_speech(
                    task["speech_text"],
                    language,
                    task["clip_path"],
                    rate=task["rate"],
                )
                source_dur = await probe_duration(task["clip_path"])
            except Exception as exc:
                logger.error("TTS failed for segment %d: %s", task["index"], exc)
                return None
            return {
                "path": task["clip_path"],
                "start": task["start"],
                "duration": task["duration"],
                "source_duration": source_dur,
                "text": task["full_text"],
                "end": task["end"],
            }

    results = await asyncio.gather(*(_gen_clip(t) for t in tts_tasks))
    clips = sorted(
        (c for c in results if c is not None),
        key=lambda c: c["start"],
    )

    # Dynamic boundary: a clip gets at minimum its gap before the next segment,
    # but can extend up to 2× the gap if its speech at max tempo needs more room.
    # This prevents long translations from being abruptly cut off while bounding
    # overlap so the amix filter never garbles more than one slot-width ahead.
    for i, clip in enumerate(clips):
        next_start = clips[i + 1]["start"] if i + 1 < len(clips) else source_duration
        gap = next_start - clip["start"]
        speech = clip["source_duration"] / MAX_DUB_TEMPO
        clip["hard_limit"] = min(max(gap, speech), gap * 2)

    if tts_path is None:
        tts_path = output_path.with_suffix(".mp3")
    await _build_timed_audio(clips, source_duration, tts_path)

    # Subtitles use the same timestamps as the dubbed clips.
    subtitle_path = output_path.with_suffix(".srt")
    await _create_timed_srt(translated_segments, subtitle_path, source_duration)

    # Replace the original audio while preserving the complete video duration.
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
            "-t",
            f"{source_duration:.3f}",
            "-movflags",
            "+faststart",
            str(output_path),
        ]
    )

    return {
        "video_path": str(output_path),
        "tts_path": str(tts_path),
        "subtitle_path": str(subtitle_path),
        "duration": source_duration,
        "segment_count": len(clips),
    }


MAX_DUB_TEMPO = 1.35
MIN_DUB_TEMPO = 0.85
MAX_TTS_RATE_PCT = 35
# Rough speaking rate of edge-tts neural voices, used only to pre-adjust the
# TTS rate before generation. The real fit is measured after generation.
SPEECH_CHARS_PER_SEC = 15.0


def _estimate_tts_rate(text: str, slot: float) -> str:
    """Pick an edge-tts rate so long translations are spoken faster at the source."""
    if slot <= 0:
        return "+0%"
    estimated = len(text) / SPEECH_CHARS_PER_SEC
    if estimated <= slot:
        return "+0%"
    needed = estimated / slot
    pct = min(round((needed - 1) * 100), MAX_TTS_RATE_PCT)
    return f"+{pct}%" if pct > 0 else "+0%"


def _fit_tempo(actual: float, slot: float, allowed: float) -> tuple[float, float]:
    """Return (tempo, effective_duration) fitting speech inside its window.

    The clip is sped up at most MAX_DUB_TEMPO and slowed at most MIN_DUB_TEMPO.
    effective_duration never exceeds allowed, so clips cannot overlap the next
    segment; extreme cases are trimmed at the boundary instead.
    """
    slot = max(slot, 0.05)
    actual = max(actual, 0.001)
    allowed = max(allowed, 0.05)
    tempo = min(max(actual / slot, MIN_DUB_TEMPO), MAX_DUB_TEMPO)
    effective = min(actual / tempo, allowed)
    return tempo, effective


async def _build_timed_audio(
    clips: list[dict[str, Any]],
    duration: float,
    output_path: Path,
) -> Path:
    """Mix speech clips into a silent track with exact source-video duration."""
    usable = [c for c in clips if float(c.get("hard_limit", c["duration"])) >= 0.15]
    dropped = len(clips) - len(usable)
    if dropped:
        logger.warning("Dropped %d TTS clips with no room before the next segment", dropped)

    args: list[str] = []
    for clip in usable:
        args.extend(["-i", str(clip["path"])])
    args.extend(
        [
            "-f",
            "lavfi",
            "-t",
            f"{duration:.3f}",
            "-i",
            "anullsrc=channel_layout=stereo:sample_rate=48000",
        ]
    )

    filter_parts = []
    for index, clip in enumerate(usable):
        slot = float(clip["duration"])
        actual = float(clip["source_duration"])
        allowed = float(clip.get("hard_limit", slot))
        tempo, effective = _fit_tempo(actual, slot, allowed)
        if effective < (actual / tempo) - 0.05:
            logger.warning(
                "Trimmed segment at %.2fs: speech %.2fs exceeds window %.2fs",
                float(clip["start"]),
                actual,
                allowed,
            )
        tempo_filters = ",".join(_atempo_filters(tempo))
        if tempo_filters:
            tempo_filters += ","
        delay_ms = max(0, round(float(clip["start"]) * 1000))
        filter_parts.append(
            f"[{index}:a]asetpts=PTS-STARTPTS,{tempo_filters}"
            f"apad=whole_dur={effective:.3f},atrim=duration={effective:.3f},"
            f"adelay={delay_ms}:all=1[a{index}]"
        )

    base_index = len(usable)
    mix_inputs = [f"[{base_index}:a]"] + [f"[a{index}]" for index in range(len(usable))]
    filter_parts.append(
        "".join(mix_inputs)
        + f"amix=inputs={len(mix_inputs)}:duration=longest:dropout_transition=0:normalize=0,"
        f"atrim=duration={duration:.3f},asetpts=PTS-STARTPTS[aout]"
    )
    args.extend(
        [
            "-filter_complex",
            ";".join(filter_parts),
            "-map",
            "[aout]",
            "-c:a",
            "libmp3lame",
            "-ar",
            "48000",
            "-ac",
            "2",
            str(output_path),
        ]
    )
    await run_ffmpeg(args)
    return output_path


def _atempo_filters(factor: float) -> list[str]:
    """Represent any tempo factor using ffmpeg's 0.5–2.0 atempo range."""
    filters = []
    while factor > 2.0:
        filters.append("atempo=2.0")
        factor /= 2.0
    while factor < 0.5:
        filters.append("atempo=0.5")
        factor /= 0.5
    if abs(factor - 1.0) > 0.001:
        filters.append(f"atempo={factor:.6f}")
    return filters


async def _create_timed_srt(
    segments: list[dict[str, Any]],
    output_path: Path,
    duration: float,
) -> Path:
    """Create subtitles using translated segment timestamps.

    Enforces a minimum display time so viewers can read each line.
    """
    min_display = 2.5
    lines = []
    subtitle_index = 0
    for segment in segments:
        sentence = strip_markdown(clean_reasoning_tokens(str(segment.get("text", "")).strip()))
        start = max(0.0, min(float(segment.get("start", 0.0)), duration))
        end = max(start, min(float(segment.get("end", duration)), duration))
        if not sentence or end <= start:
            continue
        # Extend short segments so text stays readable.
        if end - start < min_display:
            end = min(start + min_display, duration)
        subtitle_index += 1
        lines.append(f"{subtitle_index}")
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
    job_id: str | None = None,
) -> dict[str, Any]:
    """End-to-end pipeline for video lecture dubbing."""
    output_dir = output_dir or settings.outputs_dir
    output_dir.mkdir(parents=True, exist_ok=True)

    job_id = job_id or _short_id()
    job_dir = output_dir / f"video_job_{job_id}"
    job_dir.mkdir(parents=True, exist_ok=True)

    def _progress(stage: str, **detail: Any) -> None:
        job_progress[job_id] = {"stage": stage, "detail": detail}

    # Step 1: obtain video
    _progress("downloading" if is_youtube else "preparing")
    if is_youtube:
        video_path = await download_youtube_video(str(source), job_dir)
    else:
        video_path = Path(source)

    # Step 2: extract audio
    _progress("extracting_audio")
    audio_path = job_dir / "audio.mp3"
    await extract_audio(video_path, audio_path)

    # Step 3: transcribe
    _progress("transcribing")
    transcription = await asyncio.to_thread(transcribe_audio, audio_path)
    original_text = transcription["text"]
    video_duration = await probe_duration(video_path)
    detected_lang = transcription.get("language", "")
    lang_prob = transcription.get("language_probability", 0.0)
    segments = transcription.get("segments", [])
    truncated = False
    original_duration = None

    if video_duration > MAX_DUB_DURATION:
        original_duration = video_duration
        video_duration = MAX_DUB_DURATION
        truncated = True
        # Trim source video to first 60s
        trimmed_path = job_dir / "trimmed.mp4"
        await run_ffmpeg(
            [
                "-i", str(video_path),
                "-t", str(MAX_DUB_DURATION),
                "-c", "copy",
                "-avoid_negative_ts", "make_zero",
                str(trimmed_path),
            ]
        )
        video_path = trimmed_path
        # Keep only ASR segments starting within the cap
        segments = [s for s in segments if float(s.get("start", 0)) < MAX_DUB_DURATION]

    segment_count = len(segments)
    _progress(
        "transcribing",
        detected_language=detected_lang,
        language_probability=round(lang_prob, 3),
        segments=segment_count,
        duration=round(video_duration, 1),
    )

    # Step 4: translate each ASR segment so the translated speech has source
    # timestamps to follow. The full text is still returned for the UI.
    _progress("translating", segments=segment_count, target=language_name)
    translated_segments = await translate_segments(
        segments,
        language,
        language_name,
        prefer_local=prefer_local,
        concurrency=6,
    )
    translated_text = " ".join(segment["text"] for segment in translated_segments).strip()
    if not translated_text and original_text:
        translated_text = await translate_text(
            original_text,
            language,
            language_name,
            prefer_local=prefer_local,
        )

    # Step 5: dub
    from saksham.audio.tts import get_voice_for_language

    tts_voice = get_voice_for_language(language)
    _progress(
        "generating_speech",
        segments=len(translated_segments),
        voice=tts_voice,
    )
    output_video = job_dir / f"dubbed_{language}.mp4"
    result = await create_dubbed_video(
        video_path,
        translated_text,
        language,
        output_video,
        translated_segments=translated_segments,
        video_duration=video_duration,
    )

    # Step 6: final merge done inside create_dubbed_video
    _progress("merging_video", segment_count=result.get("segment_count", 0))

    job_progress.pop(job_id, None)

    return {
        "job_id": job_id,
        "original_text": original_text,
        "translated_text": translated_text,
        "translated_segments": translated_segments,
        "language": language,
        "detected_language": detected_lang,
        "language_probability": round(lang_prob, 3),
        "tts_voice": tts_voice,
        "truncated": truncated,
        "original_duration": round(original_duration, 1) if original_duration else None,
        **result,
    }


def _short_id() -> str:
    """Generate a short job ID."""
    import uuid

    return uuid.uuid4().hex[:8]
