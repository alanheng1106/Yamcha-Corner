"""Per-product sales forecasting (Tier 1, spec a).

Holt-Winters (additive trend + additive weekly seasonality) when the history
is long enough (>= MIN_DAYS_FOR_HW); otherwise a fallback of moving average
+ linear regression with multiplicative day-of-week factors.

Since the ML upgrade: when history >= MIN_DAYS_FOR_ML, a gradient-boosted
model (app.services.ml_forecasting) competes with the statistical baseline.
Walk-forward validation on the series tail picks the winner per product —
the ML model serves the forecast only when it beats the naive baseline
out-of-sample, and every response reports which method ran and its
validation score. Never hide which model ran.

Pure functions: pandas DataFrames in, plain dicts out. No HTTP, no DB.

Every product's result carries:
- forecast points (day, quantity, lower, upper) for 7 and 30 days
- method used ("ml_gbm" | "holt_winters" | "fallback") — never hide which model ran
- trend direction (growing/declining/stable) and % change vs previous
  equivalent period
- a one-line insight string; if the history is mostly simulated data the
  insight says so (never present simulated as real).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

import numpy as np
import pandas as pd
from statsmodels.tsa.holtwinters import ExponentialSmoothing

from app.services.ml_forecasting import (
    MIN_DAYS_FOR_ML,
    ml_forecast,
    walk_forward_scores,
)

FORECAST_DAYS_SHORT = 7
FORECAST_DAYS_LONG = 30
MIN_DAYS_FOR_HW = 28  # 4 full weekly cycles
TREND_STABLE_PCT = 3.0  # % change below this magnitude counts as stable

Z = 1.96  # ~95% interval


@dataclass(slots=True)
class ProductForecast:
    product_id: Any
    product_name: str
    method: str
    points: list[dict[str, Any]] = field(default_factory=list)
    trend: str = "stable"
    pct_change: float = 0.0
    prev_period_avg: float = 0.0
    next_period_avg: float = 0.0
    insight: str = ""
    history_days: int = 0
    simulated_history: bool = True
    # Walk-forward out-of-sample score of the chosen method (None when
    # the series is too short to validate honestly).
    validation: dict[str, Any] | None = None
    # Top features driving an ML forecast (empty for statistical).
    feature_importances: dict[str, float] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "product_id": str(self.product_id),
            "product_name": self.product_name,
            "method": self.method,
            "trend": self.trend,
            "pct_change": round(self.pct_change, 1),
            "prev_period_avg": round(self.prev_period_avg, 1),
            "next_period_avg": round(self.next_period_avg, 1),
            "insight": self.insight,
            "history_days": self.history_days,
            "simulated_history": self.simulated_history,
            "validation": self.validation,
            "feature_importances": self.feature_importances,
            "points": self.points,
        }


def _fill_days(df: pd.DataFrame) -> pd.DataFrame:
    """Reindex to a contiguous daily range, zero-filling missing days."""
    if df.empty:
        return df
    full = pd.date_range(df.index.min(), df.index.max(), freq="D")
    return df.reindex(full).fillna(0)


def _fallback_forecast(
    series: pd.Series, horizon: int, start: date
) -> tuple[np.ndarray, np.ndarray]:
    """Moving average + linear regression trend + day-of-week factors.

    Returns (forecast values, residuals) so the caller can build bounds.
    """
    values = series.to_numpy(dtype=float)
    n = len(values)

    # Linear regression on day index for the trend.
    x = np.arange(n, dtype=float)
    slope, intercept = np.polyfit(x, values, 1)

    # Deseasonalise: day-of-week factors from the observed values vs trend.
    dow_factors = np.ones(7)
    detrended = values - (intercept + slope * x)
    dow_idx = series.index.day_of_week.to_numpy()
    for d in range(7):
        mask = dow_idx == d
        if mask.sum() >= 1 and abs(intercept + slope * x[mask].mean()) > 1e-9:
            dow_factors[d] = 1.0 + detrended[mask].mean() / (
                intercept + slope * x[mask].mean()
            )
        dow_factors[d] = max(0.3, min(2.0, dow_factors[d]))

    # Moving-average blend keeps recent level in play.
    window = min(7, n)
    ma_level = values[-window:].mean()

    out = np.zeros(horizon)
    future_dow = [(start + timedelta(days=i)).weekday() for i in range(horizon)]
    for i in range(horizon):
        trend_val = intercept + slope * (n + i)
        level = 0.5 * trend_val + 0.5 * ma_level
        out[i] = max(0.0, level * dow_factors[future_dow[i]])

    residuals = values - (intercept + slope * x)
    return out, residuals


def _hw_forecast(series: pd.Series, horizon: int) -> tuple[np.ndarray, np.ndarray]:
    """Holt-Winters additive trend + weekly seasonality; returns
    (forecast, fitted residuals)."""
    model = ExponentialSmoothing(
        series.to_numpy(dtype=float),
        trend="add",
        seasonal="add",
        seasonal_periods=7,
        initialization_method="estimated",
    ).fit(optimized=True, use_brute=False)
    fc = np.asarray(model.forecast(horizon), dtype=float)
    fc = np.maximum(fc, 0.0)
    residuals = series.to_numpy(dtype=float) - np.asarray(model.fittedvalues)
    return fc, residuals


def _trend_and_pct(
    series: pd.Series, forecast: np.ndarray, horizon: int
) -> tuple[str, float, float, float]:
    """Trend direction + % change: forecast mean for the next horizon vs the
    mean of the previous equivalent-length period."""
    values = series.to_numpy(dtype=float)
    if horizon >= len(values):
        prev = values.mean()
    else:
        prev = values[-horizon:].mean()
    nxt = float(forecast[:horizon].mean())
    pct = 0.0 if prev == 0 else (nxt - prev) / prev * 100.0
    if pct > TREND_STABLE_PCT:
        direction = "growing"
    elif pct < -TREND_STABLE_PCT:
        direction = "declining"
    else:
        direction = "stable"
    return direction, pct, float(prev), nxt


def _insight(
    name: str,
    direction: str,
    pct: float,
    next_avg: float,
    horizon: int,
    simulated: bool,
) -> str:
    unit = "units/day"
    basis = (
        "based on simulated history" if simulated else "based on your recorded sales"
    )
    arrow = {
        "growing": "trending up",
        "declining": "trending down",
        "stable": "holding steady",
    }[direction]
    pct_txt = f" {abs(pct):.0f}%" if direction != "stable" else ""
    period = f"next {horizon} days" if horizon != 7 else "next week"
    return f"{name} is {arrow}{pct_txt}; expect about {next_avg:.0f} {unit} over the {period} ({basis})."


def forecast_products(
    daily_rows: list[dict[str, Any]],
    horizon: int = FORECAST_DAYS_SHORT,
    start: date | None = None,
) -> list[dict[str, Any]]:
    """Forecast each product's daily quantity for `horizon` days.

    daily_rows: rows from the daily sales repository (day, product_id,
    product_name, quantity, data_source). Real + simulated rows are summed
    into one series (synthetic base, real layered on top, per the design);
    simulated_history flags whether the series contained any real rows.
    """
    if not daily_rows:
        return []
    df = pd.DataFrame(daily_rows)
    df["day"] = pd.to_datetime(df["day"])

    # Collapse (day, product) across data_source layers; remember whether
    # each product contributed any real rows.
    daily = (
        df.groupby(["product_id", "product_name", df["day"].dt.date])["quantity"]
        .sum()
        .reset_index()
    )
    real_products = set(df.loc[df["data_source"] == "real", "product_id"])

    if start is None:
        start = daily["day"].max() + timedelta(days=1)

    results: list[dict[str, Any]] = []
    for (pid, pname), group in daily.groupby(["product_id", "product_name"]):
        series = (
            group.set_index(pd.to_datetime(group["day"]))["quantity"]
            .astype(float)
            .sort_index()
        )
        series = _fill_days(series)
        n_days = len(series)
        if n_days == 0:
            continue

        has_real = pid in real_products
        simulated = not has_real

        if n_days >= MIN_DAYS_FOR_HW:
            method = "holt_winters"
            try:
                fc, residuals = _hw_forecast(series, horizon)
            except Exception:  # noqa: BLE001 — degrade to fallback on any
                # numerical failure from statsmodels; the spec requires a
                # forecast in every response, never an error.
                method = "fallback"
                fc, residuals = _fallback_forecast(series, horizon, start)
        else:
            method = "fallback"
            fc, residuals = _fallback_forecast(series, horizon, start)

        # ML upgrade: with enough history, a gradient-boosted model
        # competes for this product. It serves the forecast only when its
        # walk-forward validation beats the naive baseline (repeat-last-
        # week) — honest out-of-sample selection, never ML-for-ML's-sake.
        validation: dict[str, Any] | None = None
        importances: dict[str, float] = {}
        if n_days >= MIN_DAYS_FOR_ML:
            try:
                validation = walk_forward_scores(series)
                if validation is not None and validation["ml_mae"] < validation["naive_mae"]:
                    fc, residuals, importances = ml_forecast(series, horizon, start)
                    method = "ml_gbm"
                    validation["selected"] = "ml_gbm"
                elif validation is not None:
                    validation["selected"] = "statistical"
            except Exception:  # noqa: BLE001 — ML must never break the
                # endpoint; a statistical forecast always answers.
                validation = None

        resid_std = float(np.std(residuals)) if len(residuals) else 0.0
        direction, pct, prev, nxt = _trend_and_pct(series, fc, horizon)

        points = [
            {
                "day": (start + timedelta(days=i)).isoformat(),
                "quantity": round(float(q), 1),
                "lower": round(max(0.0, float(q) - Z * resid_std), 1),
                "upper": round(float(q) + Z * resid_std, 1),
            }
            for i, q in enumerate(fc)
        ]

        pf = ProductForecast(
            product_id=pid,
            product_name=str(pname),
            method=method,
            points=points,
            trend=direction,
            pct_change=pct,
            prev_period_avg=prev,
            next_period_avg=nxt,
            insight=_insight(str(pname), direction, pct, nxt, horizon, simulated),
            history_days=n_days,
            simulated_history=simulated,
            validation=validation,
            feature_importances=importances,
        )
        results.append(pf.to_dict())

    results.sort(key=lambda r: (-r["next_period_avg"], r["product_name"]))
    return results
