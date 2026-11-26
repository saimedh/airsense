"""Leakage-prevention tests proving features at t use data <= t only."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import numpy as np
import pandas as pd

from airsense.features.build import (
    FEATURE_COLUMNS,
    build_station_features,
    chronological_split_and_scale,
)


def _sample_station_data(hours: int = 120) -> tuple[pd.DataFrame, pd.DataFrame]:
    start = datetime(2025, 10, 18, 0, 0, tzinfo=UTC)
    ts = [start + timedelta(hours=i) for i in range(hours)]
    readings = pd.DataFrame(
        {
            "station_id": "openmeteo:gachibowli",
            "ts_utc": ts,
            "pm25": [30.0 + (i % 24) * 1.5 for i in range(hours)],
            "pm10": [50.0 + (i % 24) * 2.0 for i in range(hours)],
            "no2": [18.0 + (i % 12) for i in range(hours)],
            "o3": [35.0 + (i % 10) for i in range(hours)],
        }
    )
    weather = pd.DataFrame(
        {
            "lat": 17.4401,
            "lon": 78.3489,
            "ts_utc": ts,
            "temp": [24.0 + (i % 24) * 0.3 for i in range(hours)],
            "rh": [65.0 + (i % 24) * 0.5 for i in range(hours)],
            "wind_spd": [6.0 + (i % 8) * 0.4 for i in range(hours)],
            "wind_dir": [(i * 15) % 360 for i in range(hours)],
            "pressure": [945.0] * hours,
            "precip": [0.0] * hours,
        }
    )
    return readings, weather


def test_no_future_leakage_at_timestamp_t() -> None:
    """Perturbing readings and weather strictly after time t must NOT alter features at <= t."""
    readings, weather = _sample_station_data(hours=120)
    cutoff_idx = 70
    cutoff_ts = readings.loc[cutoff_idx, "ts_utc"]

    feat_orig = build_station_features(readings, weather)

    readings_perturbed = readings.copy()
    weather_perturbed = weather.copy()
    readings_perturbed.loc[readings_perturbed["ts_utc"] > cutoff_ts, "pm25"] = 999.0
    readings_perturbed.loc[readings_perturbed["ts_utc"] > cutoff_ts, "no2"] = 500.0
    weather_perturbed.loc[weather_perturbed["ts_utc"] > cutoff_ts, "temp"] = 55.0
    weather_perturbed.loc[weather_perturbed["ts_utc"] > cutoff_ts, "wind_spd"] = 90.0

    feat_perturbed = build_station_features(readings_perturbed, weather_perturbed)

    mask = feat_orig["ts_utc"] <= cutoff_ts
    cols = list(FEATURE_COLUMNS)
    pd.testing.assert_frame_equal(
        feat_orig.loc[mask, cols].reset_index(drop=True),
        feat_perturbed.loc[mask, cols].reset_index(drop=True),
    )


def test_chronological_split_and_train_only_scaler() -> None:
    """Verify strict chronological order across splits and scaler fit on train only."""
    readings, weather = _sample_station_data(hours=200)
    feat = build_station_features(readings, weather)
    split = chronological_split_and_scale(feat, target_col="y_h1")

    assert split.train_df["ts_utc"].max() < split.val_df["ts_utc"].min()
    assert split.val_df["ts_utc"].max() < split.test_df["ts_utc"].min()
    # Train scaled mean must be ~0 while test mean is generally non-zero
    assert np.allclose(split.x_train_scaled.mean(axis=0), 0.0, atol=1e-7)
    assert len(split.train_df) > len(split.val_df)
    assert len(split.test_df) > 0
