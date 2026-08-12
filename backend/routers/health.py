"""Service health and capability endpoint."""

from __future__ import annotations

from fastapi import APIRouter, Request

from backend.core.config import settings
from backend.deps import get_service
from backend.services.ytdlp_service import YtDlpService

router = APIRouter(tags=["health"])


@router.get("")
async def health(request: Request) -> dict:
    service: YtDlpService = get_service(request)
    return {
        "status": "ok",
        "app": settings.app_name,
        "version": settings.app_version,
        "ffmpeg": service.ffmpeg_available,
        "max_concurrent_downloads": settings.max_concurrent_downloads,
        "search_limit": settings.search_limit,
        "download_dir": str(settings.download_dir.resolve()),
    }
