"""Idempotent upsert helpers for SQLite and PostgreSQL."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import pandas as pd
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from airsense.models_db import Reading, Station, Weather

DEFAULT_BATCH_SIZE = 500


@dataclass(frozen=True)
class StationRow:
    """Typed station upsert payload."""

    id: str
    name: str
    lat: float
    lon: float
    source: str


def _dialect_insert(session: Session, model: type[Any]) -> Any:
    dialect_name = session.bind.dialect.name if session.bind is not None else "sqlite"
    if dialect_name == "postgresql":
        return pg_insert(model)
    return sqlite_insert(model)


def _clean_float(val: Any) -> float | None:
    if val is None or pd.isna(val):
        return None
    return float(val)


def _to_utc_datetime(val: Any) -> datetime:
    if isinstance(val, pd.Timestamp):
        dt = val.to_pydatetime()
    elif isinstance(val, datetime):
        dt = val
    else:
        dt = datetime.fromisoformat(str(val))
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def upsert_stations(session: Session, stations: Sequence[StationRow]) -> int:
    """Idempotently upsert stations by primary key `id`."""
    if not stations:
        return 0

    rows = [
        {
            "id": st.id,
            "name": st.name,
            "lat": float(st.lat),
            "lon": float(st.lon),
            "source": st.source,
        }
        for st in stations
    ]
    stmt = _dialect_insert(session, Station).values(rows)
    stmt = stmt.on_conflict_do_update(
        index_elements=["id"],
        set_={
            "name": stmt.excluded.name,
            "lat": stmt.excluded.lat,
            "lon": stmt.excluded.lon,
            "source": stmt.excluded.source,
        },
    )
    session.execute(stmt)
    session.commit()
    return len(rows)


def upsert_readings(
    session: Session,
    df: pd.DataFrame,
    batch_size: int = DEFAULT_BATCH_SIZE,
) -> int:
    """Idempotently upsert hourly readings keyed by (station_id, ts_utc)."""
    if df.empty:
        return 0

    deduped = df.drop_duplicates(subset=["station_id", "ts_utc"], keep="last")
    records: list[dict[str, Any]] = []
    for row in deduped.to_dict(orient="records"):
        records.append(
            {
                "station_id": str(row["station_id"]),
                "ts_utc": _to_utc_datetime(row["ts_utc"]),
                "pm25": _clean_float(row.get("pm25")),
                "pm10": _clean_float(row.get("pm10")),
                "no2": _clean_float(row.get("no2")),
                "o3": _clean_float(row.get("o3")),
            }
        )

    for start in range(0, len(records), batch_size):
        chunk = records[start : start + batch_size]
        stmt = _dialect_insert(session, Reading).values(chunk)
        stmt = stmt.on_conflict_do_update(
            index_elements=["station_id", "ts_utc"],
            set_={
                "pm25": stmt.excluded.pm25,
                "pm10": stmt.excluded.pm10,
                "no2": stmt.excluded.no2,
                "o3": stmt.excluded.o3,
            },
        )
        session.execute(stmt)

    session.commit()
    return len(records)


def upsert_weather(
    session: Session,
    df: pd.DataFrame,
    batch_size: int = DEFAULT_BATCH_SIZE,
) -> int:
    """Idempotently upsert hourly weather rows keyed by (lat, lon, ts_utc)."""
    if df.empty:
        return 0

    work = df.copy()
    work["lat"] = work["lat"].astype(float).round(4)
    work["lon"] = work["lon"].astype(float).round(4)
    deduped = work.drop_duplicates(subset=["lat", "lon", "ts_utc"], keep="last")

    records: list[dict[str, Any]] = []
    for row in deduped.to_dict(orient="records"):
        lat_val = _clean_float(row.get("lat"))
        lon_val = _clean_float(row.get("lon"))
        if lat_val is None or lon_val is None:
            continue
        records.append(
            {
                "lat": lat_val,
                "lon": lon_val,
                "ts_utc": _to_utc_datetime(row["ts_utc"]),
                "temp": _clean_float(row.get("temp")),
                "rh": _clean_float(row.get("rh")),
                "wind_spd": _clean_float(row.get("wind_spd")),
                "wind_dir": _clean_float(row.get("wind_dir")),
                "pressure": _clean_float(row.get("pressure")),
                "precip": _clean_float(row.get("precip")),
            }
        )

    for start in range(0, len(records), batch_size):
        chunk = records[start : start + batch_size]
        stmt = _dialect_insert(session, Weather).values(chunk)
        stmt = stmt.on_conflict_do_update(
            index_elements=["lat", "lon", "ts_utc"],
            set_={
                "temp": stmt.excluded.temp,
                "rh": stmt.excluded.rh,
                "wind_spd": stmt.excluded.wind_spd,
                "wind_dir": stmt.excluded.wind_dir,
                "pressure": stmt.excluded.pressure,
                "precip": stmt.excluded.precip,
            },
        )
        session.execute(stmt)

    session.commit()
    return len(records)
