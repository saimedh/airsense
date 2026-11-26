"""OpenAQ v3 API client with pinned Pydantic v2 schemas, retries, and backoff."""

from __future__ import annotations

import logging
import time
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import httpx
import pandas as pd
from pydantic import BaseModel, ConfigDict, Field

logger = logging.getLogger(__name__)

OPENAQ_BASE_URL = "https://api.openaq.org/v3"
RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}
PARAMETER_MAP: dict[str, str] = {
    "pm25": "pm25",
    "pm10": "pm10",
    "no2": "no2",
    "o3": "o3",
}


class OpenAQCoordinates(BaseModel):
    """Pinned OpenAQ v3 Coordinates schema."""

    model_config = ConfigDict(extra="ignore")

    latitude: float | None = None
    longitude: float | None = None


class OpenAQParameterBase(BaseModel):
    """Pinned OpenAQ v3 ParameterBase schema."""

    model_config = ConfigDict(extra="ignore")

    id: int
    name: str
    units: str
    displayName: str | None = None  # noqa: N815


class OpenAQSensorBase(BaseModel):
    """Pinned OpenAQ v3 SensorBase schema."""

    model_config = ConfigDict(extra="ignore")

    id: int
    name: str
    parameter: OpenAQParameterBase


class OpenAQDatetimeObject(BaseModel):
    """Pinned OpenAQ v3 DatetimeObject schema."""

    model_config = ConfigDict(extra="ignore")

    utc: datetime
    local: datetime


class OpenAQLocation(BaseModel):
    """Pinned OpenAQ v3 Location schema from /v3/locations."""

    model_config = ConfigDict(extra="ignore")

    id: int
    name: str | None = None
    locality: str | None = None
    timezone: str
    isMobile: bool = False  # noqa: N815
    isMonitor: bool = True  # noqa: N815
    sensors: list[OpenAQSensorBase] = Field(default_factory=list)
    coordinates: OpenAQCoordinates
    datetimeFirst: OpenAQDatetimeObject | None = None  # noqa: N815
    datetimeLast: OpenAQDatetimeObject | None = None  # noqa: N815


class OpenAQMeta(BaseModel):
    """Pinned OpenAQ v3 Meta schema."""

    model_config = ConfigDict(extra="ignore")

    name: str = "openaq-api"
    page: int = 1
    limit: int = 100
    found: int | str | None = None


class OpenAQLocationsResponse(BaseModel):
    """Pinned response schema for GET /v3/locations."""

    model_config = ConfigDict(extra="ignore")

    meta: OpenAQMeta = Field(default_factory=OpenAQMeta)
    results: list[OpenAQLocation] = Field(default_factory=list)


class OpenAQPeriod(BaseModel):
    """Pinned OpenAQ v3 Period schema on hourly measurements."""

    model_config = ConfigDict(extra="ignore")

    label: str
    interval: str
    datetimeFrom: OpenAQDatetimeObject | None = None  # noqa: N815
    datetimeTo: OpenAQDatetimeObject | None = None  # noqa: N815


class OpenAQFlagInfo(BaseModel):
    """Pinned OpenAQ v3 FlagInfo schema."""

    model_config = ConfigDict(extra="ignore")

    hasFlags: bool = False  # noqa: N815


class OpenAQHourlyItem(BaseModel):
    """Pinned OpenAQ v3 HourlyData item from /v3/sensors/{id}/hours."""

    model_config = ConfigDict(extra="ignore")

    value: float | None = None
    flagInfo: OpenAQFlagInfo = Field(default_factory=OpenAQFlagInfo)  # noqa: N815
    parameter: OpenAQParameterBase
    period: OpenAQPeriod | None = None
    coordinates: OpenAQCoordinates | None = None


class OpenAQHourlyResponse(BaseModel):
    """Pinned response schema for GET /v3/sensors/{sensors_id}/hours."""

    model_config = ConfigDict(extra="ignore")

    meta: OpenAQMeta = Field(default_factory=OpenAQMeta)
    results: list[OpenAQHourlyItem] = Field(default_factory=list)


