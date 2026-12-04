"""Tests for forecasting.py: 30 days of fixture history."""

from __future__ import annotations

from datetime import date

from app import demo_data as fx
from app.schemas.common import BIQueryParams
from app.services.forecasting import (
    FORECAST_DAYS_SHORT,
    MIN_DAYS_FOR_HW,
    forecast_products,
)
from tests.repositories_fixture import FixtureSalesRepository


def _daily_rows() -> list[dict]:
    repo = FixtureSalesRepository()
    return repo.get_daily_product_sales(
        BIQueryParams(date_from=fx.START_DATE, date_to=fx.ANCHOR_DATE)
    )


def test_forecast_covers_all_three_products() -> None:
    results = forecast_products(_daily_rows(), horizon=FORECAST_DAYS_SHORT)
    names = {r["product_name"] for r in results}
    assert names == {"Roti Canai", "Teh Tarik", "Maggi Goreng"}


def test_forecast_shape_and_bounds() -> None:
    results = forecast_products(_daily_rows(), horizon=FORECAST_DAYS_SHORT)
    for r in results:
        # 30 days of history: below the ML threshold, so statistical only
        assert r["method"] in ("holt_winters", "fallback")
        assert len(r["points"]) == FORECAST_DAYS_SHORT
        for p in r["points"]:
            assert p["lower"] <= p["quantity"] <= p["upper"]
            assert p["lower"] >= 0
        # validation is honestly None: too short to walk-forward validate
        assert r["validation"] is None


def test_30_day_history_uses_holt_winters() -> None:
    results = forecast_products(_daily_rows(), horizon=FORECAST_DAYS_SHORT)
    for r in results:
        assert r["method"] == "holt_winters"
        assert r["history_days"] >= MIN_DAYS_FOR_HW


def test_teh_tarik_trending_up() -> None:
    """The fixture gives teh tarik a +0.8%/day growth trend: it must be
    the only 'growing' product with a positive pct_change."""
    results = forecast_products(_daily_rows(), horizon=FORECAST_DAYS_SHORT)
    by_name = {r["product_name"]: r for r in results}
    assert by_name["Teh Tarik"]["trend"] == "growing"
    assert by_name["Teh Tarik"]["pct_change"] > 0
    assert by_name["Roti Canai"]["trend"] == "stable"
    assert by_name["Maggi Goreng"]["trend"] == "stable"


def test_insight_string_mentions_direction_and_level() -> None:
    results = forecast_products(_daily_rows(), horizon=FORECAST_DAYS_SHORT)
    teh = next(r for r in results if r["product_name"] == "Teh Tarik")
    text = teh["insight"]
    assert "Teh Tarik" in text
    assert "trending up" in text
    assert "/day" in text


def test_simulated_history_flag() -> None:
    """Only roti has a real row in the fixtures; other products are
    simulated-only, and their results must say so."""
    results = forecast_products(_daily_rows(), horizon=FORECAST_DAYS_SHORT)
    by_name = {r["product_name"]: r for r in results}
    assert by_name["Roti Canai"]["simulated_history"] is False
    assert by_name["Teh Tarik"]["simulated_history"] is True
    assert "simulated" in by_name["Teh Tarik"]["insight"]


def test_short_history_uses_fallback() -> None:
    """Slice the last 14 days -> below MIN_DAYS_FOR_HW -> fallback method."""
    rows = _daily_rows()
    cutoff = date(2026, 11, 20)
    short = [r for r in rows if r["day"] >= cutoff]
    results = forecast_products(short, horizon=FORECAST_DAYS_SHORT)
    assert results
    for r in results:
        assert r["method"] == "fallback"


def test_empty_input_returns_empty() -> None:
    assert forecast_products([], horizon=7) == []


def test_thirty_day_horizon() -> None:
    results = forecast_products(_daily_rows(), horizon=30)
    for r in results:
        assert len(r["points"]) == 30


def _long_history_rows(days: int = 90) -> list[dict]:
    """One product with generator-like patterns over `days` days, long
    enough for the ML model to enter the competition."""
    from datetime import timedelta

    dow_mult = [0.85, 0.95, 1.00, 1.05, 1.35, 1.50, 1.45]
    start = date(2026, 7, 1)
    rows = []
    import uuid

    pid = uuid.uuid5(uuid.NAMESPACE_DNS, "test-ml-product")
    for i in range(days):
        d = start + timedelta(days=i)
        hol = 1.40 if d in {
            date(2026, 7, 20), date(2026, 8, 31), date(2026, 9, 13),
        } else 1.0
        qty = int(round(100 * (1 + 0.3 * i / (days - 1)) * dow_mult[d.weekday()] * hol))
        rows.append(
            {
                "day": d,
                "product_id": pid,
                "product_name": "Test Product",
                "quantity": qty,
                "revenue": qty * 2.5,
                "cogs": qty * 1.0,
                "data_source": "simulated",
            }
        )
    return rows


def test_long_history_ml_competes_with_validation() -> None:
    """With >= MIN_DAYS_FOR_ML days the ML model enters; the response
    carries the walk-forward validation score whichever method wins."""
    results = forecast_products(_long_history_rows(), horizon=FORECAST_DAYS_SHORT)
    assert len(results) == 1
    r = results[0]
    assert r["method"] in ("ml_gbm", "holt_winters")
    assert r["validation"] is not None
    assert r["validation"]["folds"] >= 1
    assert "selected" in r["validation"]
    if r["method"] == "ml_gbm":
        assert r["validation"]["selected"] == "ml_gbm"
        assert r["feature_importances"]
    else:
        assert r["validation"]["selected"] == "statistical"
