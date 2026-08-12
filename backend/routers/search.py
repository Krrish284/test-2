"""Search endpoint backed by yt-dlp."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, Request

from backend.core.config import settings
from backend.deps import get_service
from backend.models.schemas import SearchResponse
from backend.services.ytdlp_service import DownloadError, YtDlpService

router = APIRouter(tags=["search"])


@router.get("", response_model=SearchResponse)
async def search_media(
    request: Request,
    q: str = Query(
        ..., min_length=1, max_length=200, description="Song, artist, or video name."
    ),
    limit: int = Query(
        default=settings.search_limit,
        ge=1,
        le=30,
        description="Number of results to return.",
    ),
) -> SearchResponse:
    service: YtDlpService = get_service(request)
    try:
        results = await service.search(q, limit)
    except DownloadError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502, detail=f"Search failed: {exc}"
        ) from exc
    return SearchResponse(query=q, count=len(results), results=results)
