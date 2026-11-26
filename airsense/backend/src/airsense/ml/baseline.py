"""Baseline and linear forecasting models (Persistence, Seasonal Naive, Ridge)."""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from numpy.typing import NDArray
from sklearn.linear_model import Ridge


def predict_persistence(df: pd.DataFrame) -> NDArray[Any]:
    """Forecast y(t+h) = pm25(t)."""
    return df["pm25_t"].to_numpy(dtype=float)


def predict_seasonal_naive(df: pd.DataFrame, horizon_h: int) -> NDArray[Any]:
    """Forecast y(t+h) = pm25(t+h-24) (or t+h-48 when h > 24)."""
    col = f"seasonal_naive_h{horizon_h}"
    if col in df.columns:
        return df[col].to_numpy(dtype=float)
    return df["pm25_lag_24"].to_numpy(dtype=float)


def train_ridge_model(
    x_train_scaled: NDArray[Any],
    y_train: NDArray[Any],
    x_val_scaled: NDArray[Any],
    y_val: NDArray[Any],
) -> tuple[Ridge, float]:
    """Train Ridge regression selecting best alpha on validation RMSE."""
    best_model: Ridge | None = None
    best_rmse = float("inf")
    for alpha in (0.1, 1.0, 10.0, 100.0):
        model = Ridge(alpha=alpha, random_state=42)
        model.fit(x_train_scaled, y_train)
        preds = np.clip(model.predict(x_val_scaled), 0.0, None)
        rmse = float(np.sqrt(np.mean((y_val - preds) ** 2)))
        if rmse < best_rmse:
            best_rmse = rmse
            best_model = model
    assert best_model is not None
    return best_model, best_rmse
