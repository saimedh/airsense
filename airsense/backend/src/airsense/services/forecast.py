"""Forecast, live AQI retrieval, 10-minute /aqi TTL cache, and stale-data flagging."""

from __future__ import annotations

import time
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from airsense.features.aqi import pm25_to_cpcb_aqi
from airsense.ml.predict import DEFAULT_MODEL_PATH, load_model_bundle, predict_48h_curve
from airsense.models_db import Forecast, Reading, Station, Weather
from airsense.services.besttime import ForecastSlot
from airsense.services.locality import LocalityInfo, resolve_locality

AQI_CACHE_TTL_SECONDS = 600.0
STALE_THRESHOLD_HOURS = 3.0


@dataclass
class CurrentAQIData:
    """Resolved current AQI state for a Hyderabad locality."""

    locality: str
    station_id: str
    station_name: str
    lat: float
    lon: float
    aqi: int
    category: str
    color: str
    pm25: float
    pm10: float | None
    no2: float | None
    o3: float | None
    as_of: datetime
    source: str
    stale: bool
    trend_24h: list[dict[str, Any]]


@dataclass
class ForecastData:
    """48-hour forecast payload for a locality."""

    locality: str
    station_id: str
    station_name: str
    lat: float
    lon: float
    as_of: datetime
    source: str
    stale: bool
    model_version: str
    points: list[ForecastSlot]


class AQITtlCache:
    """Simple in-memory 10-minute TTL cache keyed by station_id / locality."""

    def __init__(self, ttl_seconds: float = AQI_CACHE_TTL_SECONDS) -> None:
        self._ttl = ttl_seconds
        self._store: dict[str, tuple[float, CurrentAQIData]] = {}

    def get(self, key: str) -> CurrentAQIData | None:
        entry = self._store.get(key)
        if entry is None:
            return None
        ts, val = entry
        if (time.monotonic() - ts) > self._ttl:
            del self._store[key]
            return None
        return val

    def set(self, key: str, value: CurrentAQIData) -> None:
        self._store[key] = (time.monotonic(), value)

    def clear(self) -> None:
        self._store.clear()


_aqi_cache = AQITtlCache()


def get_aqi_cache() -> AQITtlCache:
    """Return process-wide /aqi TTL cache."""
    return _aqi_cache


