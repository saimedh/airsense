"""SHAP feature attribution plot and natural-language interpretation."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import matplotlib
import numpy as np
import shap
from numpy.typing import NDArray

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402


def generate_shap_summary(
    xgb_model: Any,
    x_sample: NDArray[Any],
    feature_names: list[str],
    output_path: Path,
    max_samples: int = 400,
) -> tuple[list[dict[str, float | str]], str]:
    """Compute SHAP values for XGBoost, save beeswarm plot, and return top drivers + summary."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    if len(x_sample) > max_samples:
        rng = np.random.default_rng(42)
        idx = rng.choice(len(x_sample), size=max_samples, replace=False)
        x_eval = x_sample[idx]
    else:
        x_eval = x_sample

    explainer = shap.TreeExplainer(xgb_model)
    shap_values = explainer.shap_values(x_eval)

    plt.figure(figsize=(8.5, 5.2), dpi=150)
    shap.summary_plot(
        shap_values,
        x_eval,
        feature_names=feature_names,
        max_display=12,
        show=False,
    )
    plt.title("SHAP Feature Attribution (24h PM2.5 Forecast)")
    plt.tight_layout()
    plt.savefig(output_path, bbox_inches="tight")
    plt.close()

    mean_abs = np.mean(np.abs(shap_values), axis=0)
    ranked_idx = np.argsort(mean_abs)[::-1][:6]
    top_features: list[dict[str, float | str]] = [
        {"feature": feature_names[int(i)], "mean_abs_shap": round(float(mean_abs[int(i)]), 3)}
        for i in ranked_idx
    ]
    top_names = ", ".join(str(item["feature"]) for item in top_features[:4])
    interpretation = (
        f"Top global drivers of 24h PM2.5 predictions are {top_names}. "
        "Recent observed PM2.5 persistence and 24-hour diurnal averages anchor the baseline level, "
        "while boundary-layer meteorology (wind speed, humidity, temperature) and IST hour-of-day "
        "cyclical encoding modulate overnight accumulation and daytime dispersion."
    )
    return top_features, interpretation
