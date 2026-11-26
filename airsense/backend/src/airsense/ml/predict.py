"""Inference utilities for generating 48h hourly PM2.5 forecasts."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from airsense.features.build import FEATURE_COLUMNS, build_station_features
from airsense.models_db import Forecast

DEFAULT_MODEL_PATH = Path(__file__).resolve().parents[3] / "artifacts" / "model.joblib"


def load_model_bundle(model_path: Path = DEFAULT_MODEL_PATH) -> dict[str, Any]:
    """Load persisted model.joblib bundle."""
    bundle: dict[str, Any] = joblib.load(model_path)
    return bundle


def predict_48h_curve(
    readings_df: pd.DataFrame,
    weather_df: pd.DataFrame,
    bundle: dict[str, Any],
    hours: int = 48,
) -> tuple[datetime, list[tuple[int, datetime, float]]]:
    """Predict hourly PM2.5 for horizons 1..hours using trained direct models.

    Anchor predictions come directly from trained horizon models (1, 6, 12, 24, 48h),
    and intermediate hours are linearly interpolated so 48h charts & best-time windows
    have smooth hourly resolution.
    """
    feat = build_station_features(readings_df, weather_df, include_targets=False)
    valid = feat.dropna(subset=list(FEATURE_COLUMNS)).sort_values("ts_utc")
    if valid.empty:
        # Fallback to latest pm25 reading if < 48h history is available
        r_sorted = readings_df.dropna(subset=["pm25"]).sort_values("ts_utc")
        if r_sorted.empty:
            raise ValueError("No valid PM2.5 readings available for prediction.")
        latest_ts = pd.to_datetime(r_sorted["ts_utc"].iloc[-1], utc=True).to_pydatetime()
        latest_pm = float(r_sorted["pm25"].iloc[-1])
        curve = [
            (h, latest_ts + timedelta(hours=h), round(latest_pm, 2)) for h in range(1, hours + 1)
        ]
        return latest_ts, curve

    latest_row = valid.iloc[-1:]
    issued_at = pd.to_datetime(latest_row["ts_utc"].iloc[0], utc=True).to_pydatetime()
    x_raw = latest_row[list(FEATURE_COLUMNS)].to_numpy(dtype=float)

    trained_horizons: list[int] = sorted(int(h) for h in bundle["horizons"])
    models_map: dict[int, dict[str, Any]] = bundle["models"]
    anchor_preds: dict[int, float] = {}

    for h in trained_horizons:
        m_info = models_map[h]
        winner = str(m_info.get("winner", "xgboost"))
        if winner == "ridge":
            x_scaled = m_info["scaler"].transform(x_raw)
            pred = float(m_info["ridge_model"].predict(x_scaled)[0])
        elif winner == "persistence":
            pred = float(latest_row["pm25_t"].iloc[0])
        else:
            pred = float(m_info["xgb_model"].predict(x_raw)[0])
        anchor_preds[h] = max(0.0, pred)

    xs = np.array(trained_horizons, dtype=float)
    ys = np.array([anchor_preds[h] for h in trained_horizons], dtype=float)
    target_hs = np.arange(1, hours + 1, dtype=float)
    interp_vals = np.interp(target_hs, xs, ys)

    curve = [
        (int(h), issued_at + timedelta(hours=int(h)), round(float(val), 2))
        for h, val in zip(target_hs, interp_vals, strict=True)
    ]
    return issued_at, curve


def persist_forecasts(
    session: Session,
    station_id: str,
    issued_at: datetime,
    curve: list[tuple[int, datetime, float]],
    model_ver: str,
) -> int:
    """Idempotently persist generated forecast curve to the `forecasts` table."""
    if not curve:
        return 0
    rows = [
        {
            "station_id": station_id,
            "issued_at": issued_at.astimezone(UTC),
            "target_ts": target_ts.astimezone(UTC),
            "horizon_h": horizon_h,
            "pm25_pred": float(pm25_pred),
            "model_ver": model_ver,
        }
        for horizon_h, target_ts, pm25_pred in curve
    ]
    dialect_name = session.bind.dialect.name if session.bind is not None else "sqlite"
    ins = pg_insert(Forecast) if dialect_name == "postgresql" else sqlite_insert(Forecast)
    stmt = ins.values(rows).on_conflict_do_update(
        index_elements=["station_id", "issued_at", "target_ts", "horizon_h"],
        set_={"pm25_pred": ins.excluded.pm25_pred, "model_ver": ins.excluded.model_ver},
    )
    session.execute(stmt)
    session.commit()
    return len(rows)
