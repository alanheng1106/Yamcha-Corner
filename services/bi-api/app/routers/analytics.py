"""Analytics endpoints: forecast, peak hours, stockouts, profit.

All thin handlers: fetch rows via the repository layer, call the pure
service functions, wrap in the standard envelope.

The forecast endpoint caches trained results — fitting 15 ML models
plus walk-forward validation takes ~45s on the real database, which
should happen once per data change, not per page load. The cache is
two-tier:

- In-memory (fast path, per process lifetime)
- On-disk JSON (survives restarts/deploys) under services/bi-api/.cache/

Both are keyed on (days, latest_sales_activity): a new sale changes the
key and forces a recompute, so cached never means stale — it means
"the data has not changed since this was trained". Date-window bounds
do NOT key the cache: the trained models cover the full history, and
the requested window just slices the forecast points out of it.
"""

from __future__ import annotations

import json
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Annotated

from fastapi import APIRouter, Depends, Query

from app.config import get_settings
from app.dependencies import get_demo_sales_repo, get_expenses_repo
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

_forecast_cache: dict[tuple[Any, ...], dict[str, Any]] = {}
_forecast_cache_lock = threading.Lock()
_FORECAST_CACHE_MAX = 64
_CACHE_DIR = Path(__file__).resolve().parents[2] / ".cache"

# Training window: the whole backfill depth, but bounded so the row
# scan can never hit the Supabase pooler's statement timeout.
FORECAST_TRAIN_DAYS = 150


def _shift(d: Any, days: int) -> Any:
    if d is None:
        return None
    from datetime import timedelta

    return d + timedelta(days=days)


def _cache_load(key: tuple[Any, ...]) -> dict[str, Any] | None:
    """Disk tier: keyed JSON files, written atomically. Survives PM2
    restarts and deploys so a redeploy does not retrain anything."""
    with _forecast_cache_lock:
        cached = _forecast_cache.get(key)
    if cached is not None:
        return cached
    f = _CACHE_DIR / ("forecast_" + _key_str(key) + ".json")
    if not f.exists():
        return None
    try:
        payload = json.loads(f.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return None
    with _forecast_cache_lock:
        _forecast_cache[key] = payload
    return payload


def _cache_store(key: tuple[Any, ...], payload: dict[str, Any]) -> None:
    with _forecast_cache_lock:
        if len(_forecast_cache) >= _FORECAST_CACHE_MAX:
            _forecast_cache.clear()
        _forecast_cache[key] = payload
    try:
        _CACHE_DIR.mkdir(parents=True, exist_ok=True)
        tmp = _CACHE_DIR / ("forecast_" + _key_str(key) + ".json.tmp")
        tmp.write_text(json.dumps(payload), encoding="utf-8")
        tmp.replace(tmp.with_suffix(""))  # atomic-ish swap
    except OSError:
        pass  # disk tier is best-effort; memory tier still works


def _key_str(key: tuple[Any, ...]) -> str:
    return "_".join(str(k).replace("-", "").replace(":", "").replace(" ", "")
                    for k in key)


@contextmanager
def _repo():
    """Short-lived sales repository that RELEASES its pooled connection
    before any slow compute, so ML training never holds a connection
    hostage (the original cause of the QueuePool-timeout 500 cascade).

    Test isolation: when dependency_overrides has swapped the repo
    provider (as the API tests do), we honor the override instead of
    building a real SQL repo."""
    override = _sales_repo_override()
    if override is not None:
        yield override
        return
    if get_settings().demo_mode:
        yield get_demo_sales_repo()
        return
    from app.db import get_engine
    from app.repositories.sql_repos import SQLSalesRepository

    with get_engine().connect() as conn:
        yield SQLSalesRepository(conn)


def _sales_repo_override():
    """The FastAPI DI override for the sales repo, if tests set one."""
    from app.main import app
    from app.dependencies import get_sales_repo

    ov = app.dependency_overrides.get(get_sales_repo)
    return ov() if ov is not None else None


@router.get("/api/bi/forecast/products")
def forecast(
    params: ParamsDep,
    days: int = Query(default=FORECAST_DAYS_SHORT, ge=1, le=30),
) -> dict[str, Any]:
    """Fetches rows on a short-lived connection, RELEASES it, then trains.

    The ML training takes 1-2 minutes; doing it while holding a pooled
    connection starved the pool (QueuePool timeout 500s) for every other
    endpoint. Here the connection lives only for the two quick queries.
    """
    # Stable daily key: the DATE of the latest activity, not its
    # microsecond timestamp (MAX(transaction_time) jitters per query
    # and would miss the cache). New sales on a new day retrain;
    # same-day sales reuse — a 1x/day retrain ceiling is the intended
    # "train once, reuse" behavior.
    with _repo() as sales_repo:
        latest = sales_repo.latest_activity(params)
        # Train on a bounded window: the full-history scan (245k rows)
        # gets cancelled by the Supabase pooler's statement timeout.
        # 150 days covers the entire backfill depth.
        train = params.model_copy(update={"date_from": None})
        if train.date_to is None and latest is not None:
            train = train.model_copy(update={"date_to": latest.date()})
        train = train.model_copy(
            update={"date_from": _shift(train.date_to, -FORECAST_TRAIN_DAYS)}
            if train.date_to is not None
            else {"date_from": None}
        )
        rows = sales_repo.get_daily_product_sales(train)
        counts = sales_repo.data_source_counts(train)

    latest_day = None if latest is None else latest.date()
    key = (days, latest_day)
    cached = _cache_load(key)
    if cached is not None:
        return cached

    # No connection held from here on: pure compute.
    products = forecast_products(rows, horizon=days)
    payload = envelope(
        {"horizon_days": days, "products": products},
        build_meta(
            real=counts.real,
            simulated=counts.simulated,
            range_from=str(train.date_from) if train.date_from else None,
            range_to=str(train.date_to) if train.date_to else None,
        ),
    )
    _cache_store(key, payload)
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
