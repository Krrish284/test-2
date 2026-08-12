"""Download job lifecycle endpoints."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse

from backend.deps import get_manager, get_service
from backend.models.schemas import (
    CreateDownloadResponse,
    DownloadRequest,
    JobProgress,
    JobStatus,
)
from backend.services.job_manager import JobManager
from backend.services.ytdlp_service import YtDlpService
from backend.utils.files import mime_for

router = APIRouter(tags=["downloads"])


@router.post("", response_model=CreateDownloadResponse, status_code=202)
async def create_download(request: Request, payload: DownloadRequest) -> CreateDownloadResponse:
    manager: JobManager = get_manager(request)
    service: YtDlpService = get_service(request)
    semaphore: asyncio.Semaphore = request.app.state.download_semaphore

    job = manager.create_job(payload.url.strip(), payload.media_type, payload.quality.value)
    job.task = asyncio.create_task(service.start_download(job, manager, semaphore))
    return CreateDownloadResponse(job_id=job.job_id, status=job.status)


@router.get("/jobs/{job_id}", response_model=JobProgress)
async def get_job(request: Request, job_id: str) -> JobProgress:
    manager: JobManager = get_manager(request)
    job = manager.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    return manager.snapshot(job)


@router.post("/jobs/{job_id}/cancel", response_model=JobProgress)
async def cancel_job(request: Request, job_id: str) -> JobProgress:
    manager: JobManager = get_manager(request)
    job = manager.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    if not manager.request_cancel(job):
        raise HTTPException(status_code=409, detail="This job can no longer be cancelled.")
    if job.task is not None:
        job.task.cancel()
    return manager.snapshot(job)


@router.get("/jobs/{job_id}/download")
async def download_file(request: Request, job_id: str) -> FileResponse:
    manager: JobManager = get_manager(request)
    job = manager.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    if job.status != JobStatus.COMPLETE or not job.file_path:
        raise HTTPException(status_code=409, detail="File is not ready for download yet.")
    return FileResponse(
        path=job.file_path,
        media_type=mime_for(job.file_path),
        filename=job.file_name,
    )