def _load_station_frames(
    session: Session,
    station: Station,
    lookback_hours: int = 120,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    readings = session.scalars(
        select(Reading)
        .where(Reading.station_id == station.id)
        .order_by(Reading.ts_utc.desc())
        .limit(lookback_hours)
    ).all()
    readings_df = pd.DataFrame(
        [
            {
                "station_id": r.station_id,
                "ts_utc": r.ts_utc.replace(tzinfo=UTC) if r.ts_utc.tzinfo is None else r.ts_utc,
                "pm25": r.pm25,
                "pm10": r.pm10,
                "no2": r.no2,
                "o3": r.o3,
            }
            for r in reversed(readings)
        ]
    )

    r_lat = round(float(station.lat), 4)
    r_lon = round(float(station.lon), 4)
    weather = session.scalars(
        select(Weather)
        .where(Weather.lat == r_lat, Weather.lon == r_lon)
        .order_by(Weather.ts_utc.desc())
        .limit(lookback_hours + 48)
    ).all()
    weather_df = pd.DataFrame(
        [
            {
                "lat": w.lat,
                "lon": w.lon,
                "ts_utc": w.ts_utc.replace(tzinfo=UTC) if w.ts_utc.tzinfo is None else w.ts_utc,
                "temp": w.temp,
                "rh": w.rh,
                "wind_spd": w.wind_spd,
                "wind_dir": w.wind_dir,
                "pressure": w.pressure,
                "precip": w.precip,
            }
            for w in reversed(weather)
        ]
    )
    return readings_df, weather_df


def _pick_station(session: Session, loc: LocalityInfo) -> Station:
    station = session.get(Station, loc.station_id)
    if station is not None:
        return station
    all_stations = session.scalars(select(Station)).all()
    if not all_stations:
        raise ValueError("No stations available in database. Run ingestion first.")
    return min(
        all_stations,
        key=lambda s: (s.lat - loc.lat) ** 2 + (s.lon - loc.lon) ** 2,
    )


def get_current_aqi(
    session: Session,
    location: str,
    now: datetime | None = None,
    use_cache: bool = True,
) -> CurrentAQIData:
    """Resolve locality and return current AQI + 24h trend with 10-min cache."""
    loc = resolve_locality(location)
    cache_key = loc.station_id
    if use_cache:
        cached = _aqi_cache.get(cache_key)
        if cached is not None:
            return CurrentAQIData(
                **{
                    **cached.__dict__,
                    "locality": loc.name,
                    "lat": loc.lat,
                    "lon": loc.lon,
                }
            )

    station = _pick_station(session, loc)
    readings = session.scalars(
        select(Reading)
        .where(Reading.station_id == station.id, Reading.pm25.is_not(None))
        .order_by(Reading.ts_utc.desc())
        .limit(24)
    ).all()
    if not readings:
        raise ValueError(f"No PM2.5 readings recorded for station {station.id}.")

    latest = readings[0]
    as_of = latest.ts_utc.replace(tzinfo=UTC) if latest.ts_utc.tzinfo is None else latest.ts_utc
    ref_now = (now or datetime.now(UTC)).astimezone(UTC)
    stale = (ref_now - as_of) > timedelta(hours=STALE_THRESHOLD_HOURS)
    pm25_val = max(0.0, float(latest.pm25 or 0.0))
    aqi_res = pm25_to_cpcb_aqi(pm25_val)

    trend_24h = [
        {
            "ts_utc": (
                r.ts_utc.replace(tzinfo=UTC) if r.ts_utc.tzinfo is None else r.ts_utc
            ).isoformat(),
            "pm25": round(float(r.pm25), 1) if r.pm25 is not None else None,
            "pm10": round(float(r.pm10), 1) if r.pm10 is not None else None,
            "no2": round(float(r.no2), 1) if r.no2 is not None else None,
            "o3": round(float(r.o3), 1) if r.o3 is not None else None,
            "aqi": pm25_to_cpcb_aqi(max(0.0, float(r.pm25))).aqi if r.pm25 is not None else None,
        }
        for r in reversed(readings)
    ]

    result = CurrentAQIData(
        locality=loc.name,
        station_id=station.id,
        station_name=station.name,
        lat=loc.lat,
        lon=loc.lon,
        aqi=aqi_res.aqi,
        category=aqi_res.category,
        color=aqi_res.color,
        pm25=round(pm25_val, 1),
        pm10=round(float(latest.pm10), 1) if latest.pm10 is not None else None,
        no2=round(float(latest.no2), 1) if latest.no2 is not None else None,
        o3=round(float(latest.o3), 1) if latest.o3 is not None else None,
        as_of=as_of,
        source=station.source,
        stale=stale,
        trend_24h=trend_24h,
    )
    if use_cache:
        _aqi_cache.set(cache_key, result)
    return result


def get_forecast_48h(
    session: Session,
    location: str,
    hours: int = 48,
    model_path: Path = DEFAULT_MODEL_PATH,
    now: datetime | None = None,
) -> ForecastData:
    """Return 1..hours PM2.5 and CPCB AQI forecast using trained model.joblib or fallback."""
    loc = resolve_locality(location)
    station = _pick_station(session, loc)
    readings_df, weather_df = _load_station_frames(session, station)

    ref_now = (now or datetime.now(UTC)).astimezone(UTC)

    if model_path.exists() and not readings_df.empty:
        bundle = load_model_bundle(model_path)
        issued_at, curve = predict_48h_curve(readings_df, weather_df, bundle, hours=hours)
        model_ver = str(bundle.get("model_version", "v0.1.0"))
        source = f"{station.source}+ml"
    else:
        # Check persisted forecasts table first, else persistence baseline
        persisted = session.scalars(
            select(Forecast)
            .where(Forecast.station_id == station.id)
            .order_by(Forecast.issued_at.desc(), Forecast.horizon_h.asc())
            .limit(hours)
        ).all()
        if persisted:
            issued_at = persisted[0].issued_at.replace(tzinfo=UTC)
            model_ver = persisted[0].model_ver
            curve = [
                (
                    f.horizon_h,
                    f.target_ts.replace(tzinfo=UTC) if f.target_ts.tzinfo is None else f.target_ts,
                    round(float(f.pm25_pred), 2),
                )
                for f in persisted[:hours]
            ]
            source = f"{station.source}+stored_forecast"
        else:
            if readings_df.empty:
                raise ValueError(f"No readings available to forecast for {station.id}.")
            latest_row = readings_df.dropna(subset=["pm25"]).iloc[-1]
            issued_at = pd.to_datetime(latest_row["ts_utc"], utc=True).to_pydatetime()
            base_pm = float(latest_row["pm25"])
            curve = [
                (h, issued_at + timedelta(hours=h), round(base_pm, 2)) for h in range(1, hours + 1)
            ]
            model_ver = "persistence_fallback"
            source = f"{station.source}+persistence_fallback"

    stale = (ref_now - issued_at) > timedelta(hours=STALE_THRESHOLD_HOURS)
    slots: list[ForecastSlot] = []
    for _, target_ts, pm_pred in curve[:hours]:
        res = pm25_to_cpcb_aqi(max(0.0, pm_pred))
        slots.append(
            ForecastSlot(
                target_ts=target_ts,
                pm25_pred=round(pm_pred, 1),
                aqi=res.aqi,
                category=res.category,
                color=res.color,
            )
        )

    return ForecastData(
        locality=loc.name,
        station_id=station.id,
        station_name=station.name,
        lat=loc.lat,
        lon=loc.lon,
        as_of=issued_at,
        source=source,
        stale=stale,
        model_version=model_ver,
        points=slots,
    )
