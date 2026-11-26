"""Unit and integration tests for Phase 3 ML training, evaluation, and prediction."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

from airsense.ingest.store import StationRow, upsert_readings, upsert_stations, upsert_weather
from airsense.ml.evaluate import compute_metrics
from airsense.ml.predict import load_model_bundle, predict_48h_curve
from airsense.ml.train import run_training_pipeline


def test_compute_metrics_spike_and_category_accuracy() -> None:
    """Verify RMSE, MAE, gain vs persistence, CPCB category accuracy, and spike skill."""
    y_true = np.array([25.0, 50.0, 95.0, 130.0])
    y_pred = np.array([28.0, 48.0, 98.0, 125.0])
    m = compute_metrics(y_true, y_pred, persistence_rmse=10.0)
    assert m.cpcb_category_accuracy == 1.0
    assert m.spike_day_count == 2
    assert m.spike_day_rmse is not None
    assert m.gain_vs_persistence_pct > 50.0


def test_training_pipeline_end_to_end_smoke(tmp_path: Path) -> None:
    """Verify full 5-model training pipeline, plots, SHAP, and inference on synthetic DB."""
    db_file = tmp_path / "ml_smoke.db"
    db_url = f"sqlite:///{db_file}"

    from airsense.db import Base, create_db_engine, create_session_factory

    engine = create_db_engine(db_url)
    Base.metadata.create_all(engine)
    factory = create_session_factory(engine)

    hours = 360
    start = datetime(2025, 10, 1, 0, 0, tzinfo=UTC)
    ts = [start + timedelta(hours=i) for i in range(hours)]
    rng = np.random.default_rng(7)
    pm25 = np.clip(
        45.0 + 20.0 * np.sin(np.arange(hours) * 2 * np.pi / 24) + rng.normal(0, 3, hours), 5, 220
    )

    readings_df = pd.DataFrame(
        {
            "station_id": "openmeteo:gachibowli",
            "ts_utc": ts,
            "pm25": pm25,
            "pm10": pm25 * 1.4,
            "no2": 22.0 + 5.0 * np.cos(np.arange(hours) * 2 * np.pi / 24),
            "o3": 38.0 + 8.0 * np.sin(np.arange(hours) * 2 * np.pi / 24),
        }
    )
    weather_df = pd.DataFrame(
        {
            "lat": 17.4401,
            "lon": 78.3489,
            "ts_utc": ts,
            "temp": 25.0 + 4.0 * np.sin(np.arange(hours) * 2 * np.pi / 24),
            "rh": 65.0 - 10.0 * np.sin(np.arange(hours) * 2 * np.pi / 24),
            "wind_spd": 6.0 + rng.uniform(0, 4, hours),
            "wind_dir": (np.arange(hours) * 10) % 360,
            "pressure": 945.0,
            "precip": 0.0,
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
    engine.dispose()

    artifacts_dir = tmp_path / "artifacts"
    metrics = run_training_pipeline(
        database_url=db_url,
        artifacts_dir=artifacts_dir,
        horizons=(1, 24),
        model_version="v-test",
        optuna_trials=2,
        lstm_epochs=2,
    )

    assert (artifacts_dir / "model.joblib").exists()
    assert (artifacts_dir / "metrics.json").exists()
    assert (artifacts_dir / "plots" / "shap_beeswarm.png").exists()
    assert (artifacts_dir / "plots" / "rmse_vs_horizon.png").exists()
    assert "1" in metrics["metrics_by_horizon"]
    assert "24" in metrics["metrics_by_horizon"]
    assert len(metrics["shap_top_drivers"]) >= 4

    bundle = load_model_bundle(artifacts_dir / "model.joblib")
    issued_at, curve = predict_48h_curve(readings_df, weather_df, bundle, hours=48)
    assert len(curve) == 48
    assert issued_at.tzinfo is not None
