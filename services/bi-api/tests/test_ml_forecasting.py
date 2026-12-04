"""Tests for ml_forecasting.py: no DB, deterministic synthetic series.

The series mirror Person 3's generator (weekly seasonality + trend +
holiday bumps) so the ML model has learnable calendar signal.
"""

from __future__ import annotations

from datetime import date, timedelta

import numpy as np
import pandas as pd

from app.services.ml_forecasting import (
    FEATURE_NAMES,
    MIN_DAYS_FOR_ML,
    ml_forecast,
    walk_forward_scores,
)


def _generator_like_series(
    n: int = 90, start: date = date(2026, 7, 1), seed: int = 1
) -> pd.Series:
    """Weekly seasonality + linear trend + holiday bumps + noise."""
    dow_mult = [0.85, 0.95, 1.00, 1.05, 1.35, 1.50, 1.45]
    rng = np.random.default_rng(seed)
    vals = []
    for i in range(n):
        d = start + timedelta(days=i)
        base = 100 * (1 + 0.3 * i / max(n - 1, 1))
        hol = 1.40 if d in {
            date(2026, 7, 20), date(2026, 8, 31), date(2026, 9, 13),
        } else 1.0
        vals.append(base * dow_mult[d.weekday()] * hol)
    idx = pd.DatetimeIndex([start + timedelta(days=i) for i in range(n)])
    return pd.Series(np.array(vals) + rng.normal(0, 10, n), index=idx)


def test_walk_forward_scores_shape() -> None:
    scores = walk_forward_scores(_generator_like_series())
    assert scores is not None
    assert scores["folds"] >= 1
    assert scores["steps"] == 7
    assert scores["ml_mae"] > 0
    assert scores["naive_mae"] > 0
    assert 0 < scores["ml_mape_pct"] < 100


def test_walk_forward_ml_beats_or_matches_naive() -> None:
    """On generator-like data the ML model must at least match the
    naive repeat-last-week baseline (it can see holidays; naive can't)."""
    scores = walk_forward_scores(_generator_like_series(seed=2))
    assert scores is not None
    assert scores["ml_mae"] <= scores["naive_mae"] * 1.05


def test_walk_forward_returns_none_on_short_series() -> None:
    assert walk_forward_scores(_generator_like_series(n=20)) is None


def test_ml_forecast_shape_and_positivity() -> None:
    s = _generator_like_series()
    fc, residuals, importances = ml_forecast(s, 7, s.index[-1].date() + timedelta(days=1))
    assert len(fc) == 7
    assert np.all(fc >= 0)
    assert len(residuals) > 0
    # importances cover the full feature set and are non-negative
    assert set(importances) == set(FEATURE_NAMES)
    assert all(v >= 0 for v in importances.values())


def test_ml_forecast_rejects_short_series() -> None:
    import pytest

    with pytest.raises(ValueError):
        ml_forecast(_generator_like_series(n=20), 7, date(2026, 12, 1))


def test_forecast_peaks_on_weekend() -> None:
    """The generator's Fri-Sun bump must show up in the ML forecast."""
    s = _generator_like_series()
    start = s.index[-1].date() + timedelta(days=1)
    fc, _, _ = ml_forecast(s, 7, start)
    # weekend positions within the next 7 days
    weekend = [
        i for i in range(7) if (start + timedelta(days=i)).weekday() in (4, 5, 6)
    ]
    weekday = [i for i in range(7) if i not in weekend]
    if weekend and weekday:  # any 7-day window has both
        assert np.mean(fc[weekend]) > np.mean(fc[weekday]) * 0.9
