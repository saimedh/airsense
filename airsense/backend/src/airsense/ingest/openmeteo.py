"""Open-Meteo Air Quality and Weather/Archive API client with retries and backoff."""

from __future__ import annotations

import logging
import time
from collections.abc import Callable
from datetime import UTC, date, datetime
from typing import Any

import httpx
import pandas as pd
from pydantic import BaseModel, ConfigDict

logger = logging.getLogger(__name__)

OPENMETEO_AQ_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
OPENMETEO_WEATHER_FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
OPENMETEO_WEATHER_ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}


class OpenMeteoAQHourly(BaseModel):
    """Pinned Open-Meteo Air Quality hourly payload."""

    model_config = ConfigDict(extra="ignore")

    time: list[str]
    pm2_5: list[float | None]
    pm10: list[float | None]
    nitrogen_dioxide: list[float | None]
    ozone: list[float | None]
    us_aqi: list[float | None] | None = None


class OpenMeteoAQResponse(BaseModel):
    """Pinned Open-Meteo Air Quality API response."""

    model_config = ConfigDict(extra="ignore")

    latitude: float
    longitude: float
    hourly: OpenMeteoAQHourly


class OpenMeteoWeatherHourly(BaseModel):
    """Pinned Open-Meteo Weather hourly payload."""

    model_config = ConfigDict(extra="ignore")

    time: list[str]
    temperature_2m: list[float | None]
    relative_humidity_2m: list[float | None]
    wind_speed_10m: list[float | None]
    wind_direction_10m: list[float | None]
    surface_pressure: list[float | None]
    precipitation: list[float | None]


class OpenMeteoWeatherResponse(BaseModel):
    """Pinned Open-Meteo Weather API response."""

    model_config = ConfigDict(extra="ignore")

    latitude: float
    longitude: float
    hourly: OpenMeteoWeatherHourly


class OpenMeteoClient:
    """HTTP client for Open-Meteo Air Quality, Weather Forecast, and Weather Archive APIs."""

    def __init__(
        self,
        timeout_s: float = 20.0,
        max_retries: int = 3,
        backoff_base_s: float = 1.0,
        client: httpx.Client | None = None,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        self._max_retries = max_retries
        self._backoff_base_s = backoff_base_s
        self._sleep_fn = sleep_fn
        self._owns_client = client is None
        self._client = client or httpx.Client(
            timeout=timeout_s,
            headers={"Accept": "application/json"},
        )

    def close(self) -> None:
        """Close the underlying httpx.Client if owned by this instance."""
        if self._owns_client:
            self._client.close()

    def __enter__(self) -> OpenMeteoClient:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def _get_json(self, url: str, params: dict[str, Any]) -> dict[str, Any]:
        last_exc: Exception | None = None
        for attempt in range(self._max_retries + 1):
            try:
                resp = self._client.get(url, params=params)
                if resp.status_code in RETRYABLE_STATUS_CODES and attempt < self._max_retries:
                    delay = self._backoff_base_s * (2**attempt)
                    logger.warning(
                        "Open-Meteo retryable HTTP %s on %s (attempt %s/%s); sleeping %.1fs",
                        resp.status_code,
                        url,
                        attempt + 1,
                        self._max_retries + 1,
                        delay,
                    )
                    self._sleep_fn(delay)
                    continue
                resp.raise_for_status()
                payload: dict[str, Any] = resp.json()
                return payload
            except httpx.RequestError as exc:
                last_exc = exc
                if attempt >= self._max_retries:
                    raise
                delay = self._backoff_base_s * (2**attempt)
                logger.warning(
                    "Open-Meteo request error on %s (%s); sleeping %.1fs",
                    url,
                    exc,
                    delay,
                )
                self._sleep_fn(delay)

        assert last_exc is not None
        raise last_exc

    def fetch_air_quality(
        self,
        lat: float,
        lon: float,
        station_id: str,
        start_date: date | None = None,
        end_date: date | None = None,
        past_days: int | None = None,
        forecast_days: int | None = None,
    ) -> pd.DataFrame:
        """Fetch hourly air quality data from Open-Meteo Air Quality API."""
        params: dict[str, Any] = {
            "latitude": lat,
            "longitude": lon,
            "hourly": "pm2_5,pm10,nitrogen_dioxide,ozone,us_aqi",
            "timezone": "UTC",
        }
        if start_date is not None and end_date is not None:
            params["start_date"] = start_date.isoformat()
            params["end_date"] = end_date.isoformat()
        else:
            if past_days is not None:
                params["past_days"] = past_days
            if forecast_days is not None:
                params["forecast_days"] = forecast_days

        payload = self._get_json(OPENMETEO_AQ_URL, params=params)
        parsed = OpenMeteoAQResponse.model_validate(payload)
        timestamps = [datetime.fromisoformat(ts).replace(tzinfo=UTC) for ts in parsed.hourly.time]
        us_aqi = (
            parsed.hourly.us_aqi if parsed.hourly.us_aqi is not None else [None] * len(timestamps)
        )
        return pd.DataFrame(
            {
                "station_id": station_id,
                "ts_utc": timestamps,
                "pm25": parsed.hourly.pm2_5,
                "pm10": parsed.hourly.pm10,
                "no2": parsed.hourly.nitrogen_dioxide,
                "o3": parsed.hourly.ozone,
                "us_aqi": us_aqi,
            }
        )

    def fetch_weather(
        self,
        lat: float,
        lon: float,
        start_date: date | None = None,
        end_date: date | None = None,
        past_days: int | None = None,
        forecast_days: int | None = None,
        use_archive: bool = False,
    ) -> pd.DataFrame:
        """Fetch hourly meteorological features from Open-Meteo Forecast or Archive API."""
        url = OPENMETEO_WEATHER_ARCHIVE_URL if use_archive else OPENMETEO_WEATHER_FORECAST_URL
        params: dict[str, Any] = {
            "latitude": lat,
            "longitude": lon,
            "hourly": (
                "temperature_2m,relative_humidity_2m,wind_speed_10m,"
                "wind_direction_10m,surface_pressure,precipitation"
            ),
            "timezone": "UTC",
        }
        if start_date is not None and end_date is not None:
            params["start_date"] = start_date.isoformat()
            params["end_date"] = end_date.isoformat()
        else:
            if past_days is not None:
                params["past_days"] = past_days
            if forecast_days is not None:
                params["forecast_days"] = forecast_days

        payload = self._get_json(url, params=params)
        parsed = OpenMeteoWeatherResponse.model_validate(payload)
        timestamps = [datetime.fromisoformat(ts).replace(tzinfo=UTC) for ts in parsed.hourly.time]
        rounded_lat = round(lat, 4)
        rounded_lon = round(lon, 4)
        return pd.DataFrame(
            {
                "lat": rounded_lat,
                "lon": rounded_lon,
                "ts_utc": timestamps,
                "temp": parsed.hourly.temperature_2m,
                "rh": parsed.hourly.relative_humidity_2m,
                "wind_spd": parsed.hourly.wind_speed_10m,
                "wind_dir": parsed.hourly.wind_direction_10m,
                "pressure": parsed.hourly.surface_pressure,
                "precip": parsed.hourly.precipitation,
            }
        )
