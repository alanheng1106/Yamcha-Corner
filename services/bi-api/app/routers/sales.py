"""Sales endpoints: quick entry, summary, trend.

POST /api/bi/sales — one-tap entry: prices auto-copied from products at
time of sale, data_source='real', time defaults to now in MYT. Atomic via
the repository's transaction-scoped connection. After the insert we run
the stockout threshold check.

GET /api/bi/sales/summary — today vs yesterday, 7/30-day totals, top
products. GET /api/bi/sales/trend — daily series.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.dependencies import get_sales_repo
from app.repositories.interfaces import SaleItemInput, SalesRepository
from app.schemas.common import BIQueryParams, SaleEntryIn
from app.schemas.responses import build_meta, envelope

router = APIRouter(prefix="/api/bi/sales", tags=["sales"])

_MYT_OFFSET = timedelta(hours=8)


def _now_myt() -> datetime:
    """Current moment in MYT expressed as a UTC timestamptz."""
    return datetime.now(UTC)


def _params(
    branch_id: str | None = Query(default=None),
    product_id: str | None = Query(default=None),
    date_from: str | None = Query(default=None),
    date_to: str | None = Query(default=None),
    include_simulated: bool = Query(default=True),
) -> BIQueryParams:
    """Parse the shared query parameter set; invalid values -> 422 via
    pydantic."""
    return BIQueryParams.model_validate(
        {
            "branch_id": branch_id,
            "product_id": product_id,
            "date_from": date_from,
            "date_to": date_to,
            "include_simulated": include_simulated,
        }
    )


ParamsDep = Annotated[BIQueryParams, Depends(_params)]
SalesRepoDep = Annotated[SalesRepository, Depends(get_sales_repo)]


@router.post("")
def create_sale(
    payload: SaleEntryIn,
    sales_repo: SalesRepoDep,
) -> dict[str, Any]:
    items = [
        SaleItemInput(product_id=i.product_id, quantity=i.quantity)
        for i in payload.items
    ]
    txn_id = sales_repo.insert_real_sale(
        branch_id=payload.branch_id,
        items=items,
        payment_method=payload.payment_method,
        transaction_time=_now_myt(),
    )
    return envelope(
        {
            "transaction_id": str(txn_id),
            "branch_id": str(payload.branch_id),
            "total_items": sum(i.quantity for i in items),
            "data_source": "real",
            "message": "Sale recorded. Prices copied from current product list.",
        },
        build_meta(real=1, simulated=0),
    )


@router.get("/summary")
def sales_summary(
    params: ParamsDep,
    sales_repo: SalesRepoDep,
) -> dict[str, Any]:
    # 5+ aggregate queries per call on the 737k-row database: served
    # from the activity-keyed two-tier cache so page loads stay fast.
    # Keyed on 'today' (day of latest activity, MYT): a new day's sales
    # produce a new key. Skipped entirely under test DI overrides —
    # each test's fixture repos must not share cached responses.
    from app.main import app
    from app.dependencies import get_sales_repo as _provider

    use_cache = not app.dependency_overrides.get(_provider)

    latest = sales_repo.latest_activity(params)
    import datetime as dt

    today = (latest + _MYT_OFFSET).date() if latest else dt.date.today()
    key = (str(today), str(params.branch_id))

    if use_cache:
        from app.routers.analytics import _cache_load

        cached = _cache_load("sales_summary", key)
        if cached is not None:
            return cached

    counts = sales_repo.data_source_counts(params)

    def _day_params(day: Any) -> BIQueryParams:
        return params.model_copy(update={"date_from": day, "date_to": day})

    yesterday = today - timedelta(days=1)

    today_rows = sales_repo.get_daily_product_sales(_day_params(today))
    yesterday_rows = sales_repo.get_daily_product_sales(_day_params(yesterday))
    week_rows = sales_repo.get_daily_product_sales(
        params.model_copy(
            update={"date_from": today - timedelta(days=6), "date_to": today}
        )
    )
    month_rows = sales_repo.get_daily_product_sales(
        params.model_copy(
            update={"date_from": today - timedelta(days=29), "date_to": today}
        )
    )

    def _total(rows: list[dict[str, Any]]) -> dict[str, float]:
        return {
            "transactions": len(rows),
            "quantity": sum(r["quantity"] for r in rows),
            "revenue": round(sum(float(r["revenue"]) for r in rows), 2),
        }

    today_total = _total(today_rows)
    yesterday_total = _total(yesterday_rows)
    revenue_change_pct = (
        0.0
        if yesterday_total["revenue"] == 0
        else (today_total["revenue"] - yesterday_total["revenue"])
        / yesterday_total["revenue"]
        * 100
    )

    top_params = params.model_copy(update={"date_to": today})
    top_products = sales_repo.get_summary_top_products(top_params, limit=5)

    payload = envelope(
        {
            "today": {"date": str(today), **today_total},
            "yesterday": {"date": str(yesterday), **yesterday_total},
            "revenue_change_pct": round(revenue_change_pct, 1),
            "last_7_days": _total(week_rows),
            "last_30_days": _total(month_rows),
            "top_products": top_products,
        },
        build_meta(
            real=counts.real,
            simulated=counts.simulated,
            range_from=str(params.date_from or (today - timedelta(days=29))),
            range_to=str(params.date_to or today),
        ),
    )
    if use_cache:
        from app.routers.analytics import _cache_store

        _cache_store("sales_summary", key, payload)
    return payload


@router.get("/trend")
def sales_trend(
    params: ParamsDep,
    sales_repo: SalesRepoDep,
) -> dict[str, Any]:
    counts = sales_repo.data_source_counts(params)
    rows = sales_repo.get_daily_product_sales(params)

    by_day: dict[str, dict[str, float]] = {}
    for r in rows:
        d = by_day.setdefault(str(r["day"]), {"quantity": 0, "revenue": 0.0})
        d["quantity"] += r["quantity"]
        d["revenue"] += float(r["revenue"])
    series = [
        {"day": day, "quantity": v["quantity"], "revenue": round(v["revenue"], 2)}
        for day, v in sorted(by_day.items())
    ]
    return envelope(
        {"series": series, "days": len(series)},
        build_meta(
            real=counts.real,
            simulated=counts.simulated,
            range_from=str(params.date_from) if params.date_from else None,
            range_to=str(params.date_to) if params.date_to else None,
        ),
    )
