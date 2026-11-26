"""Tests for OpenAQ/Open-Meteo HTTP clients (mocked), Day-1 check, and idempotent upserts."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import httpx
import pandas as pd
import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from airsense.config import Settings
from airsense.ingest.backfill import backfill_history, run_day1_check
from airsense.ingest.openaq import OpenAQClient
from airsense.ingest.openmeteo import OpenMeteoClient
from airsense.ingest.store import StationRow, upsert_readings, upsert_stations, upsert_weather
from airsense.models_db import Reading, Station, Weather


def test_openaq_client_retries_and_sends_api_key() -> None:
    """OpenAQ client retries on 429/503 with backoff and sends X-API-Key header."""
    attempts = 0
    seen_api_keys: list[str | None] = []

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        seen_api_keys.append(request.headers.get("X-API-Key"))
        if attempts < 2:
            return httpx.Response(429, json={"message": "rate limited"})
        if request.url.path == "/v3/locations":
            return httpx.Response(
                200,
                json={
                    "meta": {"page": 1, "limit": 100},
                    "results": [
                        {
                            "id": 101,
                            "name": "Gachibowli Station",
                            "locality": "Hyderabad",
                            "timezone": "Asia/Kolkata",
                            "isMobile": False,
                            "isMonitor": True,
                            "coordinates": {"latitude": 17.4401, "longitude": 78.3489},
                            "sensors": [
                                {
                                    "id": 5001,
                                    "name": "pm25",
                                    "parameter": {"id": 2, "name": "pm25", "units": "µg/m³"},
                                }
                            ],
                            "datetimeLast": {
                                "utc": "2026-11-18T10:00:00Z",
                                "local": "2026-11-18T15:30:00+05:30",
                            },
                        }
                    ],
                },
            )
        return httpx.Response(404)

    transport = httpx.MockTransport(handler)
    http_client = httpx.Client(base_url="https://api.openaq.org/v3", transport=transport)
    sleep_calls: list[float] = []
    client = OpenAQClient(
        api_key="test-key-123",
        client=http_client,
        sleep_fn=sleep_calls.append,
    )

    locs = client.list_hyderabad_locations()
    assert attempts == 2
    assert sleep_calls == [1.0]
    assert seen_api_keys == ["test-key-123", "test-key-123"]
    assert len(locs) == 1
    assert locs[0].id == 101


def test_openmeteo_client_fetches_aq_and_weather_with_retry() -> None:
    """Open-Meteo client parses AQ and Weather Archive payloads and retries on 503."""
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 1:
            return httpx.Response(503, json={"error": True})
        if "air-quality-api.open-meteo.com" in str(request.url):
            return httpx.Response(
                200,
                json={
                    "latitude": 17.44,
                    "longitude": 78.35,
                    "hourly": {
                        "time": ["2026-11-18T00:00", "2026-11-18T01:00"],
                        "pm2_5": [31.2, 33.4],
                        "pm10": [55.0, 57.1],
                        "nitrogen_dioxide": [19.5, 20.1],
                        "ozone": [42.0, 39.0],
                        "us_aqi": [91.0, 95.0],
                    },
                },
            )
        return httpx.Response(
            200,
            json={
                "latitude": 17.44,
                "longitude": 78.35,
                "hourly": {
                    "time": ["2026-11-18T00:00", "2026-11-18T01:00"],
                    "temperature_2m": [24.0, 23.5],
                    "relative_humidity_2m": [68.0, 70.0],
                    "wind_speed_10m": [8.1, 7.8],
                    "wind_direction_10m": [120.0, 125.0],
                    "surface_pressure": [946.0, 946.2],
                    "precipitation": [0.0, 0.2],
                },
            },
        )

    transport = httpx.MockTransport(handler)
    http_client = httpx.Client(transport=transport)
    sleep_calls: list[float] = []
    client = OpenMeteoClient(client=http_client, sleep_fn=sleep_calls.append)

    aq_df = client.fetch_air_quality(
        17.4401,
        78.3489,
        station_id="openmeteo:gachibowli",
        past_days=1,
    )
    wx_df = client.fetch_weather(17.4401, 78.3489, past_days=1, use_archive=True)

    assert sleep_calls == [1.0]
    assert len(aq_df) == 2
    assert aq_df["pm25"].tolist() == [31.2, 33.4]
    assert len(wx_df) == 2
    assert wx_df["precip"].tolist() == [0.0, 0.2]


def test_upserts_are_idempotent(db_session: Session) -> None:
    """Running upserts twice yields no duplicates and updates modified values."""
    stations = [
        StationRow(
            id="openmeteo:gachibowli",
            name="Gachibowli",
            lat=17.4401,
            lon=78.3489,
            source="openmeteo_proxy",
        )
    ]
    upsert_stations(db_session, stations)
    upsert_stations(db_session, stations)
    assert db_session.scalar(select(func.count()).select_from(Station)) == 1

    ts1 = datetime(2026, 11, 18, 0, 0, tzinfo=UTC)
    ts2 = ts1 + timedelta(hours=1)
    df_read_1 = pd.DataFrame(
        {
            "station_id": ["openmeteo:gachibowli", "openmeteo:gachibowli"],
            "ts_utc": [ts1, ts2],
            "pm25": [30.0, 35.0],
            "pm10": [50.0, 55.0],
            "no2": [18.0, 19.0],
            "o3": [40.0, 41.0],
        }
    )
    upsert_readings(db_session, df_read_1)

    df_read_2 = df_read_1.copy()
    df_read_2.loc[1, "pm25"] = 39.5
    upsert_readings(db_session, df_read_2)

    assert db_session.scalar(select(func.count()).select_from(Reading)) == 2
    updated = db_session.scalar(
        select(Reading.pm25).where(
            Reading.station_id == "openmeteo:gachibowli",
            Reading.ts_utc == ts2,
        )
    )
    assert updated == pytest.approx(39.5)

    df_wx = pd.DataFrame(
        {
            "lat": [17.4401, 17.4401],
            "lon": [78.3489, 78.3489],
            "ts_utc": [ts1, ts2],
            "temp": [24.5, 24.0],
            "rh": [65.0, 67.0],
            "wind_spd": [6.0, 6.2],
            "wind_dir": [100.0, 105.0],
            "pressure": [945.0, 945.1],
            "precip": [0.0, 0.0],
        }
    )
    upsert_weather(db_session, df_wx)
    df_wx_2 = df_wx.copy()
    df_wx_2.loc[0, "temp"] = 25.1
    upsert_weather(db_session, df_wx_2)

    assert db_session.scalar(select(func.count()).select_from(Weather)) == 2
    wx_temp = db_session.scalar(select(Weather.temp).where(Weather.ts_utc == ts1))
    assert wx_temp == pytest.approx(25.1)


def test_day1_check_falls_back_when_lt_3_usable_stations() -> None:
    """If OpenAQ returns < 3 usable stations, Day-1 check activates Open-Meteo proxy labels."""
    now = datetime(2026, 11, 18, 12, 0, tzinfo=UTC)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "results": [
                    {
                        "id": 1,
                        "name": "Active Station 1",
                        "timezone": "Asia/Kolkata",
                        "isMobile": False,
                        "isMonitor": True,
                        "coordinates": {"latitude": 17.44, "longitude": 78.35},
                        "sensors": [
                            {
                                "id": 11,
                                "name": "pm25",
                                "parameter": {"id": 2, "name": "pm25", "units": "µg/m³"},
                            }
                        ],
                        "datetimeLast": {
                            "utc": "2026-11-18T11:00:00Z",
                            "local": "2026-11-18T16:30:00+05:30",
                        },
                    },
                    {
                        "id": 2,
                        "name": "Stale Station 2",
                        "timezone": "Asia/Kolkata",
                        "isMobile": False,
                        "isMonitor": True,
                        "coordinates": {"latitude": 17.41, "longitude": 78.43},
                        "sensors": [
                            {
                                "id": 12,
                                "name": "pm25",
                                "parameter": {"id": 2, "name": "pm25", "units": "µg/m³"},
                            }
                        ],
                        "datetimeLast": {
                            "utc": "2025-01-01T11:00:00Z",
                            "local": "2025-01-01T16:30:00+05:30",
                        },
                    },
                ]
            },
        )

    transport = httpx.MockTransport(handler)
    http_client = httpx.Client(base_url="https://api.openaq.org/v3", transport=transport)
    oaq = OpenAQClient(api_key="key", client=http_client)
    res = run_day1_check(settings=Settings(openaq_api_key="key"), openaq_client=oaq, now=now)
    assert res.total_found == 2
    assert len(res.usable_locations) == 1
    assert res.using_proxy_labels is True


def test_backfill_smoke_idempotent_with_mocked_openmeteo(db_session: Session) -> None:
    """Backfill writes stations, readings, and weather idempotently using proxy fallback."""

    def handler(request: httpx.Request) -> httpx.Response:
        if "air-quality-api.open-meteo.com" in str(request.url):
            return httpx.Response(
                200,
                json={
                    "latitude": 17.44,
                    "longitude": 78.35,
                    "hourly": {
                        "time": ["2026-11-17T00:00", "2026-11-17T01:00"],
                        "pm2_5": [28.0, 29.0],
                        "pm10": [45.0, 47.0],
                        "nitrogen_dioxide": [15.0, 16.0],
                        "ozone": [35.0, 36.0],
                    },
                },
            )
        return httpx.Response(
            200,
            json={
                "latitude": 17.44,
                "longitude": 78.35,
                "hourly": {
                    "time": ["2026-11-17T00:00", "2026-11-17T01:00"],
                    "temperature_2m": [23.0, 22.5],
                    "relative_humidity_2m": [70.0, 72.0],
                    "wind_speed_10m": [5.0, 5.2],
                    "wind_direction_10m": [90.0, 95.0],
                    "surface_pressure": [945.0, 945.1],
                    "precipitation": [0.0, 0.0],
                },
            },
        )

    om = OpenMeteoClient(client=httpx.Client(transport=httpx.MockTransport(handler)))
    settings = Settings(openaq_api_key=None)
    now = datetime(2026, 11, 18, 12, 0, tzinfo=UTC)

    summary1 = backfill_history(
        session=db_session,
        settings=settings,
        openmeteo_client=om,
        days_override=2,
        now=now,
    )
    summary2 = backfill_history(
        session=db_session,
        settings=settings,
        openmeteo_client=om,
        days_override=2,
        now=now,
    )

    assert summary1.using_proxy_labels is True
    assert summary1.stations_upserted == 8
    assert db_session.scalar(select(func.count()).select_from(Station)) == 8
    assert db_session.scalar(select(func.count()).select_from(Reading)) == 16
    assert db_session.scalar(select(func.count()).select_from(Weather)) == 16
    assert summary2.readings_upserted == 16
