"""API tests with all yt-dlp network work stubbed out."""

from __future__ import annotations

from fastapi.testclient import TestClient

from backend.main import app
from backend.models.schemas import SearchResult


async def _stub_search(query: str, limit: int) -> list[SearchResult]:
    return [
        SearchResult(
            id="abc123",
            title="Test Track",
            url="https://example.com/watch?v=abc123",
            thumbnail="https://i.ytimg.com/vi/abc123/hqdefault.jpg",
            duration=215.0,
            uploader="Test Artist",
            view_count=12345,
        )
    ]


def test_health(client: TestClient) -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["app"] == "ECHODROP"


def test_search_requires_query(client: TestClient) -> None:
    response = client.get("/api/search")
    assert response.status_code == 422


def test_search_success(client: TestClient, monkeypatch) -> None:
    monkeypatch.setattr(app.state.ytdlp, "search", _stub_search)
    response = client.get("/api/search?q=test%20track")
    assert response.status_code == 200
    body = response.json()
    assert body["count"] == 1
    assert body["results"][0]["title"] == "Test Track"


def test_search_empty_results(client: TestClient, monkeypatch) -> None:
    async def _no_results(query: str, limit: int) -> list[SearchResult]:
        return []

    monkeypatch.setattr(app.state.ytdlp, "search", _no_results)
    response = client.get("/api/search?q=nothing")
    assert response.status_code == 200
    assert response.json()["count"] == 0


async def _complete_job(job, manager, semaphore) -> None:
    manager.set_title_meta(job, "Test Video", None)
    manager.complete(job, "C:/fake/media.mp4", "Test Video.mp4", 1048576)


def test_download_flow(client: TestClient, monkeypatch) -> None:
    monkeypatch.setattr(app.state.ytdlp, "start_download", _complete_job)
    response = client.post(
        "/api/downloads",
        json={"url": "https://youtube.com/watch?v=xyz", "media_type": "video", "quality": "best"},
    )
    assert response.status_code == 202
    job_id = response.json()["job_id"]

    progress = client.get(f"/api/downloads/jobs/{job_id}")
    assert progress.status_code == 200
    body = progress.json()
    assert body["status"] == "complete"
    assert body["title"] == "Test Video"
    assert body["file_name"] == "Test Video.mp4"


def test_unknown_job_404(client: TestClient) -> None:
    assert client.get("/api/downloads/jobs/nope").status_code == 404
    assert client.post("/api/downloads/jobs/nope/cancel").status_code == 404


def test_cancel_flow(client: TestClient) -> None:
    manager = app.state.job_manager
    job = manager.create_job("https://youtube.com/watch?v=abc", "video", "best")
    response = client.post(f"/api/downloads/jobs/{job.job_id}/cancel")
    assert response.status_code == 200
    assert response.json()["status"] == "cancelled"
    manager.delete(job.job_id)
