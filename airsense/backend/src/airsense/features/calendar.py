"""Calendar, diurnal cyclical encoding, and Hyderabad Diwali window features."""

from __future__ import annotations

import math
from datetime import date
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

IST = ZoneInfo("Asia/Kolkata")

# Official Diwali dates in India (2023-2027) for firework spike-window indicator (+/- 3 days).
DIWALI_DATES: tuple[date, ...] = (
    date(2023, 11, 12),
    date(2024, 10, 31),
    date(2025, 10, 20),
    date(2026, 11, 8),
    date(2027, 10, 29),
)


def is_diwali_window(local_date: date, window_days: int = 3) -> int:
    """Return 1 if local_date falls within +/- window_days of Diwali, else 0."""
    for d in DIWALI_DATES:
        if abs((local_date - d).days) <= window_days:
            return 1
    return 0


def add_calendar_features(ts_utc: pd.Series) -> pd.DataFrame:
    """Compute causal calendar features at timestamp t in IST local time."""
    dt_utc = pd.to_datetime(ts_utc, utc=True)
    dt_ist = dt_utc.dt.tz_convert(IST)

    hour = dt_ist.dt.hour.astype(float)
    dow = dt_ist.dt.day_of_week.astype(int)
    month = dt_ist.dt.month.astype(int)
    is_weekend = (dow >= 5).astype(int)
    local_dates = dt_ist.dt.date
    diwali_flag = local_dates.map(is_diwali_window).astype(int)

    return pd.DataFrame(
        {
            "hour_sin": np.sin(2.0 * math.pi * hour / 24.0),
            "hour_cos": np.cos(2.0 * math.pi * hour / 24.0),
            "dow": dow,
            "month": month,
            "is_weekend": is_weekend,
            "is_diwali_window": diwali_flag,
        },
        index=ts_utc.index,
    )
