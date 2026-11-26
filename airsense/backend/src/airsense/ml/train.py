"""Training CLI for multi-horizon Hyderabad PM2.5 forecasting models."""

from __future__ import annotations

import argparse
import gc
import json
import logging
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from numpy.typing import NDArray
from sqlalchemy import select

from airsense.config import get_settings
from airsense.db import create_db_engine, create_session_factory
from airsense.features.build import (
    DEFAULT_HORIZONS,
    FEATURE_COLUMNS,
    build_multi_station_dataset,
    chronological_split_and_scale,
)
from airsense.ml.baseline import (
    predict_persistence,
    predict_seasonal_naive,
    train_ridge_model,
)
from airsense.ml.evaluate import compute_metrics, generate_evaluation_plots
from airsense.ml.explain import generate_shap_summary
from airsense.ml.lstm_model import (
    SEQUENCE_WINDOW_H,
    build_causal_sequences,
    predict_lstm,
    train_lstm_forecaster,
)
from airsense.ml.xgb_model import train_xgb_optuna
from airsense.models_db import Reading, Station, Weather

logger = logging.getLogger(__name__)

DEFAULT_ARTIFACTS_DIR = Path(__file__).resolve().parents[3] / "artifacts"


def load_training_frames(database_url: str) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Load stations, readings, and weather tables from DB into DataFrames."""
    engine = create_db_engine(database_url)
    factory = create_session_factory(engine)
    with factory() as session:
        stations = pd.DataFrame(
            [
                {"id": s.id, "name": s.name, "lat": s.lat, "lon": s.lon, "source": s.source}
                for s in session.scalars(select(Station)).all()
            ]
        )
        readings = pd.DataFrame(
            [
                {
                    "station_id": r.station_id,
                    "ts_utc": r.ts_utc,
                    "pm25": r.pm25,
                    "pm10": r.pm10,
                    "no2": r.no2,
                    "o3": r.o3,
                }
                for r in session.scalars(select(Reading)).all()
            ]
        )
        weather = pd.DataFrame(
            [
                {
                    "lat": w.lat,
                    "lon": w.lon,
                    "ts_utc": w.ts_utc,
                    "temp": w.temp,
                    "rh": w.rh,
                    "wind_spd": w.wind_spd,
                    "wind_dir": w.wind_dir,
                    "pressure": w.pressure,
                    "precip": w.precip,
                }
                for w in session.scalars(select(Weather)).all()
            ]
        )
    engine.dispose()
    return stations, readings, weather


def run_training_pipeline(
    database_url: str,
    artifacts_dir: Path,
    horizons: tuple[int, ...] = DEFAULT_HORIZONS,
    model_version: str = "v0.1.0",
    optuna_trials: int = 30,
    lstm_epochs: int = 12,
) -> dict[str, Any]:
    """Train all 5 models across horizons, evaluate honestly, and save artifacts."""
    stations_df, readings_df, weather_df = load_training_frames(database_url)
    if stations_df.empty or readings_df.empty:
        raise RuntimeError("Database has no stations/readings. Run backfill before training.")

    dataset = build_multi_station_dataset(
        readings_df=readings_df,
        weather_df=weather_df,
        stations_df=stations_df,
        horizons=horizons,
    )
    if dataset.empty:
        raise RuntimeError("Feature dataset is empty after alignment.")

    artifacts_dir.mkdir(parents=True, exist_ok=True)
    plots_dir = artifacts_dir / "plots"
    plots_dir.mkdir(parents=True, exist_ok=True)

    metrics_by_horizon: dict[str, dict[str, dict[str, float | int | None]]] = {}
    winners_by_horizon: dict[str, str] = {}
    deployable_models: dict[int, dict[str, Any]] = {}

    plot_ts_24: pd.Series | None = None
    plot_y_true_24: NDArray[Any] | None = None
    plot_y_pred_24: NDArray[Any] | None = None
    plot_best_name_24 = "xgboost"
    shap_xgb_model: Any = None
    shap_x_val: NDArray[Any] | None = None

    for h in horizons:
        target_col = f"y_h{h}"
        logger.info("Training horizon h=%dh (%s)", h, target_col)
        split = chronological_split_and_scale(dataset, target_col=target_col)
        y_train = split.train_df[target_col].to_numpy(dtype=float)
        y_val = split.val_df[target_col].to_numpy(dtype=float)
        y_test = split.test_df[target_col].to_numpy(dtype=float)

        x_train_raw = split.train_df[split.feature_cols].to_numpy(dtype=float)
        x_val_raw = split.val_df[split.feature_cols].to_numpy(dtype=float)
        x_test_raw = split.test_df[split.feature_cols].to_numpy(dtype=float)

        # 1. Persistence
        pers_val = predict_persistence(split.val_df)
        pers_test = predict_persistence(split.test_df)
        pers_test_m = compute_metrics(y_test, pers_test)
        pers_val_rmse = float(np.sqrt(np.mean((y_val - pers_val) ** 2)))

        # 2. Seasonal naive (t + h - 24)
        seas_val = predict_seasonal_naive(split.val_df, h)
        seas_test = predict_seasonal_naive(split.test_df, h)
        seas_test_m = compute_metrics(y_test, seas_test, persistence_rmse=pers_test_m.rmse)
        seas_val_rmse = float(np.sqrt(np.mean((y_val - seas_val) ** 2)))

        # 3. Ridge Regression
        ridge_model, ridge_val_rmse = train_ridge_model(
            split.x_train_scaled, y_train, split.x_val_scaled, y_val
        )
        ridge_test = np.clip(ridge_model.predict(split.x_test_scaled), 0.0, None)
        ridge_test_m = compute_metrics(y_test, ridge_test, persistence_rmse=pers_test_m.rmse)

        # 4. XGBoost (Optuna on val only)
        xgb_model, xgb_params, xgb_val_rmse = train_xgb_optuna(
            x_train_raw, y_train, x_val_raw, y_val, n_trials=optuna_trials
        )
        xgb_test = np.clip(xgb_model.predict(x_test_raw), 0.0, None)
        xgb_test_m = compute_metrics(y_test, xgb_test, persistence_rmse=pers_test_m.rmse)
        logger.info("Horizon h=%dh XGBoost test_rmse=%.3f", h, xgb_test_m.rmse)

        # 5. LSTM (48h sequence window; stride=4 on large train/val sets to bound CPU/RAM)
        train_stride = 4 if len(split.train_df) > 25_000 else 1
        val_stride = 4 if len(split.val_df) > 8_000 else 1
        train_seq = build_causal_sequences(
            split.train_df,
            split.feature_cols,
            target_col,
            split.scaler,
            window=SEQUENCE_WINDOW_H,
            stride=train_stride,
        )
        val_seq = build_causal_sequences(
            split.val_df,
            split.feature_cols,
            target_col,
            split.scaler,
            window=SEQUENCE_WINDOW_H,
            stride=val_stride,
        )
        test_seq = build_causal_sequences(
            split.test_df,
            split.feature_cols,
            target_col,
            split.scaler,
            window=SEQUENCE_WINDOW_H,
            stride=1,
        )

        lstm_test_m_dict: dict[str, float | int | None] | None = None
        lstm_val_rmse = float("inf")
        lstm_state: dict[str, Any] | None = None
        if len(train_seq.x_seq) >= 32 and len(val_seq.x_seq) >= 16 and len(test_seq.x_seq) >= 16:
            lstm_model, lstm_val_rmse = train_lstm_forecaster(
                train_seq.x_seq,
                train_seq.y,
                val_seq.x_seq,
                val_seq.y,
                epochs=lstm_epochs,
            )
            lstm_test_preds = predict_lstm(lstm_model, test_seq.x_seq)
            pers_seq_mask = split.test_df["ts_utc"].isin(test_seq.ts_utc)
            pers_seq_rmse = float(
                np.sqrt(
                    np.mean(
                        (
                            split.test_df.loc[pers_seq_mask, target_col].to_numpy(dtype=float)
                            - predict_persistence(split.test_df.loc[pers_seq_mask])
                        )
                        ** 2
                    )
                )
            )
            lstm_test_m = compute_metrics(
                test_seq.y,
                lstm_test_preds,
                persistence_rmse=pers_seq_rmse,
            )
            lstm_test_m_dict = lstm_test_m.to_dict()
            lstm_state = {k: v.cpu() for k, v in lstm_model.state_dict().items()}
            logger.info("Horizon h=%dh LSTM test_rmse=%.3f", h, lstm_test_m.rmse)
        del train_seq, val_seq, test_seq
        gc.collect()

        val_scores = {
            "persistence": pers_val_rmse,
            "seasonal_naive": seas_val_rmse,
            "ridge": ridge_val_rmse,
            "xgboost": xgb_val_rmse,
        }
        if lstm_state is not None:
            val_scores["lstm"] = lstm_val_rmse

        winner = min(val_scores, key=lambda k: val_scores[k])
        winners_by_horizon[str(h)] = winner

        horizon_entry: dict[str, dict[str, float | int | None]] = {
            "persistence": pers_test_m.to_dict(),
            "seasonal_naive": seas_test_m.to_dict(),
            "ridge": ridge_test_m.to_dict(),
            "xgboost": xgb_test_m.to_dict(),
        }
        if lstm_test_m_dict is not None:
            horizon_entry["lstm"] = lstm_test_m_dict

        metrics_by_horizon[str(h)] = horizon_entry

        # Store deployable artifact (prefer winning model for low-latency serving)
        deployable_models[h] = {
            "winner": winner,
            "xgb_model": xgb_model,
            "xgb_params": xgb_params,
            "ridge_model": ridge_model,
            "scaler": split.scaler,
            "lstm_state": lstm_state,
            "val_rmse": val_scores,
        }

        if h == 24 or plot_ts_24 is None:
            plot_ts_24 = split.test_df["ts_utc"]
            plot_y_true_24 = y_test
            if winner == "ridge":
                plot_y_pred_24 = ridge_test
            elif winner == "persistence":
                plot_y_pred_24 = pers_test
            elif winner == "seasonal_naive":
                plot_y_pred_24 = seas_test
            else:
                plot_y_pred_24 = xgb_test
            plot_best_name_24 = winner if winner != "lstm" else "xgboost"
            shap_xgb_model = xgb_model
            shap_x_val = x_test_raw

    assert plot_ts_24 is not None
    assert plot_y_true_24 is not None
    assert plot_y_pred_24 is not None
    assert shap_xgb_model is not None
    assert shap_x_val is not None

    saved_plots = generate_evaluation_plots(
        plots_dir=plots_dir,
        metrics_by_horizon=metrics_by_horizon,
        sample_ts=plot_ts_24,
        y_true_24=plot_y_true_24,
        y_pred_24=plot_y_pred_24,
        best_model_name_24=plot_best_name_24,
    )

    shap_drivers, shap_summary = generate_shap_summary(
        xgb_model=shap_xgb_model,
        x_sample=shap_x_val,
        feature_names=list(FEATURE_COLUMNS),
        output_path=plots_dir / "shap_beeswarm.png",
    )
    saved_plots.append("shap_beeswarm.png")

    metrics_payload: dict[str, Any] = {
        "model_version": model_version,
        "trained_at_utc": datetime.now(UTC).isoformat(),
        "horizons": list(horizons),
        "feature_count": len(FEATURE_COLUMNS),
        "station_count": int(stations_df.shape[0]),
        "dataset_rows": int(dataset.shape[0]),
        "split": "70/15/15 chronological (train/val/test)",
        "winners_by_horizon": winners_by_horizon,
        "metrics_by_horizon": metrics_by_horizon,
        "shap_top_drivers": shap_drivers,
        "shap_interpretation": shap_summary,
        "plots": saved_plots,
    }

    joblib.dump(
        {
            "model_version": model_version,
            "trained_at_utc": metrics_payload["trained_at_utc"],
            "feature_cols": list(FEATURE_COLUMNS),
            "horizons": list(horizons),
            "models": deployable_models,
        },
        artifacts_dir / "model.joblib",
        compress=3,
    )
    (artifacts_dir / "metrics.json").write_text(
        json.dumps(metrics_payload, indent=2), encoding="utf-8"
    )
    return metrics_payload


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint: `python -m airsense.ml.train --horizons 1 6 12 24 48`."""
    parser = argparse.ArgumentParser(description="Train AirSense multi-horizon PM2.5 models")
    parser.add_argument(
        "--horizons",
        type=int,
        nargs="+",
        default=list(DEFAULT_HORIZONS),
        help="Forecast horizons in hours.",
    )
    parser.add_argument("--trials", type=int, default=30, help="Optuna trials per horizon.")
    parser.add_argument("--epochs", type=int, default=6, help="LSTM training epochs.")
    args = parser.parse_args(argv)

    settings = get_settings()
    logging.basicConfig(
        level=getattr(logging, settings.log_level.upper(), logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    payload = run_training_pipeline(
        database_url=settings.database_url,
        artifacts_dir=DEFAULT_ARTIFACTS_DIR,
        horizons=tuple(args.horizons),
        model_version=settings.model_version,
        optuna_trials=args.trials,
        lstm_epochs=args.epochs,
    )
    print(json.dumps(payload["winners_by_horizon"], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
