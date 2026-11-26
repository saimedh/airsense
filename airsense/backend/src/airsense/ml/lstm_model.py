"""PyTorch 48-hour sequence LSTM forecaster."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
import torch
from numpy.typing import NDArray
from sklearn.preprocessing import StandardScaler
from torch import nn
from torch.utils.data import DataLoader, TensorDataset

SEQUENCE_WINDOW_H = 48


class LSTMForecaster(nn.Module):
    """LSTM encoder with linear PM2.5 regression head."""

    def __init__(self, input_dim: int, hidden_dim: int = 32, num_layers: int = 1) -> None:
        super().__init__()
        self.lstm = nn.LSTM(
            input_size=input_dim,
            hidden_size=hidden_dim,
            num_layers=num_layers,
            batch_first=True,
            dropout=0.15 if num_layers > 1 else 0.0,
        )
        self.head = nn.Sequential(
            nn.Linear(hidden_dim, 16),
            nn.ReLU(),
            nn.Linear(16, 1),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        out, _ = self.lstm(x)
        last_hidden = out[:, -1, :]
        pred: torch.Tensor = self.head(last_hidden).squeeze(-1)
        return pred


@dataclass
class SequenceBundle:
    """48-hour causal sequence windows aligned with target timestamps."""

    x_seq: NDArray[Any]
    y: NDArray[Any]
    ts_utc: NDArray[Any]


def build_causal_sequences(
    df: pd.DataFrame,
    feature_cols: list[str],
    target_col: str,
    scaler: StandardScaler,
    window: int = SEQUENCE_WINDOW_H,
    stride: int = 1,
) -> SequenceBundle:
    """Build (N, window, F) sequences strictly within each station and contiguous time."""
    work = df.dropna(subset=[*feature_cols, target_col]).copy()
    if work.empty:
        return SequenceBundle(
            x_seq=np.empty((0, window, len(feature_cols)), dtype=np.float32),
            y=np.empty((0,), dtype=np.float32),
            ts_utc=np.empty((0,), dtype=object),
        )

    station_col = "station_id" if "station_id" in work.columns else None
    groups = work.groupby(station_col) if station_col else [("default", work)]

    step = max(1, stride)
    x_chunks: list[NDArray[Any]] = []
    y_chunks: list[NDArray[Any]] = []
    ts_chunks: list[NDArray[Any]] = []

    for _, grp in groups:
        g = grp.sort_values("ts_utc").reset_index(drop=True)
        if len(g) < window:
            continue
        x_scaled = scaler.transform(g[feature_cols].to_numpy(dtype=float)).astype(np.float32)
        y_vals = g[target_col].to_numpy(dtype=np.float32)
        ts_vals = g["ts_utc"].to_numpy()

        # Sliding window view avoids copying intermediate slices until concatenation
        windows = np.lib.stride_tricks.sliding_window_view(x_scaled, window, axis=0)
        # sliding_window_view puts window axis at the end: (N, F, W) -> transpose to (N, W, F)
        windows = np.transpose(windows, (0, 2, 1))[::step]
        targets = y_vals[window - 1 :: step]
        stamps = ts_vals[window - 1 :: step]

        x_chunks.append(np.ascontiguousarray(windows, dtype=np.float32))
        y_chunks.append(targets)
        ts_chunks.append(stamps)

    if not x_chunks:
        return SequenceBundle(
            x_seq=np.empty((0, window, len(feature_cols)), dtype=np.float32),
            y=np.empty((0,), dtype=np.float32),
            ts_utc=np.empty((0,), dtype=object),
        )

    return SequenceBundle(
        x_seq=np.concatenate(x_chunks, axis=0),
        y=np.concatenate(y_chunks, axis=0),
        ts_utc=np.concatenate(ts_chunks, axis=0),
    )


def predict_lstm(
    model: LSTMForecaster,
    x_seq: NDArray[Any],
    batch_size: int = 1024,
) -> NDArray[Any]:
    """Run batched CPU inference on a sequence tensor to bound peak RAM."""
    if len(x_seq) == 0:
        return np.empty((0,), dtype=float)
    torch.set_num_threads(2)
    model.eval()
    preds_list: list[NDArray[Any]] = []
    with torch.no_grad():
        for start in range(0, len(x_seq), batch_size):
            batch = torch.from_numpy(x_seq[start : start + batch_size])
            batch_pred = torch.clamp(model(batch), min=0.0).numpy()
            preds_list.append(batch_pred)
    return np.asarray(np.concatenate(preds_list), dtype=float)


def train_lstm_forecaster(
    x_train_seq: NDArray[Any],
    y_train: NDArray[Any],
    x_val_seq: NDArray[Any],
    y_val: NDArray[Any],
    epochs: int = 8,
    batch_size: int = 512,
    lr: float = 1e-3,
    seed: int = 42,
) -> tuple[LSTMForecaster, float]:
    """Train LSTMForecaster with batched validation early stopping on RMSE."""
    torch.set_num_threads(2)
    torch.manual_seed(seed)
    device = torch.device("cpu")
    model = LSTMForecaster(input_dim=x_train_seq.shape[2]).to(device)
    optimizer = torch.optim.Adam(model.parameters(), lr=lr)
    loss_fn = nn.MSELoss()

    train_ds = TensorDataset(torch.from_numpy(x_train_seq), torch.from_numpy(y_train))
    train_loader = DataLoader(train_ds, batch_size=batch_size, shuffle=True)

    best_rmse = float("inf")
    best_state = {k: v.clone() for k, v in model.state_dict().items()}
    stale_epochs = 0

    for _ in range(epochs):
        model.train()
        for bx, by in train_loader:
            optimizer.zero_grad()
            pred = model(bx.to(device))
            loss = loss_fn(pred, by.to(device))
            loss.backward()
            optimizer.step()

        val_pred = predict_lstm(model, x_val_seq, batch_size=512)
        rmse = float(np.sqrt(np.mean((y_val - val_pred) ** 2)))
        if rmse < best_rmse - 1e-4:
            best_rmse = rmse
            best_state = {k: v.clone() for k, v in model.state_dict().items()}
            stale_epochs = 0
        else:
            stale_epochs += 1
            if stale_epochs >= 2:
                break

    model.load_state_dict(best_state)
    return model, best_rmse
