"""Analytics endpoints: forecast, peak hours, stockouts, profit.

All thin handlers: fetch rows via the repository layer, call the pure
service functions, wrap in the standard envelope.

The forecast endpoint is cached in-memory: fitting 15 ML models plus
walk-forward validation takes ~45s on the real database, which is fine
once but unbearable per page load. The cache key includes the latest
sales-activity timestamp, so any new sale (real or simulated) changes
the key and forces a recompute — cached never means stale.
"""

from __future__ import annotations

import threading
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.dependencies import get_expenses_repo
from app.repositories.interfaces import ExpensesRepository
from app.routers.sales import ParamsDep, SalesRepoDep
from app.schemas.responses import build_meta, envelope
from app.services.forecasting import (
    FORECAST_DAYS_SHORT,
    forecast_products,
)
from app.services.peak_hours import peak_hours
from app.services.profit import predict_profit, profit_summary

router = APIRouter(tags=["analytics"])

# (days, date_from, date_to, latest_activity) -> envelope payload.
# latest_activity is MAX(transaction_time/created_at): a new sale
# produces a new key, so entries self-invalidate; the size cap plus
# one-key-per-window keeps memory bounded regardless.
_forecast_cache: dict[tuple[Any, ...], dict[str, Any]] = {}
_forecast_cache_lock = threading.Lock()
_FORECAST_CACHE_MAX = 64


@router.get("/api/bi/forecast/products")
def forecast(
    params: ParamsDep,
    sales_repo: SalesRepoDep,
    days: int = Query(default=FORECAST_DAYS_SHORT, ge=1, le=30),
) -> dict[str, Any]:
    latest = sales_repo.latest_activity(params)
    key = (days, str(params.date_from), str(params.date_to), latest)
    with _forecast_cache_lock:
        cached = _forecast_cache.get(key)
    if cached is not None:
        return cached

    counts = sales_repo.data_source_counts(params)
    rows = sales_repo.get_daily_product_sales(params)
    products = forecast_products(rows, horizon=days)
    payload = envelope(
        {"horizon_days": days, "products": products},
        build_meta(
            real=counts.real,
            simulated=counts.simulated,
            range_from=str(params.date_from) if params.date_from else None,
            range_to=str(params.date_to) if params.date_to else None,
        ),
    )
    with _forecast_cache_lock:
        if len(_forecast_cache) >= _FORECAST_CACHE_MAX:
            _forecast_cache.clear()  # one key per window; stale keys are dead weight
        _forecast_cache[key] = payload
    return payload


@router.get("/api/bi/peak-hours")
def peak(
    params: ParamsDep,
    sales_repo: SalesRepoDep,
) -> dict[str, Any]:
    counts = sales_repo.data_source_counts(params)
    rows = sales_repo.get_hourly_product_sales(params)
    report = peak_hours(rows)
    return envelope(
        report,
        build_meta(
            real=counts.real,
            simulated=counts.simulated,
            range_from=str(params.date_from) if params.date_from else None,
            range_to=str(params.date_to) if params.date_to else None,
        ),
    )


@router.get("/api/bi/profit/summary")
def profit(
    params: ParamsDep,
    sales_repo: SalesRepoDep,
    expenses_repo: Annotated[ExpensesRepository, Depends(get_expenses_repo)],
) -> dict[str, Any]:
    counts = sales_repo.data_source_counts(params)
    sales_rows = sales_repo.get_daily_product_sales(params)
    expense_rows = expenses_repo.get_expenses(params)
    summary = profit_summary(sales_rows, expense_rows)
    return envelope(
        summary,
        build_meta(
            real=counts.real,
            simulated=counts.simulated,
            range_from=str(params.date_from) if params.date_from else None,
            range_to=str(params.date_to) if params.date_to else None,
        ),
    )


@router.get("/api/bi/profit/forecast")
def profit_forecast(
    params: ParamsDep,
    sales_repo: SalesRepoDep,
    expenses_repo: Annotated[ExpensesRepository, Depends(get_expenses_repo)],
) -> dict[str, Any]:
    counts = sales_repo.data_source_counts(params)
    sales_rows = sales_repo.get_daily_product_sales(params)
    expense_rows = expenses_repo.get_expenses(params)
    prediction = predict_profit(sales_rows, expense_rows)
    return envelope(
        {"prediction": prediction},
        build_meta(
            real=counts.real,
            simulated=counts.simulated,
            range_from=str(params.date_from) if params.date_from else None,
            range_to=str(params.date_to) if params.date_to else None,
        ),
    )
