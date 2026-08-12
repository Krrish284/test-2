"""In-memory store for download jobs with thread-safe progress updates."""

from __future__ import annotations

import threading
import time
import uuid
from typing import Any, Dict, List, Optional

from backend.models.schemas import JobProgress, JobStatus, MediaType


class Job:
    """Mutable state of a single download job.

    Fields are mutated from the yt-dlp worker thread (progress hooks) and read
    from the event loop; every mutation happens under the JobManager lock.
    """

    def __init__(self, job_id: str, url: str, media_type: MediaType, quality: str) -> None:
        self.job_id = job_id
        self.url = url
        self.media_type = media_type
        self.quality = quality
        self.status = JobStatus.QUEUED
        self.progress: float = 0.0
        self.downloaded_bytes: int = 0
        self.total_bytes: Optional[int] = None
        self.speed: Optional[float] = None
        self.eta: Optional[float] = None
        self.title: Optional[str] = None
        self.thumbnail: Optional[str] = None
        self.file_path: Optional[str] = None
        self.file_name: Optional[str] = None
        self.file_size: Optional[int] = None
        self.error: Optional[str] = None
        self.cancel_requested: bool = False
        self.task: Any = None
        self.created_at: float = time.time()


class CancelRequested(Exception):
    """Raised inside the worker when the user asked to cancel the download."""


class SizeLimitExceeded(Exception):
    """Raised when a download exceeds MAX_DOWNLOAD_BYTES."""


class JobManager:
    """Thread-safe registry of active download jobs."""

    def __init__(self) -> None:
        self._jobs: Dict[str, Job] = {}
        self._lock = threading.Lock()

    def create_job(self, url: str, media_type: MediaType, quality: str) -> Job:
        job = Job(uuid.uuid4().hex[:12], url, media_type, quality)
        with self._lock:
            self._jobs[job.job_id] = job
        return job

    def get(self, job_id: str) -> Optional[Job]:
        with self._lock:
            return self._jobs.get(job_id)

    def delete(self, job_id: str) -> None:
        with self._lock:
            self._jobs.pop(job_id, None)

    def all(self) -> List[Job]:
        with self._lock:
            return list(self._jobs.values())

    def set_status(self, job: Job, status: JobStatus) -> None:
        with self._lock:
            job.status = status

    def set_error(self, job: Job, message: str) -> None:
        with self._lock:
            job.status = JobStatus.ERROR
            job.error = message[:2000]

    def set_title_meta(self, job: Job, title: Optional[str], thumbnail: Optional[str]) -> None:
        with self._lock:
            if title:
                job.title = title
            if thumbnail:
                job.thumbnail = thumbnail

    def update_progress(
        self,
        job: Job,
        downloaded: int,
        total: Optional[int],
        speed: Optional[float],
        eta: Optional[float],
    ) -> None:
        with self._lock:
            if job.status in (JobStatus.COMPLETE, JobStatus.CANCELLED, JobStatus.ERROR):
                return
            job.status = JobStatus.DOWNLOADING
            job.downloaded_bytes = downloaded
            job.total_bytes = total
            job.speed = speed
            job.eta = eta
            if total:
                job.progress = min(100.0, downloaded / total * 100)

    def mark_processing(self, job: Job) -> None:
        with self._lock:
            if job.status not in (JobStatus.CANCELLED, JobStatus.ERROR, JobStatus.COMPLETE):
                job.status = JobStatus.PROCESSING
                job.progress = 99.0

    def complete(
        self, job: Job, file_path: str, file_name: str, file_size: int
    ) -> None:
        with self._lock:
            job.file_path = file_path
            job.file_name = file_name
            job.file_size = file_size
            job.status = JobStatus.COMPLETE
            job.progress = 100.0

    def request_cancel(self, job: Job) -> bool:
        """Flag a job for cancellation. Returns False if it is already terminal."""
        with self._lock:
            if job.status in (JobStatus.COMPLETE, JobStatus.CANCELLED, JobStatus.ERROR):
                return False
            job.cancel_requested = True
            job.status = JobStatus.CANCELLED
            return True

    def snapshot(self, job: Job) -> JobProgress:
        with self._lock:
            return JobProgress(
                job_id=job.job_id,
                status=job.status,
                progress=round(job.progress, 1),
                downloaded_bytes=job.downloaded_bytes,
                total_bytes=job.total_bytes,
                speed=job.speed,
                eta=job.eta,
                title=job.title,
                thumbnail=job.thumbnail,
                file_name=job.file_name,
                file_size=job.file_size,
                media_type=job.media_type,
                quality=job.quality,
                error=job.error,
                cancelable=job.status
                in (JobStatus.QUEUED, JobStatus.RESOLVING, JobStatus.DOWNLOADING),
            )

    def expire_stale(self, ttl_seconds: int) -> List[Job]:
        """Return finished jobs older than the TTL and drop them from the registry."""
        cutoff = time.time() - ttl_seconds
        stale: List[Job] = []
        with self._lock:
            for job in self._jobs.values():
                if (
                    job.status
                    in (JobStatus.COMPLETE, JobStatus.ERROR, JobStatus.CANCELLED)
                    and job.created_at < cutoff
                ):
                    stale.append(job)
            for job in stale:
                self._jobs.pop(job.job_id, None)
        return stale
