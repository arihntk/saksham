"""FastAPI backend for Saksham."""

from __future__ import annotations

import asyncio
import base64
import logging
import re
import shutil
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from saksham.agents.doubt_agent import solve_doubt
from saksham.audio.asr import transcribe_audio_bytes
from saksham.audio.tts import text_to_speech_bytes
from saksham.config import settings
from saksham.models.llm_client import llm_client
from saksham.pipelines.progress import get_progress as get_shared_progress
from saksham.pipelines.study_material import convert_pdf_to_translated_pdf
from saksham.pipelines.video_pipeline import job_progress, process_video_lecture
from saksham.rag.document_ingest import ingest_pdf_document, ingest_text_documents
from saksham.rag.qdrant_store import get_store
from saksham.utils.text import clean_for_speech, clean_reasoning_tokens

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan manager."""
    logger.info("Starting Saksham backend...")
    settings.ensure_dirs()
    yield
    logger.info("Shutting down Saksham backend...")
    await llm_client.close()


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    lifespan=lifespan,
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins.split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    """Catch unhandled errors and return JSON with CORS headers so the frontend
    can read the error message instead of getting a opaque 'Failed to fetch'.
    """
    logger.exception("Unhandled error: %s", exc)
    origin = request.headers.get("origin")
    headers: dict[str, str] = {}
    allowed_origins = {o.strip() for o in settings.cors_origins.split(",")}
    if origin and origin in allowed_origins:
        headers["Access-Control-Allow-Origin"] = origin
        headers["Access-Control-Allow-Credentials"] = "true"
    return JSONResponse(
        status_code=500,
        content={"detail": str(exc)},
        headers=headers,
    )


@app.get("/")
async def root() -> dict[str, str]:
    return {"message": "Saksham API is running", "version": settings.app_version}


@app.get("/health")
async def health() -> dict[str, Any]:
    local_status = await llm_client.local_status()
    return {
        "status": "ok",
        "local_litert": local_status,
        "azure_speech_configured": bool(settings.azure_speech_key and settings.azure_speech_region),
        "azure_embeddings_configured": bool(
            settings.azure_openai_api_key
            and settings.azure_openai_endpoint
            and settings.azure_openai_embedding_deployment
        ),
        "supported_languages": settings.supported_languages,
    }


@app.get("/languages")
async def languages() -> dict[str, str]:
    return settings.supported_languages


@app.post("/doubt/text")
async def doubt_text(
    question: str = Form(...),
    language: str = Form("hi"),
    agentic: bool = Form(False),
    prefer_local: bool = Form(False),
    job_id: str = Form(""),
) -> dict[str, Any]:
    """Answer a text-based doubt."""
    if language not in settings.supported_languages:
        raise HTTPException(status_code=400, detail="Unsupported language")

    result = await solve_doubt(
        question=question,
        language=language,
        agentic=agentic,
        prefer_local=prefer_local,
        job_id=job_id or None,
    )
    return result


@app.post("/doubt/voice")
async def doubt_voice(
    audio: UploadFile = File(...),
    language: str = Form("hi"),
    agentic: bool = Form(False),
    prefer_local: bool = Form(False),
    job_id: str = Form(""),
) -> JSONResponse:
    """Answer a voice-based doubt and return voice output."""
    if language not in settings.supported_languages:
        raise HTTPException(status_code=400, detail="Unsupported language")

    audio_bytes = await audio.read()
    filename = audio.filename or "audio.webm"
    transcription = transcribe_audio_bytes(audio_bytes, suffix=Path(filename).suffix)
    question = transcription["text"]

    result = await solve_doubt(
        question=question,
        language=language,
        agentic=agentic,
        prefer_local=prefer_local,
        job_id=job_id or None,
    )

    # Generate TTS for the answer
    answer = clean_for_speech(clean_reasoning_tokens(result["answer"]))
    tts_bytes = await text_to_speech_bytes(answer, language)

    return JSONResponse(
        content={
            "question": question,
            "answer": answer,
            "language": language,
            "provider": result.get("provider"),
            "model": result.get("model"),
            "sources": result.get("sources", []),
            "audio_base64": base64.b64encode(tts_bytes).decode("utf-8"),
        }
    )


def _require_video_processing() -> None:
    """Refuse video requests when the host has video processing disabled."""
    if settings.disable_video_processing:
        raise HTTPException(
            status_code=503,
            detail="Video processing is disabled on this deployment.",
        )


@app.post("/video/youtube")
async def video_youtube(
    url: str = Form(...),
    language: str = Form("hi"),
    prefer_local: bool = Form(False),
    job_id: str = Form(""),
) -> dict[str, Any]:
    """Dub a YouTube video into a regional language."""
    _require_video_processing()
    if language not in settings.supported_languages:
        raise HTTPException(status_code=400, detail="Unsupported language")

    try:
        result = await process_video_lecture(
            source=url,
            language=language,
            language_name=settings.supported_languages[language],
            is_youtube=True,
            prefer_local=prefer_local,
            job_id=job_id or None,
        )
        return result
    except Exception as exc:
        logger.exception("YouTube video processing failed: %s", exc)
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/video/upload")
async def video_upload(
    video: UploadFile = File(...),
    language: str = Form("hi"),
    prefer_local: bool = Form(False),
    job_id: str = Form(""),
) -> dict[str, Any]:
    """Dub an uploaded video into a regional language."""
    _require_video_processing()
    if language not in settings.supported_languages:
        raise HTTPException(status_code=400, detail="Unsupported language")

    filename = video.filename or "upload.mp4"
    upload_path = settings.uploads_dir / f"{uuid.uuid4().hex}_{filename}"
    with open(upload_path, "wb") as f:
        shutil.copyfileobj(video.file, f)

    result = await process_video_lecture(
        source=upload_path,
        language=language,
        language_name=settings.supported_languages[language],
        is_youtube=False,
        prefer_local=prefer_local,
        job_id=job_id or None,
    )
    return result


@app.get("/video/progress/{job_id}")
async def video_progress(job_id: str) -> dict[str, Any]:
    """Poll current pipeline stage and metadata for a running job."""
    _require_video_processing()
    entry = job_progress.get(job_id)
    if entry is None:
        return {"job_id": job_id, "stage": "", "detail": {}}
    return {"job_id": job_id, **entry}


@app.get("/doubt/progress/{job_id}")
async def doubt_progress(job_id: str) -> dict[str, Any]:
    """Poll current doubt pipeline stage and metadata."""
    entry = get_shared_progress(job_id)
    return {"job_id": job_id, **entry}


@app.get("/study/progress/{job_id}")
async def study_progress(job_id: str) -> dict[str, Any]:
    """Poll current study pipeline stage and metadata."""
    entry = get_shared_progress(job_id)
    return {"job_id": job_id, **entry}


def _find_dubbed_video(job_id: str) -> Path:
    """Resolve a generated video without allowing a path to escape outputs."""
    if not re.fullmatch(r"[a-f0-9]{8}", job_id):
        raise HTTPException(status_code=404, detail="Video not found")
    job_dir = settings.outputs_dir / f"video_job_{job_id}"
    for file in job_dir.glob("dubbed_*.mp4"):
        return file
    raise HTTPException(status_code=404, detail="Video not found")


@app.get("/video/stream/{job_id}")
async def video_stream(job_id: str) -> FileResponse:
    """Stream a generated dubbed video for in-browser playback."""
    _require_video_processing()
    video_path = _find_dubbed_video(job_id)
    return FileResponse(
        video_path,
        media_type="video/mp4",
        filename=video_path.name,
        headers={"Content-Disposition": f'inline; filename="{video_path.name}"'},
    )


@app.get("/video/download/{job_id}")
async def video_download(job_id: str) -> FileResponse:
    """Download a generated dubbed video."""
    _require_video_processing()
    video_path = _find_dubbed_video(job_id)
    return FileResponse(video_path, media_type="video/mp4", filename=video_path.name)


@app.post("/study/convert")
async def study_convert(
    pdf: UploadFile = File(...),
    language: str = Form("hi"),
    prefer_local: bool = Form(False),
    job_id: str = Form(""),
) -> JSONResponse:
    """Convert uploaded PDF to translated PDF preserving images."""
    if language not in settings.supported_languages:
        raise HTTPException(status_code=400, detail="Unsupported language")

    filename = pdf.filename or "upload.pdf"
    upload_path = settings.uploads_dir / f"{uuid.uuid4().hex}_{filename}"
    with open(upload_path, "wb") as f:
        shutil.copyfileobj(pdf.file, f)

    result = await convert_pdf_to_translated_pdf(
        pdf_path=upload_path,
        language=language,
        max_pages=2,
        prefer_local=prefer_local,
        job_id=job_id or None,
    )

    return JSONResponse(
        content={
            "pdf_base64": result["pdf_base64"],
            "pages_processed": result["pages_processed"],
            "translated_count": result.get("translated_count", 0),
            "failed_count": result.get("failed_count", 0),
            "language": result["language"],
        }
    )


def _knowledge_status() -> dict[str, Any]:
    """Synchronous helper for /knowledge/status."""
    try:
        store = get_store()
        results = store.hybrid_search("overview", top_k=1)
        ready = len(results) > 0
        return {"ready": ready, "has_documents": ready}
    except Exception as exc:
        logger.warning("Knowledge status check failed: %s", exc)
        return {"ready": False, "has_documents": False, "error": str(exc)}


@app.get("/knowledge/status")
async def knowledge_status() -> dict[str, Any]:
    """Report whether the knowledge base has indexed documents."""
    return await asyncio.to_thread(_knowledge_status)


def _ingest_text(texts: list[str], source: str) -> dict[str, Any]:
    """Synchronous helper for text ingestion."""
    store = get_store()
    chunks = ingest_text_documents(
        texts=texts,
        metadata=[{"source": source} for _ in texts],
    )
    ids = store.ingest_documents(chunks)
    return {"ingested_chunks": len(ids), "source": source}


@app.post("/knowledge/ingest/text")
async def ingest_text(
    texts: list[str] = Form(...),
    source: str = Form("manual"),
) -> dict[str, Any]:
    """Ingest plain text documents into the knowledge base."""
    return await asyncio.to_thread(_ingest_text, texts, source)


def _ingest_pdf(upload_path: Path, filename: str, replace_existing: bool) -> dict[str, Any]:
    """Synchronous helper for PDF ingestion."""
    store = get_store()
    cleared_chunks = store.clear() if replace_existing else 0
    chunks = ingest_pdf_document(upload_path, source_name=filename)
    ids = store.ingest_documents(chunks)
    return {
        "ingested_chunks": len(ids),
        "cleared_chunks": cleared_chunks,
        "source": filename,
    }


@app.post("/knowledge/ingest/pdf")
async def ingest_pdf(
    pdf: UploadFile = File(...),
    replace_existing: bool = Form(True),
) -> dict[str, Any]:
    """Replace or append a PDF in the knowledge base."""
    filename = pdf.filename or "upload.pdf"
    upload_path = settings.uploads_dir / f"{uuid.uuid4().hex}_{filename}"
    with open(upload_path, "wb") as f:
        shutil.copyfileobj(pdf.file, f)

    return await asyncio.to_thread(_ingest_pdf, upload_path, filename, replace_existing)


@app.post("/knowledge/clear")
async def clear_knowledge() -> dict[str, Any]:
    """Clear all indexed knowledge chunks."""
    cleared = await asyncio.to_thread(get_store().clear)
    return {"cleared_chunks": cleared}


def _search_knowledge(query: str, top_k: int) -> dict[str, Any]:
    """Synchronous helper for knowledge search."""
    store = get_store()
    results = store.hybrid_search(query, top_k=top_k)
    return {"query": query, "results": results}


@app.post("/knowledge/search")
async def search_knowledge(
    query: str = Form(...),
    top_k: int = Form(5),
) -> dict[str, Any]:
    """Search the knowledge base."""
    return await asyncio.to_thread(_search_knowledge, query, top_k)


@app.post("/tts")
async def tts_endpoint(
    text: str = Form(...),
    language: str = Form("hi"),
) -> dict[str, Any]:
    """Generate TTS audio and return base64."""
    audio_bytes = await text_to_speech_bytes(text, language)
    return {
        "text": text,
        "language": language,
        "audio_base64": base64.b64encode(audio_bytes).decode("utf-8"),
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8000)