class OpenAQClient:
    """HTTP client for OpenAQ v3 API with retry, timeout, and exponential backoff."""

    def __init__(
        self,
        api_key: str,
        base_url: str = OPENAQ_BASE_URL,
        timeout_s: float = 20.0,
        max_retries: int = 3,
        backoff_base_s: float = 1.0,
        client: httpx.Client | None = None,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        if not api_key.strip():
            raise ValueError("OPENAQ_API_KEY must be non-empty for OpenAQ v3 requests.")
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._max_retries = max_retries
        self._backoff_base_s = backoff_base_s
        self._sleep_fn = sleep_fn
        self._owns_client = client is None
        self._client = client or httpx.Client(
            base_url=self._base_url,
            timeout=timeout_s,
            headers={"X-API-Key": api_key, "Accept": "application/json"},
        )

    def close(self) -> None:
        """Close the underlying httpx.Client if owned by this instance."""
        if self._owns_client:
            self._client.close()

    def __enter__(self) -> OpenAQClient:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def _get_json(self, path: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        url = path if self._client.base_url else f"{self._base_url}{path}"
        headers = {"X-API-Key": self._api_key, "Accept": "application/json"}
        last_exc: Exception | None = None

        for attempt in range(self._max_retries + 1):
            try:
                resp = self._client.get(url, params=params, headers=headers)
                if resp.status_code in RETRYABLE_STATUS_CODES and attempt < self._max_retries:
                    delay = self._backoff_base_s * (2**attempt)
                    logger.warning(
                        "OpenAQ retryable HTTP %s on %s (attempt %s/%s); sleeping %.1fs",
                        resp.status_code,
                        path,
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
                    "OpenAQ request error on %s (%s); sleeping %.1fs",
                    path,
                    exc,
                    delay,
                )
                self._sleep_fn(delay)

        assert last_exc is not None
        raise last_exc

    def list_hyderabad_locations(
        self,
        lat: float = 17.3850,
        lon: float = 78.4867,
        radius_m: int = 25000,
        limit: int = 100,
    ) -> list[OpenAQLocation]:
        """Query /v3/locations around Hyderabad coordinates."""
        locations: list[OpenAQLocation] = []
        page = 1
        while True:
            payload = self._get_json(
                "/locations",
                params={
                    "coordinates": f"{lat},{lon}",
                    "radius": radius_m,
                    "limit": limit,
                    "page": page,
                },
            )
            parsed = OpenAQLocationsResponse.model_validate(payload)
            locations.extend(parsed.results)
            if len(parsed.results) < limit:
                break
            page += 1
        return locations

    def fetch_sensor_hours(
        self,
        sensor_id: int,
        datetime_from: datetime,
        datetime_to: datetime,
        limit: int = 1000,
    ) -> list[OpenAQHourlyItem]:
        """Fetch hourly measurements from /v3/sensors/{id}/hours across pages."""
        from_utc = datetime_from.astimezone(UTC).isoformat().replace("+00:00", "Z")
        to_utc = datetime_to.astimezone(UTC).isoformat().replace("+00:00", "Z")
        items: list[OpenAQHourlyItem] = []
        page = 1
        while True:
            payload = self._get_json(
                f"/sensors/{sensor_id}/hours",
                params={
                    "datetime_from": from_utc,
                    "datetime_to": to_utc,
                    "limit": limit,
                    "page": page,
                },
            )
            parsed = OpenAQHourlyResponse.model_validate(payload)
            items.extend(parsed.results)
            if len(parsed.results) < limit:
                break
            page += 1
        return items

    def fetch_location_readings(
        self,
        location: OpenAQLocation,
        datetime_from: datetime,
        datetime_to: datetime,
    ) -> pd.DataFrame:
        """Fetch and pivot hourly pollutant measurements for a single OpenAQ location."""
        station_id = f"openaq:{location.id}"
        rows_by_ts: dict[datetime, dict[str, Any]] = {}

        for sensor in location.sensors:
            col = PARAMETER_MAP.get(sensor.parameter.name.lower())
            if col is None:
                continue
            items = self.fetch_sensor_hours(
                sensor_id=sensor.id,
                datetime_from=datetime_from,
                datetime_to=datetime_to,
            )
            for item in items:
                if item.period is None:
                    continue
                dt_obj = item.period.datetimeTo or item.period.datetimeFrom
                if dt_obj is None:
                    continue
                ts = dt_obj.utc.astimezone(UTC).replace(minute=0, second=0, microsecond=0)
                row = rows_by_ts.setdefault(
                    ts,
                    {
                        "station_id": station_id,
                        "ts_utc": ts,
                        "pm25": None,
                        "pm10": None,
                        "no2": None,
                        "o3": None,
                    },
                )
                row[col] = item.value

        if not rows_by_ts:
            return pd.DataFrame(columns=["station_id", "ts_utc", "pm25", "pm10", "no2", "o3"])

        df = pd.DataFrame(list(rows_by_ts.values()))
        return df.sort_values("ts_utc").reset_index(drop=True)
