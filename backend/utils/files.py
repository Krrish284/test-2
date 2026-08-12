"""Filesystem helpers for downloaded media."""

from __future__ import annotations

import mimetypes
import re
import shutil
from pathlib import Path

from backend.core.config import settings
from backend.services.job_manager import Job


def safe_file_name(name: str, max_length: int = 120) -> str:
    """Build a filesystem-safe base name from a media title."""
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name).strip(" .")
    cleaned = re.sub(r"\s+", " ", cleaned)
    if not cleaned:
        cleaned = "media"
    return cleaned[:max_length].rstrip(". ")


def mime_for(path: str) -> str:
    """Guess the MIME type of a file by its name."""
    guessed, _ = mimetypes.guess_type(Path(path).name)
    return guessed or "application/octet-stream"


def remove_job_directory(job: Job) -> None:
    """Recursively delete the working directory that holds a job's media."""
    if job.file_path:
        target = Path(job.file_path).parent
    elif job.job_id:
        target = settings.download_dir / job.job_id
    else:
        return
    shutil.rmtree(target, ignore_errors=True)
