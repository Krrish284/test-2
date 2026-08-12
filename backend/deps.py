"""Request-scoped dependency accessors bound to the FastAPI app state."""

from __future__ import annotations

import asyncio

from fastapi import Request

from backend.services.job_manager import JobManager
from backend.services.ytdlp_service import YtDlpService


def get_service(request: Request) -> YtDlpService:
    return request.app.state.ytdlp


def get_manager(request: Request) -> JobManager:
    return request.app.state.job_manager


def get_semaphore(request: Request) -> asyncio.Semaphore:
    return request.app.state.download_semaphore
