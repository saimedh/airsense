"""Evaluation metrics (RMSE, MAE, R2, % gain, CPCB accuracy, spike skill) and plots."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import matplotlib
import numpy as np
import pandas as pd
from numpy.typing import NDArray
from sklearn.metrics import mean_absolute_error, r2_score, root_mean_squared_error

from airsense.features.aqi import pm25_to_cpcb_aqi

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402


@dataclass(frozen=True)
class HorizonMetrics:
    """Comprehensive evaluation metrics for one model at one horizon."""

    rmse: float
    mae: float
    r2: float
    gain_vs_persistence_pct: float
    cpcb_category_accuracy: float
    spike_day_rmse: float | None
    spike_day_mae: float | None
    spike_day_count: int
    n_samples: int

    def to_dict(self) -> dict[str, float | int | None]:
        """Serialize metrics to plain dictionary."""
        return asdict(self)


def compute_metrics(
    y_true: NDArray[Any],
    y_pred: NDArray[Any],
    persistence_rmse: float | None = None,
) -> HorizonMetrics:
    """Compute regression, CPCB category accuracy, and PM2.5 > 90 spike skill."""
    yt = np.clip(np.asarray(y_true, dtype=float), 0.0, None)
    yp = np.clip(np.asarray(y_pred, dtype=float), 0.0, None)

    rmse = float(root_mean_squared_error(yt, yp))
    mae = float(mean_absolute_error(yt, yp))
    r2 = float(r2_score(yt, yp)) if len(yt) > 1 and np.std(yt) > 1e-9 else 0.0

    if persistence_rmse is None or persistence_rmse <= 0:
        gain = 0.0
    else:
        gain = float(((persistence_rmse - rmse) / persistence_rmse) * 100.0)

    cat_matches = sum(
        1
        for a, b in zip(yt, yp, strict=True)
        if pm25_to_cpcb_aqi(float(a)).category == pm25_to_cpcb_aqi(float(b)).category
    )
    cat_acc = float(cat_matches / len(yt)) if len(yt) > 0 else 0.0

    spike_mask = yt > 90.0
    spike_count = int(spike_mask.sum())
    if spike_count > 0:
        spike_rmse = float(root_mean_squared_error(yt[spike_mask], yp[spike_mask]))
        spike_mae = float(mean_absolute_error(yt[spike_mask], yp[spike_mask]))
    else:
        spike_rmse = None
        spike_mae = None

    return HorizonMetrics(
        rmse=round(rmse, 3),
        mae=round(mae, 3),
        r2=round(r2, 4),
        gain_vs_persistence_pct=round(gain, 2),
        cpcb_category_accuracy=round(cat_acc, 4),
        spike_day_rmse=round(spike_rmse, 3) if spike_rmse is not None else None,
        spike_day_mae=round(spike_mae, 3) if spike_mae is not None else None,
        spike_day_count=spike_count,
        n_samples=len(yt),
    )


def generate_evaluation_plots(
    plots_dir: Path,
    metrics_by_horizon: dict[str, dict[str, dict[str, float | int | None]]],
    sample_ts: pd.Series,
    y_true_24: NDArray[Any],
    y_pred_24: NDArray[Any],
    best_model_name_24: str,
) -> list[str]:
    """Generate the 4 required diagnostic plots and return saved file names."""
    plots_dir.mkdir(parents=True, exist_ok=True)
    saved: list[str] = []

    # 1. RMSE vs horizon
    fig, ax = plt.subplots(figsize=(8, 4.5), dpi=150)
    horizons = sorted(int(h) for h in metrics_by_horizon)
    model_names = ["persistence", "seasonal_naive", "ridge", "xgboost", "lstm"]
    for m_name in model_names:
        valid_pts: list[tuple[int, float]] = []
        for h in horizons:
            val = metrics_by_horizon[str(h)].get(m_name, {}).get("rmse")
            if val is not None:
                valid_pts.append((h, float(val)))
        if valid_pts:
            ax.plot(
                [pt[0] for pt in valid_pts],
                [pt[1] for pt in valid_pts],
                marker="o",
                linewidth=2,
                label=m_name.upper(),
            )
    ax.set_title("Hyderabad PM2.5 Forecast RMSE Across Horizons (Test Split)")
    ax.set_xlabel("Forecast Horizon (hours)")
    ax.set_ylabel("RMSE (µg/m³)")
    ax.set_xticks(horizons)
    ax.grid(True, alpha=0.3)
    ax.legend(frameon=False)
    fig.tight_layout()
    p1 = plots_dir / "rmse_vs_horizon.png"
    fig.savefig(p1)
    plt.close(fig)
    saved.append(p1.name)

    # 2. Predicted vs Actual 1 week (168 hours) at h=24
    n_week = min(168, len(y_true_24))
    fig, ax = plt.subplots(figsize=(10, 4.2), dpi=150)
    ts_week = pd.to_datetime(sample_ts).iloc[-n_week:]
    ax.plot(ts_week, y_true_24[-n_week:], label="Actual PM2.5", color="#0F172A", linewidth=1.8)
    ax.plot(
        ts_week,
        y_pred_24[-n_week:],
        label=f"{best_model_name_24.upper()} (24h)",
        color="#0F766E",
        linewidth=1.8,
        linestyle="--",
    )
    ax.set_title("1-Week Test Window: Predicted vs Actual PM2.5 (24h Horizon)")
    ax.set_ylabel("PM2.5 (µg/m³)")
    ax.grid(True, alpha=0.3)
    ax.legend(frameon=False)
    fig.autofmt_xdate()
    fig.tight_layout()
    p2 = plots_dir / "pred_vs_actual_1w.png"
    fig.savefig(p2)
    plt.close(fig)
    saved.append(p2.name)

    # 3. Scatter plot
    fig, ax = plt.subplots(figsize=(5.5, 5.5), dpi=150)
    ax.scatter(y_true_24, y_pred_24, alpha=0.35, s=14, color="#0F766E", edgecolors="none")
    max_val = float(max(np.max(y_true_24), np.max(y_pred_24), 100.0))
    ax.plot([0, max_val], [0, max_val], color="#DC2626", linestyle="--", linewidth=1.5)
    ax.set_title(f"24h Horizon Scatter ({best_model_name_24.upper()})")
    ax.set_xlabel("Actual PM2.5 (µg/m³)")
    ax.set_ylabel("Predicted PM2.5 (µg/m³)")
    ax.grid(True, alpha=0.3)
    fig.tight_layout()
    p3 = plots_dir / "scatter.png"
    fig.savefig(p3)
    plt.close(fig)
    saved.append(p3.name)

    # 4. Residuals by IST hour of day
    ts_ist = pd.to_datetime(sample_ts, utc=True).dt.tz_convert("Asia/Kolkata")
    residuals = y_pred_24 - y_true_24
    res_df = pd.DataFrame({"hour": ts_ist.dt.hour.to_numpy(), "residual": residuals})
    hourly_means = res_df.groupby("hour")["residual"].mean()
    hourly_stds = res_df.groupby("hour")["residual"].std().fillna(0.0)
    fig, ax = plt.subplots(figsize=(9, 4.2), dpi=150)
    ax.errorbar(
        hourly_means.index.to_numpy(dtype=float),
        hourly_means.to_numpy(dtype=float),
        yerr=hourly_stds.to_numpy(dtype=float),
        fmt="o-",
        color="#0F766E",
        ecolor="#94A3B8",
        capsize=3,
    )
    ax.axhline(0.0, color="#0F172A", linestyle="--", linewidth=1)
    ax.set_title("24h Forecast Residuals (Pred - Actual) by IST Hour")
    ax.set_xlabel("Hour of Day (IST)")
    ax.set_ylabel("Residual (µg/m³)")
    ax.set_xticks(range(0, 24, 2))
    ax.grid(True, alpha=0.3)
    fig.tight_layout()
    p4 = plots_dir / "residuals_by_hour.png"
    fig.savefig(p4)
    plt.close(fig)
    saved.append(p4.name)

    return saved
