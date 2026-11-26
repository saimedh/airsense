"""Data quality checks and cleaning for hourly air quality readings."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)

POLLUTANT_COLUMNS: tuple[str, ...] = ("pm25", "pm10", "no2", "o3")
STUCK_MIN_HOURS = 12
FFILL_MAX_HOURS = 3
PM25_MAX_VALID = 1000.0


@dataclass
class QualityReport:
    """Audit counts for each cleaning rule applied to station readings."""

    rows_in: int
    rows_out: int
    negatives_dropped: dict[str, int] = field(default_factory=dict)
    pm25_over_1000_dropped: int = 0
    stuck_sensor_points_dropped: dict[str, int] = field(default_factory=dict)
    ffill_points_filled: dict[str, int] = field(default_factory=dict)
    remaining_nan_points: dict[str, int] = field(default_factory=dict)


def _mask_stuck_runs(series: pd.Series, min_run: int = STUCK_MIN_HOURS) -> tuple[pd.Series, int]:
    """Null out runs of >= min_run identical consecutive non-null hourly values."""
    cleaned = series.astype("float64").copy()
    values = cleaned.to_numpy()
    n = len(values)
    dropped = 0
    i = 0

    while i < n:
        val = values[i]
        if np.isnan(val):
            i += 1
            continue
        j = i + 1
        while j < n and not np.isnan(values[j]) and abs(values[j] - val) <= 1e-9:
            j += 1
        run_len = j - i
        if run_len >= min_run:
            cleaned.iloc[i:j] = np.nan
            dropped += run_len
        i = j

    return cleaned, dropped


def clean_station_readings(
    df: pd.DataFrame,
    station_id: str | None = None,
    stuck_min_hours: int = STUCK_MIN_HOURS,
    ffill_limit: int = FFILL_MAX_HOURS,
) -> tuple[pd.DataFrame, QualityReport]:
    """Clean hourly pollutant readings for a single station (or grouped per station).

    Rules:
    1. Drop negative values (< 0) to NaN across pollutants.
    2. Drop PM2.5 > 1000 ug/m3 to NaN.
    3. Reindex to regular 1h UTC timeline and drop stuck sensor runs (>= 12h constant).
    4. Forward-fill gaps up to 3 hours; longer gaps remain NaN.
    """
    if df.empty:
        empty_report = QualityReport(
            rows_in=0,
            rows_out=0,
            negatives_dropped={col: 0 for col in POLLUTANT_COLUMNS},
            pm25_over_1000_dropped=0,
            stuck_sensor_points_dropped={col: 0 for col in POLLUTANT_COLUMNS},
            ffill_points_filled={col: 0 for col in POLLUTANT_COLUMNS},
            remaining_nan_points={col: 0 for col in POLLUTANT_COLUMNS},
        )
        return df.copy(), empty_report

    work = df.copy()
    rows_in = len(work)

    if station_id is None and "station_id" in work.columns:
        station_ids = work["station_id"].dropna().unique().tolist()
        if len(station_ids) > 1:
            parts: list[pd.DataFrame] = []
            agg_report = QualityReport(
                rows_in=rows_in,
                rows_out=0,
                negatives_dropped={col: 0 for col in POLLUTANT_COLUMNS},
                pm25_over_1000_dropped=0,
                stuck_sensor_points_dropped={col: 0 for col in POLLUTANT_COLUMNS},
                ffill_points_filled={col: 0 for col in POLLUTANT_COLUMNS},
                remaining_nan_points={col: 0 for col in POLLUTANT_COLUMNS},
            )
            for sid in station_ids:
                sub = work[work["station_id"] == sid]
                cleaned_sub, sub_rep = clean_station_readings(
                    sub,
                    station_id=str(sid),
                    stuck_min_hours=stuck_min_hours,
                    ffill_limit=ffill_limit,
                )
                parts.append(cleaned_sub)
                agg_report.pm25_over_1000_dropped += sub_rep.pm25_over_1000_dropped
                for col in POLLUTANT_COLUMNS:
                    agg_report.negatives_dropped[col] += sub_rep.negatives_dropped[col]
                    agg_report.stuck_sensor_points_dropped[col] += (
                        sub_rep.stuck_sensor_points_dropped[col]
                    )
                    agg_report.ffill_points_filled[col] += sub_rep.ffill_points_filled[col]
                    agg_report.remaining_nan_points[col] += sub_rep.remaining_nan_points[col]
            combined = pd.concat(parts, ignore_index=True)
            agg_report.rows_out = len(combined)
            return combined, agg_report
        resolved_sid = str(station_ids[0]) if station_ids else "unknown"
    else:
        resolved_sid = station_id or str(work["station_id"].iloc[0])

    work["ts_utc"] = pd.to_datetime(work["ts_utc"], utc=True).dt.floor("h")
    work = work.drop_duplicates(subset=["ts_utc"], keep="last").sort_values("ts_utc")

    for col in POLLUTANT_COLUMNS:
        if col not in work.columns:
            work[col] = np.nan
        work[col] = pd.to_numeric(work[col], errors="coerce")

    # Reindex to continuous hourly UTC grid so stuck runs and ffill gaps are measured in real hours.
    full_index = pd.date_range(work["ts_utc"].min(), work["ts_utc"].max(), freq="1h", tz="UTC")
    work = work.set_index("ts_utc").reindex(full_index)
    work.index.name = "ts_utc"
    work["station_id"] = resolved_sid

    negatives_dropped: dict[str, int] = {}
    for col in POLLUTANT_COLUMNS:
        neg_mask = work[col] < 0
        neg_count = int(neg_mask.sum())
        negatives_dropped[col] = neg_count
        if neg_count > 0:
            work.loc[neg_mask, col] = np.nan

    over_1000_mask = work["pm25"] > PM25_MAX_VALID
    pm25_over_1000_dropped = int(over_1000_mask.sum())
    if pm25_over_1000_dropped > 0:
        work.loc[over_1000_mask, "pm25"] = np.nan

    stuck_dropped: dict[str, int] = {}
    for col in POLLUTANT_COLUMNS:
        cleaned_col, dropped_count = _mask_stuck_runs(work[col], min_run=stuck_min_hours)
        work[col] = cleaned_col
        stuck_dropped[col] = dropped_count

    ffill_filled: dict[str, int] = {}
    remaining_nans: dict[str, int] = {}
    for col in POLLUTANT_COLUMNS:
        na_before = int(work[col].isna().sum())
        work[col] = work[col].ffill(limit=ffill_limit)
        na_after = int(work[col].isna().sum())
        ffill_filled[col] = na_before - na_after
        remaining_nans[col] = na_after

    cleaned_df = work.reset_index()[["station_id", "ts_utc", *POLLUTANT_COLUMNS]]
    report = QualityReport(
        rows_in=rows_in,
        rows_out=len(cleaned_df),
        negatives_dropped=negatives_dropped,
        pm25_over_1000_dropped=pm25_over_1000_dropped,
        stuck_sensor_points_dropped=stuck_dropped,
        ffill_points_filled=ffill_filled,
        remaining_nan_points=remaining_nans,
    )

    logger.info(
        "Quality clean station=%s rows_in=%d rows_out=%d negatives=%s "
        "pm25_gt_1000=%d stuck_dropped=%s ffill_filled=%s remaining_nan=%s",
        resolved_sid,
        report.rows_in,
        report.rows_out,
        report.negatives_dropped,
        report.pm25_over_1000_dropped,
        report.stuck_sensor_points_dropped,
        report.ffill_points_filled,
        report.remaining_nan_points,
    )
    return cleaned_df, report
