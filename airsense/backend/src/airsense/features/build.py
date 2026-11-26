"""Causal hourly feature engineering and chronological train/val/test splitting."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
from numpy.typing import NDArray
from sklearn.preprocessing import StandardScaler

from airsense.features.calendar import add_calendar_features

PM25_LAGS: tuple[int, ...] = (1, 3, 6, 12, 24, 48)
AUX_POLLUTANT_LAGS: tuple[int, ...] = (1, 6, 24)
DEFAULT_HORIZONS: tuple[int, ...] = (1, 6, 12, 24, 48)

FEATURE_COLUMNS: tuple[str, ...] = (
    "pm25_t",
    "pm25_lag_1",
    "pm25_lag_3",
    "pm25_lag_6",
    "pm25_lag_12",
    "pm25_lag_24",
    "pm25_lag_48",
    "pm25_roll_mean_6",
    "pm25_roll_mean_24",
    "pm25_roll_std_24",
    "pm10_t",
    "pm10_lag_1",
    "pm10_lag_6",
    "pm10_lag_24",
    "no2_t",
    "no2_lag_1",
    "no2_lag_6",
    "no2_lag_24",
    "o3_t",
    "o3_lag_1",
    "o3_lag_6",
    "o3_lag_24",
    "temp",
    "rh",
    "wind_spd",
    "wind_dir_sin",
    "wind_dir_cos",
    "pressure",
    "precip",
    "hour_sin",
    "hour_cos",
    "dow",
    "month",
    "is_weekend",
    "is_diwali_window",
)


@dataclass
class TimeSplitData:
    """Chronological 70/15/15 split with train-only StandardScaler."""

    train_df: pd.DataFrame
    val_df: pd.DataFrame
    test_df: pd.DataFrame
    feature_cols: list[str]
    scaler: StandardScaler
    x_train_scaled: NDArray[Any]
    x_val_scaled: NDArray[Any]
    x_test_scaled: NDArray[Any]


def build_station_features(
    readings_df: pd.DataFrame,
    weather_df: pd.DataFrame,
    horizons: tuple[int, ...] = DEFAULT_HORIZONS,
    include_targets: bool = True,
) -> pd.DataFrame:
    """Build strictly causal hourly features (<= t) for a single station.

    All lag, rolling, pollutant, weather, and calendar features at timestamp `t`
    use data at or before `t` only. Targets `y_h{h}` equal `pm25(t + h)`.
    """
    if readings_df.empty:
        return pd.DataFrame()

    r = readings_df.copy()
    r["ts_utc"] = pd.to_datetime(r["ts_utc"], utc=True).dt.floor("h")
    r = r.drop_duplicates(subset=["ts_utc"], keep="last").sort_values("ts_utc")

    full_idx = pd.date_range(r["ts_utc"].min(), r["ts_utc"].max(), freq="1h", tz="UTC")
    r = r.set_index("ts_utc").reindex(full_idx)
    r.index.name = "ts_utc"

    if "station_id" in readings_df.columns:
        sid = str(readings_df["station_id"].dropna().iloc[0])
        r["station_id"] = sid

    if not weather_df.empty:
        w = weather_df.copy()
        w["ts_utc"] = pd.to_datetime(w["ts_utc"], utc=True).dt.floor("h")
        w = w.drop_duplicates(subset=["ts_utc"], keep="last").set_index("ts_utc")
        weather_cols = ["temp", "rh", "wind_spd", "wind_dir", "pressure", "precip"]
        for col in weather_cols:
            if col not in w.columns:
                w[col] = np.nan
        r = r.join(w[weather_cols], how="left")
    else:
        for col in ["temp", "rh", "wind_spd", "wind_dir", "pressure", "precip"]:
            r[col] = np.nan

    out = pd.DataFrame(index=r.index)
    if "station_id" in r.columns:
        out["station_id"] = r["station_id"]
    out["ts_utc"] = r.index

    # Strictly causal PM2.5 features (<= t)
    pm25 = pd.to_numeric(r["pm25"], errors="coerce")
    out["pm25_t"] = pm25
    for lag in PM25_LAGS:
        out[f"pm25_lag_{lag}"] = pm25.shift(lag)

    out["pm25_roll_mean_6"] = pm25.rolling(window=6, min_periods=1).mean()
    out["pm25_roll_mean_24"] = pm25.rolling(window=24, min_periods=1).mean()
    out["pm25_roll_std_24"] = pm25.rolling(window=24, min_periods=2).std().fillna(0.0)

    # Lagged auxiliary pollutants (<= t)
    for pol in ("pm10", "no2", "o3"):
        s = pd.to_numeric(r[pol], errors="coerce")
        out[f"{pol}_t"] = s
        for lag in AUX_POLLUTANT_LAGS:
            out[f"{pol}_lag_{lag}"] = s.shift(lag)

    # Weather at t + wind direction circular encoding
    out["temp"] = pd.to_numeric(r["temp"], errors="coerce")
    out["rh"] = pd.to_numeric(r["rh"], errors="coerce")
    out["wind_spd"] = pd.to_numeric(r["wind_spd"], errors="coerce")
    wind_rad = np.deg2rad(pd.to_numeric(r["wind_dir"], errors="coerce").fillna(0.0))
    out["wind_dir_sin"] = np.sin(wind_rad)
    out["wind_dir_cos"] = np.cos(wind_rad)
    out["pressure"] = pd.to_numeric(r["pressure"], errors="coerce")
    out["precip"] = pd.to_numeric(r["precip"], errors="coerce").fillna(0.0)

    cal_df = add_calendar_features(out["ts_utc"])
    for col in cal_df.columns:
        out[col] = cal_df[col]

    if include_targets:
        for h in horizons:
            out[f"y_h{h}"] = pm25.shift(-h)
            out[f"seasonal_naive_h{h}"] = pm25.shift(24 - h) if h <= 24 else pm25.shift(48 - h)

    return out.reset_index(drop=True)


def build_multi_station_dataset(
    readings_df: pd.DataFrame,
    weather_df: pd.DataFrame,
    stations_df: pd.DataFrame,
    horizons: tuple[int, ...] = DEFAULT_HORIZONS,
) -> pd.DataFrame:
    """Build combined causal feature dataset across all stations matched to nearest weather."""
    frames: list[pd.DataFrame] = []
    for st in stations_df.to_dict(orient="records"):
        sid = str(st["id"])
        st_readings = readings_df[readings_df["station_id"] == sid]
        if st_readings.empty:
            continue
        lat_r = round(float(st["lat"]), 4)
        lon_r = round(float(st["lon"]), 4)
        st_weather = weather_df[
            (weather_df["lat"].round(4) == lat_r) & (weather_df["lon"].round(4) == lon_r)
        ]
        if st_weather.empty and not weather_df.empty:
            # Fallback to nearest available weather grid point
            coords = weather_df[["lat", "lon"]].drop_duplicates().copy()
            coords["dist"] = (coords["lat"] - lat_r) ** 2 + (coords["lon"] - lon_r) ** 2
            nearest = coords.sort_values("dist").iloc[0]
            st_weather = weather_df[
                (weather_df["lat"] == nearest["lat"]) & (weather_df["lon"] == nearest["lon"])
            ]
        feat = build_station_features(st_readings, st_weather, horizons=horizons)
        if not feat.empty:
            frames.append(feat)

    if not frames:
        return pd.DataFrame()

    combined = pd.concat(frames, ignore_index=True)
    return combined.sort_values(["ts_utc", "station_id"]).reset_index(drop=True)


def chronological_split_and_scale(
    df: pd.DataFrame,
    target_col: str,
    train_frac: float = 0.70,
    val_frac: float = 0.15,
) -> TimeSplitData:
    """Split dataset strictly chronologically (70/15/15) and fit scaler on train only."""
    if not math.isclose(train_frac + val_frac, 0.85, rel_tol=1e-6) and train_frac + val_frac >= 1.0:
        raise ValueError("train_frac + val_frac must be < 1.0")

    feature_cols = list(FEATURE_COLUMNS)
    required = [*feature_cols, target_col]
    clean = df.dropna(subset=required).sort_values("ts_utc").reset_index(drop=True)
    if len(clean) < 20:
        raise ValueError(f"Insufficient valid rows ({len(clean)}) for target {target_col}.")

    unique_ts = np.sort(clean["ts_utc"].unique())
    n_ts = len(unique_ts)
    train_end_ts = unique_ts[max(1, int(n_ts * train_frac)) - 1]
    val_end_ts = unique_ts[max(2, int(n_ts * (train_frac + val_frac))) - 1]

    train_df = clean[clean["ts_utc"] <= train_end_ts].reset_index(drop=True)
    val_df = clean[(clean["ts_utc"] > train_end_ts) & (clean["ts_utc"] <= val_end_ts)].reset_index(
        drop=True
    )
    test_df = clean[clean["ts_utc"] > val_end_ts].reset_index(drop=True)

    scaler = StandardScaler()
    x_train_scaled = scaler.fit_transform(train_df[feature_cols].to_numpy(dtype=float))
    x_val_scaled = scaler.transform(val_df[feature_cols].to_numpy(dtype=float))
    x_test_scaled = scaler.transform(test_df[feature_cols].to_numpy(dtype=float))

    return TimeSplitData(
        train_df=train_df,
        val_df=val_df,
        test_df=test_df,
        feature_cols=feature_cols,
        scaler=scaler,
        x_train_scaled=x_train_scaled,
        x_val_scaled=x_val_scaled,
        x_test_scaled=x_test_scaled,
    )
