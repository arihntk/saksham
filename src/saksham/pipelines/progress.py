"""Shared in-memory progress store for doubt and study pipelines."""

from __future__ import annotations

from typing import Any

job_progress: dict[str, dict[str, Any]] = {}


def set_progress(job_id: str, stage: str, **detail: Any) -> None:
    job_progress[job_id] = {"stage": stage, "detail": detail}


def get_progress(job_id: str) -> dict[str, Any]:
    return job_progress.get(job_id, {"stage": "", "detail": {}})


def clear_progress(job_id: str) -> None:
    job_progress.pop(job_id, None)
