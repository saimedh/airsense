"""FastAPI entrypoint with CORS, structured JSON logging, request IDs, and static plot mount."""

from __future__ import annotations

import json
import logging
import time
import uuid
from collections.abc import Awaitable, Callable

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from airsense.api.deps import DEFAULT_ARTIFACTS_DIR
from airsense.api.routes import aqi, chat, subscribe
from airsense.config import get_settings


class JsonLogFormatter(logging.Formatter):
    """Structured JSON formatter for API access and application logs."""

    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "ts": self.formatTime(record, datefmt="%Y-%m-%dT%H:%M:%SZ"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        request_id = getattr(record, "request_id", None)
        if request_id:
            payload["request_id"] = request_id
        return json.dumps(payload)


def _configure_logging() -> None:
    settings = get_settings()
    root = logging.getLogger()
    root.setLevel(getattr(logging, settings.log_level.upper(), logging.INFO))
    if not root.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(JsonLogFormatter())
        root.addHandler(handler)
    else:
        for h in root.handlers:
            h.setFormatter(JsonLogFormatter())


def create_app() -> FastAPI:
    """Build and configure the FastAPI application."""
    _configure_logging()
    settings = get_settings()

    app = FastAPI(
        title="AirSense API",
        version=settings.model_version,
        description=(
            "Hyderabad urban air quality forecasting, health advice, "
            "and tool-grounded assistant."
        ),
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    access_logger = logging.getLogger("airsense.access")

    @app.middleware("http")
    async def request_id_and_json_logging(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        req_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        t0 = time.monotonic()
        response = await call_next(request)
        elapsed_ms = round((time.monotonic() - t0) * 1000.0, 2)
        response.headers["X-Request-ID"] = req_id
        access_logger.info(
            json.dumps(
                {
                    "request_id": req_id,
                    "method": request.method,
                    "path": request.url.path,
                    "status": response.status_code,
                    "duration_ms": elapsed_ms,
                }
            )
        )
        return response

    app.include_router(aqi.router)
    app.include_router(chat.router)
    app.include_router(subscribe.router)

    plots_dir = DEFAULT_ARTIFACTS_DIR / "plots"
    if plots_dir.exists():
        app.mount("/plots", StaticFiles(directory=str(plots_dir)), name="plots")

    return app


app = create_app()
