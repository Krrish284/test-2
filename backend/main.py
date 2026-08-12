"""FastAPI application entrypoint for the ECHODROP media downloader."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from backend.core.config import PROJECT_ROOT, settings
from backend.routers import downloads, health, search
from backend.services.job_manager import JobManager
from backend.services.ytdlp_service import YtDlpService

logger = logging.getLogger("echodrop")

FRONTEND_DIR: Path = PROJECT_ROOT / "frontend"


async def _janitor(manager: JobManager, service: YtDlpService) -> None:
    """Periodically reclaim finished jobs and their on-disk media."""
    while True:
        await asyncio.sleep(60)
        for job in manager.expire_stale(settings.job_ttl_seconds):
            service.cleanup_job_files(job)
            logger.info("Reclaimed job %s", job.job_id)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings.download_dir.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(
        level=logging.DEBUG if settings.debug else logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    janitor = asyncio.create_task(_janitor(app.state.job_manager, app.state.ytdlp))
    try:
        yield
    finally:
        janitor.cancel()
        for job in app.state.job_manager.all():
            app.state.job_manager.request_cancel(job)
            if job.task is not None:
                job.task.cancel()


def create_app() -> FastAPI:
    app = FastAPI(title=settings.app_name, version=settings.app_version, lifespan=lifespan)

    app.state.ytdlp = YtDlpService()
    app.state.job_manager = JobManager()
    app.state.download_semaphore = asyncio.Semaphore(settings.max_concurrent_downloads)

    if settings.allowed_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.allowed_origins,
            allow_methods=["*"],
            allow_headers=["*"],
        )

    app.include_router(search.router, prefix="/api/search")
    app.include_router(downloads.router, prefix="/api/downloads")
    app.include_router(health.router, prefix="/api/health")

    if FRONTEND_DIR.is_dir():
        app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")

    return app


app = create_app()
