"""API request/response models."""

from __future__ import annotations

from enum import Enum
from typing import List, Optional

from pydantic import BaseModel, Field


class MediaType(str, Enum):
    VIDEO = "video"
    AUDIO = "audio"


class Quality(str, Enum):
    BEST = "best"
    P1080 = "1080p"
    P720 = "720p"
    P480 = "480p"


class JobStatus(str, Enum):
    QUEUED = "queued"
    RESOLVING = "resolving"
    DOWNLOADING = "downloading"
    PROCESSING = "processing"
    COMPLETE = "complete"
    ERROR = "error"
    CANCELLED = "cancelled"


class SearchResult(BaseModel):
    """A single search hit returned by yt-dlp."""

    id: str
    title: str
    url: str
    thumbnail: Optional[str] = None
    duration: Optional[float] = None
    uploader: Optional[str] = None
    channel: Optional[str] = None
    view_count: Optional[int] = None
    live: bool = False


class SearchResponse(BaseModel):
    query: str
    count: int
    results: List[SearchResult] = Field(default_factory=list)


class DownloadRequest(BaseModel):
    url: str = Field(..., min_length=1, max_length=2048)
    media_type: MediaType = MediaType.VIDEO
    quality: Quality = Quality.BEST


class CreateDownloadResponse(BaseModel):
    job_id: str
    status: JobStatus


class JobProgress(BaseModel):
    """Live snapshot of a download job."""

    job_id: str
    status: JobStatus
    progress: float = Field(default=0.0, ge=0, le=100)
    downloaded_bytes: int = 0
    total_bytes: Optional[int] = None
    speed: Optional[float] = None
    eta: Optional[float] = None
    title: Optional[str] = None
    thumbnail: Optional[str] = None
    file_name: Optional[str] = None
    file_size: Optional[int] = None
    media_type: MediaType
    quality: str
    error: Optional[str] = None
    cancelable: bool = False


class ErrorResponse(BaseModel):
    detail: str
