"""Core air quality, forecast, best-time, stations, advice, and insights routes."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from zoneinfo import ZoneInfo

from airsense.api.deps import DEFAULT_ARTIFACTS_DIR, enforce_rate_limit, get_db
from airsense.api.schemas import (
    AdviceRequest,
    AdviceResponse,
    AQIResponse,
    BestTimeResponse,
    BestTimeWindowSchema,
    ForecastPointSchema,
    ForecastResponse,
    HealthResponse,
    HistoryDailyPointSchema,
    HistoryHourlyPointSchema,
    HistoryResponse,
    HistorySummarySchema,
    InsightsResponse,
    StationsResponse,
    StationSummarySchema,
    TrendPointSchema,
)
from airsense.config import get_settings
from airsense.features.aqi import pm25_to_cpcb_aqi
from airsense.models_db import Reading, Station
from airsense.services.advice import get_health_advice
from airsense.services.besttime import ActivityType, find_best_time_windows
from airsense.services.forecast import STALE_THRESHOLD_HOURS, get_current_aqi, get_forecast_48h
from airsense.services.locality import LocalityNotFoundError, resolve_locality

router = APIRouter(dependencies=[Depends(enforce_rate_limit)])


@router.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    """Service liveness and version endpoint."""
    settings = get_settings()
    return HealthResponse(
        status="ok",
        version=settings.model_version,
        as_of=datetime.now(UTC),
    )


@router.get("/aqi", response_model=AQIResponse)
def get_aqi_endpoint(
    location: Annotated[str, Query(min_length=1, description="Hyderabad locality name")],
    db: Annotated[Session, Depends(get_db)],
) -> AQIResponse:
    """Return current CPCB AQI, pollutants, and 24h trend for a locality (cached 10 min)."""
    try:
        data = get_current_aqi(db, location=location, use_cache=True)
    except LocalityNotFoundError as exc:
        raise HTTPException(
            status_code=422,
            detail={"message": str(exc), "suggestions": exc.suggestions},
        ) from exc
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    return AQIResponse(
        locality=data.locality,
        station_id=data.station_id,
        station_name=data.station_name,
        lat=data.lat,
        lon=data.lon,
        aqi=data.aqi,
        category=data.category,
        color=data.color,
        pm25=data.pm25,
        pm10=data.pm10,
        no2=data.no2,
        o3=data.o3,
        as_of=data.as_of,
        source=data.source,
        stale=data.stale,
        trend_24h=[TrendPointSchema(**p) for p in data.trend_24h],
    )


@router.get("/forecast", response_model=ForecastResponse)
def get_forecast_endpoint(
    location: Annotated[str, Query(min_length=1)],
    db: Annotated[Session, Depends(get_db)],
    hours: Annotated[int, Query(ge=1, le=48)] = 48,
) -> ForecastResponse:
    """Return direct multi-horizon PM2.5 and AQI forecast up to 48 hours."""
    try:
        data = get_forecast_48h(db, location=location, hours=hours)
    except LocalityNotFoundError as exc:
        raise HTTPException(
            status_code=422,
            detail={"message": str(exc), "suggestions": exc.suggestions},
        ) from exc
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    return ForecastResponse(
        locality=data.locality,
        station_id=data.station_id,
        station_name=data.station_name,
        lat=data.lat,
        lon=data.lon,
        hours=len(data.points),
        as_of=data.as_of,
        source=data.source,
        stale=data.stale,
        model_version=data.model_version,
        points=[
            ForecastPointSchema(
                target_ts=p.target_ts,
                pm25_pred=p.pm25_pred,
                aqi=p.aqi,
                category=p.category,
                color=p.color,
            )
            for p in data.points
        ],
    )


@router.get("/history", response_model=HistoryResponse)
def get_history_endpoint(
    location: Annotated[str, Query(min_length=1)],
    db: Annotated[Session, Depends(get_db)],
    days: Annotated[int, Query(ge=1, le=14)] = 7,
) -> HistoryResponse:
    """Return observed hourly and daily IST AQI trends over the past N days."""
    try:
        loc = resolve_locality(location)
    except LocalityNotFoundError as exc:
        raise HTTPException(
            status_code=422,
            detail={"message": str(exc), "suggestions": exc.suggestions},
        ) from exc

    now = datetime.now(UTC)
    cutoff = now - timedelta(days=days)
    station = db.get(Station, loc.station_id)
    station_name = station.name if station is not None else f"{loc.name} Monitoring Grid"

    rows = db.scalars(
        select(Reading)
        .where(
            Reading.station_id == loc.station_id,
            Reading.pm25.is_not(None),
            Reading.ts_utc >= cutoff,
            Reading.ts_utc <= now,
        )
        .order_by(Reading.ts_utc.asc())
    ).all()

    ist = ZoneInfo("Asia/Kolkata")
    hourly: list[HistoryHourlyPointSchema] = []
    buckets: dict[str, dict[str, Any]] = {}

    for row in rows:
        if row.pm25 is None:
            continue
        ts_utc = row.ts_utc.replace(tzinfo=UTC) if row.ts_utc.tzinfo is None else row.ts_utc
        pm25 = round(max(0.0, float(row.pm25)), 1)
        cpcb = pm25_to_cpcb_aqi(pm25)
        hourly.append(
            HistoryHourlyPointSchema(
                ts_utc=ts_utc,
                pm25=pm25,
                aqi=cpcb.aqi,
                category=cpcb.category,
                color=cpcb.color,
            )
        )
        ts_ist = ts_utc.astimezone(ist)
        day_key = ts_ist.strftime("%Y-%m-%d")
        bucket = buckets.setdefault(
            day_key,
            {"label": ts_ist.strftime("%a, %d %b"), "aqis": [], "pm25s": []},
        )
        bucket["aqis"].append(cpcb.aqi)
        bucket["pm25s"].append(pm25)

    daily: list[HistoryDailyPointSchema] = []
    for day_key in sorted(buckets.keys())[-days:]:
        bucket = buckets[day_key]
        mean_pm = sum(bucket["pm25s"]) / max(len(bucket["pm25s"]), 1)
        mean_aqi = round(sum(bucket["aqis"]) / max(len(bucket["aqis"]), 1))
        cpcb = pm25_to_cpcb_aqi(mean_pm)
        daily.append(
            HistoryDailyPointSchema(
                date_ist=day_key,
                label=bucket["label"],
                mean_aqi=mean_aqi,
                min_aqi=min(bucket["aqis"]),
                max_aqi=max(bucket["aqis"]),
                mean_pm25=round(mean_pm, 1),
                category=cpcb.category,
                color=cpcb.color,
                sample_count=len(bucket["aqis"]),
            )
        )

    latest_ts = hourly[-1].ts_utc if hourly else now
    stale = (not hourly) or ((now - latest_ts) > timedelta(hours=STALE_THRESHOLD_HOURS))
    all_aqis = [pt.aqi for pt in hourly]
    cleanest = min(daily, key=lambda d: d.mean_aqi) if daily else None
    peak = max(daily, key=lambda d: d.max_aqi) if daily else None

    return HistoryResponse(
        locality=loc.name,
        station_id=loc.station_id,
        station_name=station_name,
        days=days,
        as_of=latest_ts,
        source="airsense_db",
        stale=stale,
        hourly=hourly,
        daily=daily,
        summary=HistorySummarySchema(
            mean_aqi=round(sum(all_aqis) / len(all_aqis)) if all_aqis else None,
            min_aqi=min(all_aqis) if all_aqis else None,
            max_aqi=max(all_aqis) if all_aqis else None,
            cleanest_day_label=cleanest.label if cleanest else None,
            cleanest_day_aqi=cleanest.mean_aqi if cleanest else None,
            peak_day_label=peak.label if peak else None,
            peak_day_aqi=peak.max_aqi if peak else None,
        ),
    )


@router.get("/best-time", response_model=BestTimeResponse)
def get_best_time_endpoint(
    location: Annotated[str, Query(min_length=1)],
    db: Annotated[Session, Depends(get_db)],
    activity: Annotated[ActivityType, Query()] = "run",
    daylight: Annotated[bool, Query()] = False,
) -> BestTimeResponse:
    """Return top 3 cleanest outdoor time windows (>= 45 min) over the next 24h."""
    try:
        fc = get_forecast_48h(db, location=location, hours=24)
    except LocalityNotFoundError as exc:
        raise HTTPException(
            status_code=422,
            detail={"message": str(exc), "suggestions": exc.suggestions},
        ) from exc
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    windows = find_best_time_windows(
        slots=fc.points,
        activity=activity,
        daylight_only=daylight,
        top_k=3,
    )
    return BestTimeResponse(
        locality=fc.locality,
        activity=activity,
        daylight_only=daylight,
        as_of=fc.as_of,
        source=fc.source,
        stale=fc.stale,
        windows=[
            BestTimeWindowSchema(
                start_ts=w.start_ts,
                end_ts=w.end_ts,
                start_ist=w.start_ist,
                end_ist=w.end_ist,
                duration_minutes=w.duration_minutes,
                mean_aqi=w.mean_aqi,
                mean_pm25=w.mean_pm25,
                category=w.category,
                color=w.color,
                verdict=w.verdict,
            )
            for w in windows
        ],
    )


@router.get("/stations", response_model=StationsResponse)
def list_stations(db: Annotated[Session, Depends(get_db)]) -> StationsResponse:
    """Return all Hyderabad monitoring / proxy stations with latest AQI summary."""
    stations = db.scalars(select(Station).order_by(Station.name.asc())).all()
    now = datetime.now(UTC)
    summaries: list[StationSummarySchema] = []

    for st in stations:
        latest = db.scalar(
            select(Reading)
            .where(Reading.station_id == st.id, Reading.pm25.is_not(None))
            .order_by(Reading.ts_utc.desc())
            .limit(1)
        )
        if latest is not None and latest.pm25 is not None:
            as_of = (
                latest.ts_utc.replace(tzinfo=UTC) if latest.ts_utc.tzinfo is None else latest.ts_utc
            )
            res = pm25_to_cpcb_aqi(max(0.0, float(latest.pm25)))
            stale = (now - as_of) > timedelta(hours=STALE_THRESHOLD_HOURS)
            summaries.append(
                StationSummarySchema(
                    id=st.id,
                    name=st.name,
                    lat=st.lat,
                    lon=st.lon,
                    source=st.source,
                    latest_aqi=res.aqi,
                    latest_category=res.category,
                    latest_color=res.color,
                    latest_pm25=round(float(latest.pm25), 1),
                    as_of=as_of,
                    stale=stale,
                )
            )
        else:
            summaries.append(
                StationSummarySchema(
                    id=st.id,
                    name=st.name,
                    lat=st.lat,
                    lon=st.lon,
                    source=st.source,
                    stale=True,
                )
            )

    return StationsResponse(stations=summaries, as_of=now, source="airsense_db")


@router.post("/advice", response_model=AdviceResponse)
def post_advice(payload: AdviceRequest) -> AdviceResponse:
    """Return deterministic CPCB/WHO advice for profile x AQI."""
    res = get_health_advice(profile=payload.profile, aqi=payload.aqi)
    return AdviceResponse(
        profile=res.profile,
        aqi=res.aqi,
        category=res.category,
        color=res.color,
        verdict=res.verdict,
        summary=res.summary,
        actions=res.actions,
        disclaimer=res.disclaimer,
        sources=res.sources,
        as_of=datetime.now(UTC),
    )


@router.get("/insights", response_model=InsightsResponse)
def get_insights() -> InsightsResponse:
    """Return model evaluation metrics.json and agent_eval.json passthrough."""
    metrics_path = DEFAULT_ARTIFACTS_DIR / "metrics.json"
    agent_eval_path = DEFAULT_ARTIFACTS_DIR / "agent_eval.json"

    if not metrics_path.exists():
        raise HTTPException(
            status_code=404,
            detail="Model metrics not generated yet. Run `python -m airsense.ml.train`.",
        )

    metrics_data: dict[str, Any] = json.loads(metrics_path.read_text(encoding="utf-8"))
    agent_eval_data: dict[str, Any] | None = (
        json.loads(agent_eval_path.read_text(encoding="utf-8"))
        if agent_eval_path.exists()
        else None
    )
    trained_at_raw = metrics_data.get("trained_at_utc")
    as_of = datetime.fromisoformat(str(trained_at_raw)) if trained_at_raw else datetime.now(UTC)
    return InsightsResponse(
        metrics=metrics_data,
        agent_eval=agent_eval_data,
        as_of=as_of,
    )
