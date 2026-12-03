"""Tests for forecasting.py: 30 days of fixture history."""

from __future__ import annotations

from datetime import date

from app.schemas.common import BIQueryParams
from app.services.forecasting import (
    FORECAST_DAYS_SHORT,
    MIN_DAYS_FOR_HW,
    forecast_products,
)
from tests.fixtures import fixture_data as fx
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
        assert r["method"] in ("holt_winters", "fallback")
        assert len(r["points"]) == FORECAST_DAYS_SHORT
        for p in r["points"]:
            assert p["lower"] <= p["quantity"] <= p["upper"]
            assert p["lower"] >= 0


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
