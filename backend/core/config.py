"""Application configuration loaded from environment variables and an optional .env file."""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import List

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent

_ENV_PATTERN = re.compile(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$")
_QUOTED = re.compile(r'^["\'](.*)["\']$')


def _load_dotenv(path: Path) -> None:
    """Load KEY=VALUE pairs from a .env file, without overriding existing variables."""
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return
    for raw in lines:
        stripped = raw.strip()
        if not stripped or stripped.startswith("#"):
            continue
        match = _ENV_PATTERN.match(raw)
        if not match:
            continue
        key, value = match.groups()
        value = _QUOTED.sub(r"\1", value).strip()
        os.environ.setdefault(key, value)


def _env(name: str, default: str) -> str:
    return os.environ.get(name, default)


def _env_int(name: str, default: int) -> int:
    try:
        return int(_env(name, str(default)))
    except ValueError:
        return default


def _env_float(name: str, default: float) -> float:
    try:
        return float(_env(name, str(default)))
    except ValueError:
        return default


def _env_bool(name: str, default: bool) -> bool:
    return _env(name, str(default)).strip().lower() in {"1", "true", "yes", "on"}


def _env_list(name: str, default: List[str]) -> List[str]:
    raw = _env(name, "").strip()
    if not raw:
        return list(default)
    return [item.strip() for item in raw.split(",") if item.strip()]


@dataclass(frozen=True)
class Settings:
    """Immutable settings snapshot built once at import time."""

    app_name: str = "ECHODROP"
    app_version: str = "1.0.0"
    debug: bool = field(default_factory=lambda: _env_bool("DEBUG", False))
    host: str = field(default_factory=lambda: _env("HOST", "0.0.0.0"))
    port: int = field(default_factory=lambda: _env_int("PORT", 8000))
    download_dir: Path = field(default_factory=lambda: PROJECT_ROOT / "downloads")
    max_concurrent_downloads: int = field(
        default_factory=lambda: _env_int("MAX_CONCURRENT_DOWNLOADS", 3)
    )
    download_timeout_seconds: float = field(
        default_factory=lambda: _env_float("DOWNLOAD_TIMEOUT_SECONDS", 3600.0)
    )
    max_download_bytes: int = field(
        default_factory=lambda: _env_int("MAX_DOWNLOAD_BYTES", 0)
    )
    search_limit: int = field(default_factory=lambda: _env_int("SEARCH_LIMIT", 12))
    job_ttl_seconds: int = field(default_factory=lambda: _env_int("JOB_TTL_SECONDS", 3600))
    allowed_origins: List[str] = field(default_factory=lambda: _env_list("ALLOWED_ORIGINS", []))


_load_dotenv(PROJECT_ROOT / ".env")
settings = Settings()
