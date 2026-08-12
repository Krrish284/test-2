"""Async wrapper around yt-dlp for searching and downloading media."""

from __future__ import annotations

import asyncio
import shutil
from pathlib import Path
from typing import Any, Dict, List, Optional

import yt_dlp
from yt_dlp.utils import DownloadCancelled

from backend.core.config import settings
from backend.models.schemas import JobStatus, MediaType, SearchResult
from backend.services.job_manager import (
    CancelRequested,
    Job,
    JobManager,
    SizeLimitExceeded,
)
from backend.utils.files import remove_job_directory, safe_file_name

_HEIGHT_FILTERS = {"1080p": 1080, "720p": 720, "480p": 480}


def _resolve_ffmpeg() -> Optional[str]:
    """Locate an ffmpeg binary: system install first, then the bundled one."""
    system_binary = shutil.which("ffmpeg")
    if system_binary:
        return system_binary
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


class DownloadError(RuntimeError):
    """Raised when yt-dlp cannot complete a search or download."""


class YtDlpService:
    """Coordinates yt-dlp work on the thread pool with live progress reporting."""

    def __init__(self) -> None:
        self._ffmpeg: Optional[str] = _resolve_ffmpeg()

    @property
    def ffmpeg_available(self) -> bool:
        return self._ffmpeg is not None

    # ------------------------------------------------------------------ search

    async def search(self, query: str, limit: int) -> List[SearchResult]:
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(None, self._search_sync, query, limit)

    def _search_sync(self, query: str, limit: int) -> List[SearchResult]:
        target = query.strip()
        if not self._looks_like_url(target):
            target = f"ytsearch{limit}:{target}"
        options: Dict[str, Any] = {
            "quiet": True,
            "no_warnings": True,
            "skip_download": True,
            "noplaylist": True,
            "socket_timeout": 30,
        }
        try:
            with yt_dlp.YoutubeDL(options) as ydl:
                info = ydl.extract_info(target, download=False)
        except Exception as exc:
            raise DownloadError(f"Could not resolve {query!r}: {exc}") from exc

        results: List[SearchResult] = []
        for entry in info.get("entries") or []:
            if entry:
                results.append(self._to_search_result(entry))
        if not results and info.get("id"):
            results.append(self._to_search_result(info))
        return results

    @staticmethod
    def _looks_like_url(value: str) -> bool:
        lowered = value.lower()
        return lowered.startswith(
            ("http://", "https://", "www.", "youtu.be/", "youtube.com/")
        )

    @staticmethod
    def _to_search_result(entry: Dict[str, Any]) -> SearchResult:
        live = entry.get("live_status") == "is_live" or bool(entry.get("is_live"))
        return SearchResult(
            id=str(entry.get("id") or ""),
            title=str(entry.get("title") or "Untitled"),
            url=str(
                entry.get("webpage_url")
                or entry.get("original_url")
                or entry.get("url")
                or ""
            ),
            thumbnail=entry.get("thumbnail"),
            duration=entry.get("duration"),
            uploader=entry.get("uploader"),
            channel=entry.get("channel"),
            view_count=entry.get("view_count"),
            live=live,
        )

    # -------------------------------------------------------------- download

    async def start_download(
        self, job: Job, manager: JobManager, semaphore: asyncio.Semaphore
    ) -> None:
        """Run a download job, honoring the global concurrency limit."""
        async with semaphore:
            if job.cancel_requested:
                manager.set_status(job, JobStatus.CANCELLED)
                return
            manager.set_status(job, JobStatus.RESOLVING)
            loop = asyncio.get_running_loop()
            try:
                await asyncio.wait_for(
                    loop.run_in_executor(None, self._download_sync, job, manager),
                    timeout=settings.download_timeout_seconds,
                )
            except asyncio.CancelledError:
                manager.request_cancel(job)
                remove_job_directory(job)
                raise
            except asyncio.TimeoutError:
                manager.request_cancel(job)
                remove_job_directory(job)
                manager.set_error(
                    job,
                    f"Download timed out after {settings.download_timeout_seconds:.0f} seconds.",
                )
            except CancelRequested:
                remove_job_directory(job)
            except SizeLimitExceeded:
                remove_job_directory(job)
            except Exception as exc:
                if (
                    manager.get(job.job_id) is not None
                    and job.status
                    not in (JobStatus.ERROR, JobStatus.CANCELLED, JobStatus.COMPLETE)
                ):
                    manager.set_error(job, f"Download failed: {exc}")
                remove_job_directory(job)

    def _download_sync(self, job: Job, manager: JobManager) -> None:
        job_dir = settings.download_dir / job.job_id
        job_dir.mkdir(parents=True, exist_ok=True)
        options = self._build_options(job, job_dir, manager)
        try:
            with yt_dlp.YoutubeDL(options) as ydl:
                info = ydl.extract_info(job.url, download=True)
            manager.set_title_meta(job, info.get("title"), info.get("thumbnail"))
            if job.cancel_requested:
                raise CancelRequested()
            self._finalize(job, manager, job_dir)
        except DownloadCancelled as exc:
            if job.cancel_requested:
                manager.set_status(job, JobStatus.CANCELLED)
                raise CancelRequested() from exc
            message = (
                "File exceeds the configured download size limit."
                if settings.max_download_bytes
                else "The download was interrupted."
            )
            manager.set_error(job, message)
            raise SizeLimitExceeded() from exc
        except CancelRequested:
            raise
        except Exception as exc:
            if not job.cancel_requested:
                manager.set_error(job, str(exc)[:2000])
            raise

    def _build_options(
        self, job: Job, job_dir: Path, manager: JobManager
    ) -> Dict[str, Any]:
        options: Dict[str, Any] = {
            "outtmpl": str(job_dir / "media.%(ext)s"),
            "format": self._format_selector(job),
            "noplaylist": True,
            "quiet": True,
            "no_warnings": True,
            "noprogress": True,
            "windowsfilenames": True,
            "socket_timeout": 30,
            "retries": 3,
            "fragment_retries": 3,
            "file_access_retries": 3,
            "extractor_retries": 2,
            "progress_hooks": [lambda data: self._on_progress(job, manager, data)],
        }
        if self._ffmpeg:
            options["ffmpeg_location"] = self._ffmpeg
            options["merge_output_format"] = "mp4"
        if job.media_type == MediaType.AUDIO and self._ffmpeg:
            options["postprocessors"] = [
                {
                    "key": "FFmpegExtractAudio",
                    "preferredcodec": "mp3",
                    "preferredquality": "192",
                }
            ]
        return options

    def _format_selector(self, job: Job) -> str:
        height = _HEIGHT_FILTERS.get(job.quality)
        height_filter = f"[height<=?{height}]" if height else ""
        if job.media_type == MediaType.VIDEO:
            if self._ffmpeg:
                return f"bestvideo*{height_filter}+bestaudio/best{height_filter}"
            return f"best[ext=mp4]{height_filter}/best{height_filter}"
        if self._ffmpeg:
            return "bestaudio/best"
        return "bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best"

    def _on_progress(
        self, job: Job, manager: JobManager, data: Dict[str, Any]
    ) -> None:
        if job.cancel_requested:
            raise DownloadCancelled("cancelled by user")
        status = data.get("status")
        if status == "downloading":
            total = data.get("total_bytes") or data.get("total_bytes_estimate")
            if settings.max_download_bytes and total and total > settings.max_download_bytes:
                raise DownloadCancelled("download exceeds size limit")
            manager.update_progress(
                job,
                downloaded=int(data.get("downloaded_bytes") or 0),
                total=int(total) if total else None,
                speed=data.get("speed"),
                eta=data.get("eta"),
            )
        elif status == "finished":
            manager.mark_processing(job)

    @staticmethod
    def _finalize(job: Job, manager: JobManager, job_dir: Path) -> None:
        preferred_ext = "mp3" if job.media_type == MediaType.AUDIO else "mp4"
        candidates = sorted(
            job_dir.glob("media.*"), key=lambda path: path.stat().st_size, reverse=True
        )
        file_path = next(
            (p for p in candidates if p.suffix.lstrip(".") == preferred_ext),
            candidates[0] if candidates else None,
        )
        if file_path is None:
            raise DownloadError("Download finished but no file was produced.")
        file_size = file_path.stat().st_size
        base_name = safe_file_name(job.title or "media")
        file_name = f"{base_name}.{file_path.suffix.lstrip('.')}"
        manager.complete(job, str(file_path), file_name, file_size)

    def cleanup_job_files(self, job: Job) -> None:
        remove_job_directory(job)
