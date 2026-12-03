"""Profit summary + 30-day prediction (Tier 1, spec d).

Revenue and COGS come from daily sales rows (already carry cogs);
operating expenses come from the expenses rows. Net profit =
revenue - COGS - operating expenses, per day/week/month.

30-day prediction: revenue forecast (Holt-Winters on the daily revenue
series) x (1 - average COGS ratio) - fixed monthly expenses (average of
recent rent/salary/utilities). Assumptions are surfaced in the output.

Pure functions: rows in, dicts out.
"""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from app.services.forecasting import _hw_forecast  # reuse HW helper

FIXED_CATEGORIES = ("rent", "salary", "utilities")
PERIODS = ("daily", "weekly", "monthly")
PREDICT_DAYS = 30


def _series_by_day(daily_rows: list[dict[str, Any]]) -> pd.DataFrame:
    """Collapse (day, product, source) rows into one row per day."""
    if not daily_rows:
        return pd.DataFrame(columns=["day", "quantity", "revenue", "cogs"])
    df = pd.DataFrame(
        [
            {
                "day": r["day"],
                "quantity": int(r["quantity"]),
                "revenue": float(r["revenue"]),
                "cogs": float(r["cogs"]),
                "data_source": r["data_source"],
            }
            for r in daily_rows
        ]
    )
    df["day"] = pd.to_datetime(df["day"])
    out = (
        df.groupby(df["day"].dt.date)[["quantity", "revenue", "cogs"]]
        .sum()
        .reset_index()
        .sort_values("day")
    )
    return out


def _expenses_by_day(expense_rows: list[dict[str, Any]]) -> pd.DataFrame:
    if not expense_rows:
        return pd.DataFrame(columns=["day", "expenses"])
    df = pd.DataFrame(
        [
            {"day": e["expense_date"], "expenses": float(e["amount"])}
            for e in expense_rows
        ]
    )
    df["day"] = pd.to_datetime(df["day"])
    out = (
        df.groupby(df["day"].dt.date)["expenses"].sum().reset_index().sort_values("day")
    )
    return out


def _real_ratio(daily_rows: list[dict[str, Any]]) -> tuple[int, int]:
    real = sum(1 for r in daily_rows if r["data_source"] == "real")
    return real, len(daily_rows) - real


def profit_summary(
    daily_rows: list[dict[str, Any]],
    expense_rows: list[dict[str, Any]],
) -> dict[str, Any]:
    """Revenue, COGS, gross profit, expenses, net profit by period."""
    sales = _series_by_day(daily_rows)
    expenses = _expenses_by_day(expense_rows)

    if sales.empty:
        return {
            "periods": {},
            "totals": {
                "revenue": 0.0,
                "cogs": 0.0,
                "gross_profit": 0.0,
                "operating_expenses": 0.0,
                "net_profit": 0.0,
            },
            "data_sources": {"real_rows": 0, "simulated_rows": 0},
        }

    merged = pd.merge(sales, expenses, on="day", how="left").fillna({"expenses": 0.0})
    merged["gross_profit"] = merged["revenue"] - merged["cogs"]
    merged["net_profit"] = merged["gross_profit"] - merged["expenses"]

    periods: dict[str, Any] = {}
    for label, freq in (("daily", "D"), ("weekly", "W-MON"), ("monthly", "MS")):
        m = merged.copy()
        m["bucket"] = pd.to_datetime(m["day"]).dt.to_period(
            "D" if label == "daily" else ("W-MON" if label == "weekly" else "M")
        )
        g = m.groupby("bucket")[
            ["revenue", "cogs", "gross_profit", "expenses", "net_profit"]
        ].sum()
        periods[label] = [
            {
                "period": str(idx),
                "revenue": round(float(row.revenue), 2),
                "cogs": round(float(row.cogs), 2),
                "gross_profit": round(float(row.gross_profit), 2),
                "operating_expenses": round(float(row.expenses), 2),
                "net_profit": round(float(row.net_profit), 2),
            }
            for idx, row in g.iterrows()
        ]

    real_n, sim_n = _real_ratio(daily_rows)
    totals = {
        "revenue": round(float(merged["revenue"].sum()), 2),
        "cogs": round(float(merged["cogs"].sum()), 2),
        "gross_profit": round(float(merged["gross_profit"].sum()), 2),
        "operating_expenses": round(float(merged["expenses"].sum()), 2),
        "net_profit": round(float(merged["net_profit"].sum()), 2),
    }
    return {
        "periods": periods,
        "totals": totals,
        "data_sources": {"real_rows": real_n, "simulated_rows": sim_n},
    }


