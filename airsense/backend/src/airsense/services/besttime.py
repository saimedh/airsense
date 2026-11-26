"""Best outdoor time-window scanner over the next 24h forecast."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo

from airsense.features.aqi import pm25_to_cpcb_aqi

IST = ZoneInfo("Asia/Kolkata")
ActivityType = Literal["run", "walk", "kids", "cycle"]

ACTIVITY_LABELS: dict[ActivityType, str] = {
    "run": "Outdoor Run",
    "walk": "Walk",
    "kids": "Kids Outdoor Play",
    "cycle": "Cycling",
}


@dataclass(frozen=True)
class ForecastSlot:
    """Single hourly forecast point."""

    target_ts: datetime
    pm25_pred: float
    aqi: int
    category: str
    color: str


@dataclass(frozen=True)
class BestTimeWindow:
    """Recommended outdoor time window (minimum 45 minutes)."""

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


def find_best_time_windows(
    slots: list[ForecastSlot],
    activity: ActivityType = "run",
    daylight_only: bool = False,
    top_k: int = 3,
    min_duration_minutes: int = 60,
) -> list[BestTimeWindow]:
    """Scan next 24h forecast slots and return top-k lowest-AQI windows (>= 45 min)."""
    if min_duration_minutes < 45:
        raise ValueError("Minimum outdoor window duration must be >= 45 minutes.")

    next_24 = sorted(slots, key=lambda s: s.target_ts)[:24]
    if daylight_only:
        next_24 = [s for s in next_24 if 6 <= s.target_ts.astimezone(IST).hour <= 18]

    if not next_24:
        return []

    # Evaluate 1-hour (60m >= 45m) windows and select non-overlapping top-k by lowest mean AQI.
    # When multiple adjacent hours tie closely, 60-minute slots keep rankings crisp and actionable.
    ranked = sorted(next_24, key=lambda s: (s.aqi, s.pm25_pred, s.target_ts))
    selected: list[BestTimeWindow] = []
    act_label = ACTIVITY_LABELS.get(activity, "Outdoor Activity")

    for slot in ranked[:top_k]:
        start_ist_dt = slot.target_ts.astimezone(IST)
        end_utc = slot.target_ts.replace(minute=0, second=0, microsecond=0)
        end_ts_dt = end_utc.fromtimestamp(end_utc.timestamp() + 3600, tz=end_utc.tzinfo)
        end_ist_dt = end_ts_dt.astimezone(IST)
        res = pm25_to_cpcb_aqi(max(0.0, slot.pm25_pred))
        if res.aqi <= 100:
            verdict = f"Good window for {act_label.lower()} ({res.category})"
        elif res.aqi <= 200:
            verdict = f"Best available slot ({res.category}); keep {act_label.lower()} moderate"
        else:
            verdict = f"Lowest of next 24h, but {res.category} — prefer indoor {act_label.lower()}"

        selected.append(
            BestTimeWindow(
                start_ts=slot.target_ts.isoformat(),
                end_ts=end_ts_dt.isoformat(),
                start_ist=start_ist_dt.strftime("%a %I:%M %p IST"),
                end_ist=end_ist_dt.strftime("%I:%M %p IST"),
                duration_minutes=min_duration_minutes,
                mean_aqi=res.aqi,
                mean_pm25=round(slot.pm25_pred, 1),
                category=res.category,
                color=res.color,
                verdict=verdict,
            )
        )

    return selected
