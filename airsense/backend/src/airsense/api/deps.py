"""FastAPI dependencies for DB sessions, rate limiting, and artifacts paths."""

from __future__ import annotations

import time
from collections import defaultdict, deque
from collections.abc import Generator
from functools import lru_cache
from pathlib import Path

from fastapi import HTTPException, Request
from sqlalchemy import Engine
from sqlalchemy.orm import Session, sessionmaker

from airsense.config import Settings, get_settings
from airsense.db import create_db_engine, create_session_factory

DEFAULT_ARTIFACTS_DIR = Path(__file__).resolve().parents[3] / "artifacts"


@lru_cache(maxsize=4)
def _cached_engine(database_url: str) -> Engine:
    return create_db_engine(database_url)


@lru_cache(maxsize=4)
def _cached_session_factory(database_url: str) -> sessionmaker[Session]:
    return create_session_factory(_cached_engine(database_url))


def get_db() -> Generator[Session, None, None]:
    """Yield a SQLAlchemy Session per request."""
    settings = get_settings()
    factory = _cached_session_factory(settings.database_url)
    with factory() as session:
        yield session


def get_app_settings() -> Settings:
    """Provide runtime Settings."""
    return get_settings()


class InMemoryRateLimiter:
    """Sliding-window per-IP rate limiter."""

    def __init__(self, max_requests: int = 120, window_seconds: float = 60.0) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str) -> None:
        now = time.monotonic()
        bucket = self._hits[key]
        cutoff = now - self.window_seconds
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= self.max_requests:
            raise HTTPException(status_code=429, detail="Rate limit exceeded. Slow down.")
        bucket.append(now)

    def reset(self) -> None:
        self._hits.clear()


_rate_limiter = InMemoryRateLimiter()


def get_rate_limiter() -> InMemoryRateLimiter:
    """Return process-wide rate limiter."""
    return _rate_limiter


def enforce_rate_limit(request: Request) -> None:
    """FastAPI dependency enforcing per-IP sliding-window limits."""
    client_ip = request.client.host if request.client else "unknown"
    _rate_limiter.check(client_ip)
