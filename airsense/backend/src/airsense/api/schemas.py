"""Pydantic v2 request and response schemas for all AirSense endpoints."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

from airsense.services.advice import HealthProfile
from airsense.services.besttime import ActivityType


class HealthResponse(BaseModel):
    """Health check response."""

    status: str
    version: str
    as_of: datetime
    source: str = "airsense-api"


class TrendPointSchema(BaseModel):
    """Single 24h historical reading point."""

    ts_utc: str
    pm25: float | None = None
    pm10: float | None = None
    no2: float | None = None
    o3: float | None = None
    aqi: int | None = None


class AQIResponse(BaseModel):
    """Response schema for GET /aqi."""

    locality: str
    station_id: str
    station_name: str
    lat: float
    lon: float
    aqi: int
    category: str
    color: str
    pm25: float
    pm10: float | None = None
    no2: float | None = None
    o3: float | None = None
    as_of: datetime
    source: str
    stale: bool
    trend_24h: list[TrendPointSchema] = Field(default_factory=list)


class ForecastPointSchema(BaseModel):
    """Single hourly forecast point."""

    target_ts: datetime
    pm25_pred: float
    aqi: int
    category: str
    color: str


class ForecastResponse(BaseModel):
    """Response schema for GET /forecast."""

    locality: str
    station_id: str
    station_name: str
    lat: float
    lon: float
    hours: int
    as_of: datetime
    source: str
    stale: bool
    model_version: str
    points: list[ForecastPointSchema]


class HistoryHourlyPointSchema(BaseModel):
    """Single hourly historical observation point."""

    ts_utc: datetime
    pm25: float
    aqi: int
    category: str
    color: str


class HistoryDailyPointSchema(BaseModel):
    """Daily aggregated historical AQI summary in IST."""

    date_ist: str
    label: str
    mean_aqi: int
    min_aqi: int
    max_aqi: int
    mean_pm25: float
    category: str
    color: str
    sample_count: int


class HistorySummarySchema(BaseModel):
    """High-level summary metrics for the historical window."""

    mean_aqi: int | None = None
    min_aqi: int | None = None
    max_aqi: int | None = None
    cleanest_day_label: str | None = None
    cleanest_day_aqi: int | None = None
    peak_day_label: str | None = None
    peak_day_aqi: int | None = None


class HistoryResponse(BaseModel):
    """Response schema for GET /history."""

    locality: str
    station_id: str
    station_name: str
    days: int
    as_of: datetime
    source: str
    stale: bool
    hourly: list[HistoryHourlyPointSchema]
    daily: list[HistoryDailyPointSchema]
    summary: HistorySummarySchema


class BestTimeWindowSchema(BaseModel):
    """Single recommended outdoor window."""

    start_ts: str
    end_ts: str
    start_ist: str
    end_ist: str
    duration_minutes: int
    mean_aqi: int
    mean_pm25: float
    category: str
    color: str
    verdict: str


class BestTimeResponse(BaseModel):
    """Response schema for GET /best-time."""

    locality: str
    activity: ActivityType
    daylight_only: bool
    as_of: datetime
    source: str
    stale: bool
    windows: list[BestTimeWindowSchema]


class StationSummarySchema(BaseModel):
    """Station marker summary for GET /stations."""

    id: str
    name: str
    lat: float
    lon: float
    source: str
    latest_aqi: int | None = None
    latest_category: str | None = None
    latest_color: str | None = None
    latest_pm25: float | None = None
    as_of: datetime | None = None
    stale: bool = False


class StationsResponse(BaseModel):
    """Response schema for GET /stations."""

    stations: list[StationSummarySchema]
    as_of: datetime
    source: str


class AdviceRequest(BaseModel):
    """Request schema for POST /advice."""

    profile: HealthProfile = "general"
    aqi: int = Field(ge=0, le=500)


class AdviceResponse(BaseModel):
    """Response schema for POST /advice."""

    profile: HealthProfile
    aqi: int
    category: str
    color: str
    verdict: str
    summary: str
    actions: list[str]
    disclaimer: str
    sources: list[str]
    as_of: datetime
    source: str = "deterministic_cpcb_who_matrix"


class ChatRequest(BaseModel):
    """Request schema for POST /chat (SSE streaming)."""

    message: str = Field(min_length=1, max_length=2000)
    session_id: str = Field(default="default", min_length=1, max_length=128)


class SubscribeRequest(BaseModel):
    """Request schema for POST /subscribe."""

    chat_id: str = Field(min_length=1, max_length=64)
    locality: str = Field(min_length=1, max_length=128)
    threshold: int = Field(ge=25, le=500)


class SubscriptionToggleRequest(BaseModel):
    """Request schema for PATCH /subscribe/{id}."""

    active: bool


class SubscriptionItemSchema(BaseModel):
    """Subscription record schema."""

    id: int
    chat_id: str
    locality: str
    threshold: int
    last_alert_at: datetime | None = None
    active: bool
    created_at: datetime


class SubscriptionsListResponse(BaseModel):
    """Response schema for GET /subscribe."""

    subscriptions: list[SubscriptionItemSchema]
    as_of: datetime
    source: str = "airsense_db"


class DeleteResponse(BaseModel):
    """Response schema for DELETE /subscribe/{id}."""

    deleted: bool
    id: int
    as_of: datetime
    source: str = "airsense_db"


class InsightsResponse(BaseModel):
    """Response schema for GET /insights."""

    metrics: dict[str, Any]
    agent_eval: dict[str, Any] | None = None
    as_of: datetime
    source: str = "artifacts/metrics.json"
