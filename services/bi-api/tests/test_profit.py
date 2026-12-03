"""Tests for profit.py: totals, period breakdowns, and 30-day prediction
against hand-computable fixture numbers."""

from __future__ import annotations

from decimal import Decimal

from app.schemas.common import BIQueryParams
from app.services.profit import predict_profit, profit_summary
from tests.fixtures import fixture_data as fx
from tests.repositories_fixture import (
    FixtureExpensesRepository,
    FixtureSalesRepository,
)


def _daily_rows() -> list[dict]:
    repo = FixtureSalesRepository()
    return repo.get_daily_product_sales(
        BIQueryParams(date_from=fx.START_DATE, date_to=fx.ANCHOR_DATE)
    )


def _expense_rows() -> list[dict]:
    repo = FixtureExpensesRepository()
    return repo.get_expenses(
        BIQueryParams(date_from=fx.START_DATE, date_to=fx.ANCHOR_DATE)
    )


def _expected_revenue_cogs() -> tuple[Decimal, Decimal]:
    """Hand-compute totals straight from the fixture transactions."""
    revenue = Decimal(0)
    cogs = Decimal(0)
    for t in fx.TRANSACTIONS:
        for item in t["items"]:
            revenue += item["quantity"] * item["unit_price"]
            cogs += item["quantity"] * item["unit_cost"]
    return revenue, cogs


def test_totals_match_fixture_arithmetic() -> None:
    summary = profit_summary(_daily_rows(), _expense_rows())
    exp_revenue, exp_cogs = _expected_revenue_cogs()
    assert Decimal(str(summary["totals"]["revenue"])) == exp_revenue
    assert Decimal(str(summary["totals"]["cogs"])) == exp_cogs
    # Expenses: rent 3500 + salary 9000 + utilities 1200 = 13700
    assert summary["totals"]["operating_expenses"] == 13700.00
    assert summary["totals"]["gross_profit"] == round(float(exp_revenue - exp_cogs), 2)
    assert summary["totals"]["net_profit"] == round(
        float(exp_revenue - exp_cogs) - 13700.00, 2
    )


def test_daily_periods_sum_to_totals() -> None:
    summary = profit_summary(_daily_rows(), _expense_rows())
    daily = summary["periods"]["daily"]
    assert len(daily) == fx.DAYS
    for key in ("revenue", "cogs", "gross_profit", "operating_expenses", "net_profit"):
        summed = round(sum(p[key] for p in daily), 2)
        assert summed == summary["totals"][key], f"mismatch on {key}"


def test_weekly_and_monthly_breakdowns_present() -> None:
    summary = profit_summary(_daily_rows(), _expense_rows())
    assert len(summary["periods"]["weekly"]) >= 4  # ~30 days spans 5 weeks
    assert len(summary["periods"]["monthly"]) == 2  # Nov + Dec 2026


def test_first_day_carries_the_fixed_expenses() -> None:
    """All expenses fall on START_DATE, so that day's net profit is heavily
    negative while the other days are positive."""
    summary = profit_summary(_daily_rows(), _expense_rows())
    by_day = {p["period"]: p for p in summary["periods"]["daily"]}
    first = by_day[str(fx.START_DATE)]
    assert first["operating_expenses"] == 13700.00
    assert first["net_profit"] < 0
    second = by_day[str(fx.START_DATE + __import__("datetime").timedelta(days=1))]
    assert second["operating_expenses"] == 0.0
    assert second["net_profit"] > 0


def test_data_source_counts_surfaced() -> None:
    summary = profit_summary(_daily_rows(), _expense_rows())
    assert summary["data_sources"]["real_rows"] == 1  # the anchor-day roti row
    assert summary["data_sources"]["simulated_rows"] > 0


def test_prediction_uses_simulated_disclaimer() -> None:
    pred = predict_profit(_daily_rows(), _expense_rows())
    # Only 1 real daily row out of 90: disclaimer must fire.
    assert any("simulated" in a for a in pred["assumptions"])


def test_prediction_scales_with_history() -> None:
    """Predicted revenue should be in the neighbourhood of recent daily
    revenue x 30 (within a generous 50% band)."""
    summary = profit_summary(_daily_rows(), _expense_rows())
    daily = summary["periods"]["daily"]
    avg_daily = sum(p["revenue"] for p in daily) / len(daily)
    pred = predict_profit(_daily_rows(), _expense_rows())
    assert avg_daily * 30 * 0.5 < pred["predicted_revenue"] < avg_daily * 30 * 1.5


def test_prediction_shape() -> None:
    pred = predict_profit(_daily_rows(), _expense_rows())
    assert pred["predicted_cogs"] > 0
    assert pred["fixed_expenses"] > 0
    assert pred["assumptions"]
    # Roughly monthly fixed costs for a 30-day horizon (13700/month).
    assert 10000 <= pred["fixed_expenses"] <= 14000


def test_empty_sales() -> None:
    summary = profit_summary([], [])
    assert summary["totals"]["net_profit"] == 0.0
    pred = predict_profit([], [])
    assert pred["predicted_revenue"] == 0.0
