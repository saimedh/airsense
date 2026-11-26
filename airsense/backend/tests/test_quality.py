"""Tests for data quality rules in airsense.ingest.quality."""

from __future__ import annotations

import logging
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

import pandas as pd
import pytest

from airsense.ingest.quality import clean_station_readings


def _hourly_df(pm25_values: Sequence[float | None], station_id: str = "openaq:1") -> pd.DataFrame:
    start = datetime(2026, 11, 1, 0, 0, tzinfo=UTC)
    return pd.DataFrame(
        {
            "station_id": station_id,
            "ts_utc": [start + timedelta(hours=i) for i in range(len(pm25_values))],
            "pm25": list(pm25_values),
            "pm10": [50.0] * len(pm25_values),
            "no2": [20.0] * len(pm25_values),
            "o3": [30.0] * len(pm25_values),
        }
    )


def test_quality_drops_negatives_and_over_1000(caplog: pytest.LogCaptureFixture) -> None:
    """Negatives and PM2.5 > 1000 must be dropped and counted; <= 3h gap ffilled."""
    caplog.set_level(logging.INFO)
    # 0: valid 25.0, 1: -5.0 (neg -> ffilled to 25.0), 2: 1200.0 (>1000 -> ffilled to 25.0), 3: 40.0
    df = _hourly_df([25.0, -5.0, 1200.0, 40.0])
    df.loc[1, "no2"] = -2.0

    cleaned, report = clean_station_readings(df)
    assert report.negatives_dropped["pm25"] == 1
    assert report.negatives_dropped["no2"] == 1
    assert report.pm25_over_1000_dropped == 1
    assert report.ffill_points_filled["pm25"] == 2
    assert cleaned["pm25"].tolist() == [25.0, 25.0, 25.0, 40.0]
    assert "Quality clean" in caplog.text


def test_quality_drops_stuck_sensor_12h_plus_and_keeps_11h() -> None:
    """Runs >= 12h identical values are dropped; 11h runs are preserved."""
    # First 11 identical values (indices 0..10), then transition, then 12 identical values (12..23)
    values: Sequence[float | None] = [33.3] * 11 + [41.0] + [55.5] * 12 + [48.0]
    df = _hourly_df(values)
    # Avoid triggering stuck rule on pm10/no2/o3 by varying them slightly
    df["pm10"] = [float(40 + i) for i in range(len(values))]
    df["no2"] = [float(15 + i) for i in range(len(values))]
    df["o3"] = [float(25 + i) for i in range(len(values))]

    cleaned, report = clean_station_readings(df)
    assert report.stuck_sensor_points_dropped["pm25"] == 12
    # Indices 0..10 remain 33.3
    assert cleaned.loc[0:10, "pm25"].tolist() == [33.3] * 11
    # Indices 12..14 get ffilled up to 3h from index 11 (41.0); indices 15..23 remain NaN!
    assert cleaned.loc[12:14, "pm25"].tolist() == [41.0, 41.0, 41.0]
    assert cleaned.loc[15:23, "pm25"].isna().all()
    assert cleaned.loc[24, "pm25"] == 48.0


def test_quality_ffill_max_3h_leaves_longer_gap_nan() -> None:
    """Forward fill fills up to 3 missing hours, leaving hour 4+ as NaN."""
    values: Sequence[float | None] = [20.0, None, None, None, None, None, 35.0]
    df = _hourly_df(values)
    df["pm10"] = [float(40 + i) for i in range(len(values))]
    df["no2"] = [float(15 + i) for i in range(len(values))]
    df["o3"] = [float(25 + i) for i in range(len(values))]

    cleaned, report = clean_station_readings(df)
    assert report.ffill_points_filled["pm25"] == 3
    assert report.remaining_nan_points["pm25"] == 2
    assert cleaned.loc[1:3, "pm25"].tolist() == [20.0, 20.0, 20.0]
    assert bool(cleaned["pm25"].isna().iloc[4])
    assert bool(cleaned["pm25"].isna().iloc[5])
    assert cleaned.loc[6, "pm25"] == 35.0
