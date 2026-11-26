"""Typed AirSense agent tools backed strictly by database and deterministic services."""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import asdict
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.orm import Session

from airsense.services.advice import VALID_PROFILES, HealthProfile, get_health_advice
from airsense.services.besttime import ActivityType, find_best_time_windows
from airsense.services.forecast import get_current_aqi, get_forecast_48h
from airsense.services.locality import LocalityNotFoundError

logger = logging.getLogger(__name__)


class AgentToolkit:
    """Binds typed AirSense tool functions to a database session."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def get_aqi(self, location: str) -> dict[str, Any]:
        """Get current CPCB AQI, category, pollutants, and timestamp for a Hyderabad locality.

        Args:
            location: Hyderabad locality or neighborhood name (e.g., 'Gachibowli', 'HITEC City').
        """
        try:
            data = get_current_aqi(self._session, location=location, use_cache=False)
        except LocalityNotFoundError as exc:
            return {
                "error": "unknown_location",
                "message": str(exc),
                "suggestions": exc.suggestions,
                "as_of": datetime.now(UTC).isoformat(),
            }
        except ValueError as exc:
            return {"error": "no_data", "message": str(exc), "as_of": datetime.now(UTC).isoformat()}

        return {
            "locality": data.locality,
            "station_id": data.station_id,
            "aqi": data.aqi,
            "category": data.category,
            "color": data.color,
            "pm25": data.pm25,
            "pm10": data.pm10,
            "no2": data.no2,
            "o3": data.o3,
            "as_of": data.as_of.isoformat(),
            "source": data.source,
            "stale": data.stale,
        }

    def get_forecast(self, location: str, hours: int = 48) -> dict[str, Any]:
        """Get hourly PM2.5 and CPCB AQI forecast up to 48 hours for a Hyderabad locality.

        Args:
            location: Hyderabad locality name (e.g., 'Gachibowli').
            hours: Forecast horizon in hours (1 to 48, default 48).
        """
        clamped_hours = max(1, min(48, int(hours)))
        try:
            data = get_forecast_48h(self._session, location=location, hours=clamped_hours)
        except LocalityNotFoundError as exc:
            return {
                "error": "unknown_location",
                "message": str(exc),
                "suggestions": exc.suggestions,
                "as_of": datetime.now(UTC).isoformat(),
            }
        except ValueError as exc:
            return {"error": "no_data", "message": str(exc), "as_of": datetime.now(UTC).isoformat()}

        points: list[dict[str, Any]] = [
            {
                "target_ts": p.target_ts.isoformat(),
                "pm25_pred": p.pm25_pred,
                "aqi": p.aqi,
                "category": p.category,
                "color": p.color,
            }
            for p in data.points
        ]
        peak = max(points, key=lambda x: int(x["aqi"])) if points else None
        low = min(points, key=lambda x: int(x["aqi"])) if points else None
        return {
            "locality": data.locality,
            "station_id": data.station_id,
            "hours": len(points),
            "min_aqi_point": low,
            "peak_aqi_point": peak,
            "points": points,
            "as_of": data.as_of.isoformat(),
            "source": data.source,
            "stale": data.stale,
            "model_version": data.model_version,
        }

    def get_health_advice(self, profile: str, aqi: int) -> dict[str, Any]:
        """Get deterministic CPCB/WHO health advice for a user profile and AQI score.

        Args:
            profile: One of 'general', 'asthma', 'child', 'elderly', 'runner', 'pregnant'.
            aqi: Numeric CPCB AQI value (0-500).
        """
        normalized = profile.strip().lower()
        selected: HealthProfile = normalized if normalized in VALID_PROFILES else "general"
        res = get_health_advice(profile=selected, aqi=int(aqi))
        payload = asdict(res)
        payload["as_of"] = datetime.now(UTC).isoformat()
        payload["source"] = "deterministic_cpcb_who_matrix"
        return payload

    def best_time_window(
        self,
        location: str,
        activity: str = "run",
        daylight_only: bool = False,
    ) -> dict[str, Any]:
        """Find top 3 cleanest outdoor time windows (>= 45 min) over the next 24h forecast.

        Args:
            location: Hyderabad locality name (e.g., 'Gachibowli').
            activity: One of 'run', 'walk', 'kids', 'cycle'.
            daylight_only: Restrict windows to daylight IST hours (06:00-19:00) if True.
        """
        act_norm = activity.strip().lower()
        act: ActivityType = (
            act_norm if act_norm in ("run", "walk", "kids", "cycle") else "run"  # type: ignore[assignment]
        )
        try:
            forecast = get_forecast_48h(self._session, location=location, hours=24)
        except LocalityNotFoundError as exc:
            return {
                "error": "unknown_location",
                "message": str(exc),
                "suggestions": exc.suggestions,
                "as_of": datetime.now(UTC).isoformat(),
            }
        except ValueError as exc:
            return {"error": "no_data", "message": str(exc), "as_of": datetime.now(UTC).isoformat()}

        windows = find_best_time_windows(
            slots=forecast.points,
            activity=act,
            daylight_only=bool(daylight_only),
            top_k=3,
        )
        return {
            "locality": forecast.locality,
            "activity": act,
            "daylight_only": bool(daylight_only),
            "windows": [asdict(w) for w in windows],
            "as_of": forecast.as_of.isoformat(),
            "source": forecast.source,
            "stale": forecast.stale,
        }

    def as_callables(self) -> dict[str, Callable[..., dict[str, Any]]]:
        """Return mapping of tool name -> bound callable."""
        return {
            "get_aqi": self.get_aqi,
            "get_forecast": self.get_forecast,
            "get_health_advice": self.get_health_advice,
            "best_time_window": self.best_time_window,
        }
