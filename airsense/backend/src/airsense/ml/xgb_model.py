"""XGBoost multi-horizon regressor tuned with Optuna on validation RMSE only."""

from __future__ import annotations

from typing import Any

import numpy as np
import optuna
from numpy.typing import NDArray
from xgboost import XGBRegressor

optuna.logging.set_verbosity(optuna.logging.WARNING)


def train_xgb_optuna(
    x_train: NDArray[Any],
    y_train: NDArray[Any],
    x_val: NDArray[Any],
    y_val: NDArray[Any],
    n_trials: int = 30,
    seed: int = 42,
) -> tuple[XGBRegressor, dict[str, float | int], float]:
    """Tune XGBRegressor on validation split via Optuna and return best fitted model."""

    # During hyperparameter search, stride large training sets (>30k rows) 2x
    # so 30 Optuna trials complete quickly on CPU; final model refits on full x_train.
    if len(x_train) > 30_000:
        x_search = x_train[::2]
        y_search = y_train[::2]
    else:
        x_search = x_train
        y_search = y_train

    def objective(trial: optuna.Trial) -> float:
        params: dict[str, float | int] = {
            "n_estimators": trial.suggest_int("n_estimators", 80, 260),
            "max_depth": trial.suggest_int("max_depth", 3, 6),
            "learning_rate": trial.suggest_float("learning_rate", 0.02, 0.2, log=True),
            "subsample": trial.suggest_float("subsample", 0.65, 1.0),
            "colsample_bytree": trial.suggest_float("colsample_bytree", 0.6, 1.0),
            "min_child_weight": trial.suggest_int("min_child_weight", 1, 10),
            "reg_alpha": trial.suggest_float("reg_alpha", 1e-4, 5.0, log=True),
            "reg_lambda": trial.suggest_float("reg_lambda", 1e-2, 10.0, log=True),
        }
        model = XGBRegressor(
            **params,
            objective="reg:squarederror",
            tree_method="hist",
            max_bin=128,
            random_state=seed,
            n_jobs=2,
            early_stopping_rounds=20,
            eval_metric="rmse",
        )
        model.fit(x_search, y_search, eval_set=[(x_val, y_val)], verbose=False)
        preds = np.clip(model.predict(x_val), 0.0, None)
        return float(np.sqrt(np.mean((y_val - preds) ** 2)))

    sampler = optuna.samplers.TPESampler(seed=seed)
    study = optuna.create_study(direction="minimize", sampler=sampler)
    study.optimize(objective, n_trials=n_trials)

    best_params = dict(study.best_params)
    best_model = XGBRegressor(
        **best_params,
        objective="reg:squarederror",
        tree_method="hist",
        max_bin=128,
        random_state=seed,
        n_jobs=2,
        early_stopping_rounds=20,
        eval_metric="rmse",
    )
    best_model.fit(x_train, y_train, eval_set=[(x_val, y_val)], verbose=False)
    val_preds = np.clip(best_model.predict(x_val), 0.0, None)
    val_rmse = float(np.sqrt(np.mean((y_val - val_preds) ** 2)))
    return best_model, best_params, val_rmse
