"""Pinned API response schema tests for OpenAQ v3 and Open-Meteo."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from airsense.ingest.openaq import OpenAQHourlyResponse, OpenAQLocationsResponse
from airsense.ingest.openmeteo import OpenMeteoAQResponse, OpenMeteoWeatherResponse


def test_openaq_locations_schema_pinned() -> None:
    """Verify exact OpenAQ v3 /v3/locations response fields validate cleanly."""
    payload = {
        "meta": {"name": "openaq-api", "page": 1, "limit": 100, "found": 1},
        "results": [
            {
                "id": 8118,
                "name": "Central University, Hyderabad - TSPCB",
                "locality": "Hyderabad",
                "timezone": "Asia/Kolkata",
                "isMobile": False,
                "isMonitor": True,
                "coordinates": {"latitude": 17.4559, "longitude": 78.3341},
                "sensors": [
                    {
                        "id": 23745,
                        "name": "pm25 µg/m³",
                        "parameter": {
                            "id": 2,
                            "name": "pm25",
                            "units": "µg/m³",
                            "displayName": "PM2.5",
                        },
                    }
                ],
                "datetimeFirst": {
                    "utc": "2024-01-01T00:00:00Z",
                    "local": "2024-01-01T05:30:00+05:30",
                },
                "datetimeLast": {
                    "utc": "2026-11-18T12:00:00Z",
                    "local": "2026-11-18T17:30:00+05:30",
                },
            }
        ],
    }
    parsed = OpenAQLocationsResponse.model_validate(payload)
    assert len(parsed.results) == 1
    loc = parsed.results[0]
    assert loc.id == 8118
    assert loc.sensors[0].parameter.name == "pm25"
    assert loc.coordinates.latitude == pytest.approx(17.4559)


def test_openaq_hours_schema_pinned() -> None:
    """Verify exact OpenAQ v3 /v3/sensors/{id}/hours response fields validate cleanly."""
    payload = {
        "meta": {"name": "openaq-api", "page": 1, "limit": 1000, "found": 1},
        "results": [
            {
                "value": 42.7,
                "flagInfo": {"hasFlags": False},
                "parameter": {
                    "id": 2,
                    "name": "pm25",
                    "units": "µg/m³",
                    "displayName": "PM2.5",
                },
                "period": {
                    "label": "1hr",
                    "interval": "01:00:00",
                    "datetimeFrom": {
                        "utc": "2026-11-18T10:00:00Z",
                        "local": "2026-11-18T15:30:00+05:30",
                    },
                    "datetimeTo": {
                        "utc": "2026-11-18T11:00:00Z",
                        "local": "2026-11-18T16:30:00+05:30",
                    },
                },
            }
        ],
    }
    parsed = OpenAQHourlyResponse.model_validate(payload)
    assert parsed.results[0].value == pytest.approx(42.7)
    assert parsed.results[0].period is not None
    assert parsed.results[0].period.datetimeTo is not None
    assert parsed.results[0].period.datetimeTo.utc.hour == 11


def test_openaq_schema_rejects_missing_required_parameter() -> None:
    """Pinned OpenAQ schema must fail loudly if API breaks required fields."""
    bad_payload = {"results": [{"value": 12.3}]}
    with pytest.raises(ValidationError):
        OpenAQHourlyResponse.model_validate(bad_payload)


def test_openmeteo_aq_and_weather_schemas_pinned() -> None:
    """Verify exact Open-Meteo AQ and Weather hourly field names validate."""
    aq_payload = {
        "latitude": 17.4,
        "longitude": 78.3,
        "hourly": {
            "time": ["2026-11-18T00:00", "2026-11-18T01:00"],
            "pm2_5": [34.2, 36.1],
            "pm10": [58.0, 61.5],
            "nitrogen_dioxide": [21.3, 24.0],
            "ozone": [44.0, 40.5],
            "us_aqi": [98.0, 102.0],
        },
    }
    weather_payload = {
        "latitude": 17.469,
        "longitude": 78.359,
        "hourly": {
            "time": ["2026-11-18T00:00", "2026-11-18T01:00"],
            "temperature_2m": [22.1, 21.8],
            "relative_humidity_2m": [72.0, 74.0],
            "wind_speed_10m": [7.5, 6.9],
            "wind_direction_10m": [110.0, 115.0],
            "surface_pressure": [945.2, 945.5],
            "precipitation": [0.0, 0.0],
        },
    }
    aq = OpenMeteoAQResponse.model_validate(aq_payload)
    wx = OpenMeteoWeatherResponse.model_validate(weather_payload)
    assert aq.hourly.pm2_5 == [34.2, 36.1]
    assert wx.hourly.surface_pressure == [945.2, 945.5]