def predict_profit(
    daily_rows: list[dict[str, Any]],
    expense_rows: list[dict[str, Any]],
    days: int = PREDICT_DAYS,
) -> dict[str, Any]:
    """Next-`days` profit prediction.

    revenue forecast (Holt-Winters on daily revenue, fallback to mean)
    x (1 - average COGS ratio) - fixed monthly expenses pro-rated.
    """
    sales = _series_by_day(daily_rows)
    if sales.empty:
        return {
            "predicted_revenue": 0.0,
            "predicted_cogs": 0.0,
            "predicted_gross_profit": 0.0,
            "fixed_expenses": 0.0,
            "predicted_net_profit": 0.0,
            "assumptions": ["No sales history available."],
        }

    revenue = sales.set_index(pd.to_datetime(sales["day"]))["revenue"].astype(float)
    full_idx = pd.date_range(revenue.index.min(), revenue.index.max(), freq="D")
    revenue = revenue.reindex(full_idx).fillna(0.0)

    try:
        fc, _ = _hw_forecast(revenue, days)
        method = "holt_winters"
    except Exception:  # noqa: BLE001 — fall back to a mean-level forecast;
        # the prediction must always return numbers, never error out.
        fc = np.full(
            days, float(revenue[-14:].mean() if len(revenue) >= 14 else revenue.mean())
        )
        method = "mean"

    avg_cogs_ratio = (
        float(sales["cogs"].sum() / sales["revenue"].sum())
        if float(sales["revenue"].sum()) > 0
        else 0.0
    )

    # Fixed monthly expenses from recent months, pro-rated to the horizon.
    fixed_monthly = 0.0
    if expense_rows:
        df = pd.DataFrame(
            [
                {
                    "day": e["expense_date"],
                    "cat": e["category"],
                    "amt": float(e["amount"]),
                }
                for e in expense_rows
                if e["category"] in FIXED_CATEGORIES
            ]
        )
        if not df.empty:
            df["month"] = pd.to_datetime(df["day"]).dt.to_period("M")
            per_month = df.groupby("month")["amt"].sum()
            if len(per_month):
                # Pro-rate partial current month by its elapsed days.
                weights = per_month.index.map(
                    lambda p: min(1.0, p.end_time.normalize().day / p.days_in_month)
                )
                fixed_monthly = float((per_month * weights).mean())

    predicted_revenue = float(fc.sum())
    predicted_cogs = predicted_revenue * avg_cogs_ratio
    fixed_prorated = fixed_monthly * days / 30.0
    net = predicted_revenue - predicted_cogs - fixed_prorated

    assumptions = [
        f"Revenue forecast via {method} on {len(revenue)} days of history.",
        f"COGS held at the historical average ratio ({avg_cogs_ratio * 100:.1f}% of revenue).",
        "Fixed expenses (rent/salary/utilities) held at the recent monthly average, pro-rated.",
        "Excludes one-off purchases and new stockout losses.",
    ]
    real_n, sim_n = _real_ratio(daily_rows)
    if real_n < 7:  # fewer than 7 real daily rows -> history is mostly simulated
        assumptions.append(
            "Based mostly or entirely on simulated sales history "
            f"({real_n} real daily rows, {sim_n} simulated)."
        )
    return {
        "predicted_revenue": round(predicted_revenue, 2),
        "predicted_cogs": round(predicted_cogs, 2),
        "predicted_gross_profit": round(predicted_revenue - predicted_cogs, 2),
        "fixed_expenses": round(fixed_prorated, 2),
        "predicted_net_profit": round(net, 2),
        "assumptions": assumptions,
    }
