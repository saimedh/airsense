"""TestClient integration tests for every Phase 4 FastAPI endpoint."""

from __future__ import annotations

import json
from collections.abc import Generator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from airsense.api import deps
from airsense.api.main import create_app
from airsense.db import Base, create_db_engine, create_session_factory
from airsense.ingest.store import StationRow, upsert_readings, upsert_stations, upsert_weather
from airsense.services.forecast import get_aqi_cache


@pytest.fixture()
def api_client(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> Generator[TestClient, None, None]:
    """Spin up TestClient backed by isolated SQLite DB and mocked artifacts."""
    db_file = tmp_path / "api_test.db"
    db_url = f"sqlite:///{db_file}"
    engine = create_db_engine(db_url)
    Base.metadata.create_all(engine)
    factory: sessionmaker[Session] = create_session_factory(engine)

    now = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    ts_list = [now - timedelta(hours=i) for i in range(47, -1, -1)]
    import pandas as pd

    readings_df = pd.DataFrame(
        {
            "station_id": "openmeteo:gachibowli",
            "ts_utc": ts_list,
            "pm25": [32.0 + (i % 8) * 3.0 for i in range(48)],
            "pm10": [58.0 + (i % 8) * 4.0 for i in range(48)],
            "no2": [21.0] * 48,
            "o3": [39.0] * 48,
        }
    )
    weather_df = pd.DataFrame(
        {
            "lat": 17.4401,
            "lon": 78.3489,
            "ts_utc": ts_list,
            "temp": [24.0] * 48,
            "rh": [68.0] * 48,
            "wind_spd": [7.0] * 48,
            "wind_dir": [120.0] * 48,
            "pressure": [945.0] * 48,
            "precip": [0.0] * 48,
        }
    )

    with factory() as session:
        upsert_stations(
            session,
            [
                StationRow(
                    id="openmeteo:gachibowli",
                    name="Gachibowli",
                    lat=17.4401,
                    lon=78.3489,
                    source="openmeteo_proxy",
                )
            ],
        )
        upsert_readings(session, readings_df)
        upsert_weather(session, weather_df)

    artifacts_dir = tmp_path / "artifacts"
    artifacts_dir.mkdir(parents=True, exist_ok=True)
    (artifacts_dir / "metrics.json").write_text(
        json.dumps(
            {"model_version": "v-test", "trained_at_utc": now.isoformat(), "metrics_by_horizon": {}}
        ),
        encoding="utf-8",
    )

    def override_get_db() -> Generator[Session, None, None]:
        with factory() as session:
            yield session

    monkeypatch.setattr(deps, "DEFAULT_ARTIFACTS_DIR", artifacts_dir)
    from airsense.api.routes import aqi as aqi_routes

    monkeypatch.setattr(aqi_routes, "DEFAULT_ARTIFACTS_DIR", artifacts_dir)
    get_aqi_cache().clear()
    deps.get_rate_limiter().reset()

    app = create_app()
    app.dependency_overrides[deps.get_db] = override_get_db
    with TestClient(app) as client:
        yield client
    engine.dispose()


def test_health_aqi_forecast_besttime_stations_advice_insights(api_client: TestClient) -> None:
    """Verify every core GET and POST endpoint returns expected schema, as_of, and source."""
    r_health = api_client.get("/health")
    assert r_health.status_code == 200
    assert r_health.json()["status"] == "ok"
    assert "X-Request-ID" in r_health.headers

    r_aqi = api_client.get("/aqi", params={"location": "Gachibowli"})
    assert r_aqi.status_code == 200
    aqi_json = r_aqi.json()
    assert aqi_json["locality"] == "Gachibowli"
    assert aqi_json["source"] == "openmeteo_proxy"
    assert "as_of" in aqi_json
    assert aqi_json["stale"] is False

    r_fc = api_client.get("/forecast", params={"location": "gachibowli", "hours": 48})
    assert r_fc.status_code == 200
    assert len(r_fc.json()["points"]) == 48

    r_bt = api_client.get("/best-time", params={"location": "Gachibowli", "activity": "run"})
    assert r_bt.status_code == 200
    assert len(r_bt.json()["windows"]) == 3
    assert all(w["duration_minutes"] >= 45 for w in r_bt.json()["windows"])

    r_st = api_client.get("/stations")
    assert r_st.status_code == 200
    assert len(r_st.json()["stations"]) == 1

    r_adv = api_client.post("/advice", json={"profile": "asthma", "aqi": 180})
    assert r_adv.status_code == 200
    assert "Not medical advice" in r_adv.json()["disclaimer"]

    r_ins = api_client.get("/insights")
    assert r_ins.status_code == 200
    assert r_ins.json()["metrics"]["model_version"] == "v-test"


def test_unknown_locality_returns_422_with_suggestions(api_client: TestClient) -> None:
    """Unknown locality returns HTTP 422 with fuzzy locality suggestions."""
    r = api_client.get("/aqi", params={"location": "AtlantisCity"})
    assert r.status_code == 422
    detail = r.json()["detail"]
    assert len(detail["suggestions"]) >= 1


def test_subscribe_crud_and_chat_sse(
    api_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Verify subscribe create/list/toggle/delete and SSE /chat stream."""
    r_sub = api_client.post(
        "/subscribe",
        json={"chat_id": "999001", "locality": "Gachibowli", "threshold": 150},
    )
    assert r_sub.status_code == 201
    sub_id = r_sub.json()["id"]

    r_list = api_client.get("/subscribe", params={"chat_id": "999001"})
    assert r_list.status_code == 200
    assert len(r_list.json()["subscriptions"]) == 1

    r_patch = api_client.patch(f"/subscribe/{sub_id}", json={"active": False})
    assert r_patch.status_code == 200
    assert r_patch.json()["active"] is False

    r_del = api_client.delete(f"/subscribe/{sub_id}")
    assert r_del.status_code == 200
    assert r_del.json()["deleted"] is True

    # Mock Gemini agent turn for SSE endpoint test
    from airsense.agent import agent as agent_mod

    monkeypatch.setattr(
        agent_mod,
        "run_agent_turn",
        lambda **_: SimpleNamespace(
            reply="Safe to run in Gachibowli; AQI is 55 (Satisfactory).",
            tool_calls=[],
            stale_warning=False,
            error=None,
        ),
    )
    r_chat = api_client.post("/chat", json={"message": "Safe to run?", "session_id": "s1"})
    assert r_chat.status_code == 200
    assert "event: done" in r_chat.text
    assert "Satisfactory" in r_chat.text
