"""Stockout endpoints: list, one-tap report, threshold notification.

POST /api/bi/stockouts/report — "we ran out of X": records a real
stockout event. POST /api/bi/stockouts/notify — runs the threshold check
and creates + sends supplier notifications (deduped within 24h).
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.dependencies import get_stockout_repo
from app.repositories.interfaces import StockoutRepository
from app.routers.sales import ParamsDep, SalesRepoDep
from app.schemas.common import BIQueryParams
from app.schemas.responses import build_meta, envelope
from app.services.stockout import (
    DEFAULT_THRESHOLD,
    LoggingNotifier,
    check_and_notify,
    rank_stockouts,
)

router = APIRouter(prefix="/api/bi/stockouts", tags=["stockouts"])

StockoutRepoDep = Annotated[StockoutRepository, Depends(get_stockout_repo)]

_MYT_OFFSET = timedelta(hours=8)


class StockoutReportIn(BaseModel):
    branch_id: uuid.UUID
    product_id: uuid.UUID
    duration_minutes: int | None = Field(default=None, ge=0, le=24 * 60)
    estimated_lost_sales: float | None = Field(default=None, ge=0)


@router.get("")
def list_stockouts(
    params: ParamsDep,
    stockout_repo: StockoutRepoDep,
) -> dict[str, Any]:
    rows = stockout_repo.get_stockouts(params)
    real = sum(1 for r in rows if r["data_source"] == "real")
    simulated = len(rows) - real
    ranked = rank_stockouts(rows)
    return envelope(
        {"events": rows, "ranking": ranked},
        build_meta(
            real=real,
            simulated=simulated,
            range_from=str(params.date_from) if params.date_from else None,
            range_to=str(params.date_to) if params.date_to else None,
        ),
    )


@router.post("/report")
def report_stockout(
    payload: StockoutReportIn,
    stockout_repo: StockoutRepoDep,
) -> dict[str, Any]:
    occurred_at = datetime.now(UTC)
    event_id = stockout_repo.insert_real_stockout(
        product_id=payload.product_id,
        branch_id=payload.branch_id,
        occurred_at=occurred_at,
        duration_minutes=payload.duration_minutes,
        estimated_lost_sales=(
            round(payload.estimated_lost_sales, 2)
            if payload.estimated_lost_sales is not None
            else None
        ),
    )
    return envelope(
        {
            "event_id": str(event_id),
            "product_id": str(payload.product_id),
            "branch_id": str(payload.branch_id),
            "occurred_at": occurred_at.isoformat(),
            "data_source": "real",
        },
        build_meta(real=1, simulated=0),
    )


@router.post("/notify")
def notify_suppliers(
    stockout_repo: StockoutRepoDep,
    sales_repo: SalesRepoDep,
    threshold: int = DEFAULT_THRESHOLD,
    lookback_days: int = 14,
) -> dict[str, Any]:
    """Run the stockout threshold check and send notifications."""
    now = datetime.now(UTC)
    params = BIQueryParams(
        date_from=(now - timedelta(days=lookback_days)).date(),
        date_to=now.date(),
    )
    rows = stockout_repo.get_stockouts(params)
    hourly_rows = sales_repo.get_hourly_product_sales(params)

    result = check_and_notify(
        stockout_rows=rows,
        peak_hour_rows=hourly_rows,
        create_notification=stockout_repo.create_supplier_notification,
        latest_notification_for=stockout_repo.latest_notification_for,
        supplier_for_ingredient=stockout_repo.supplier_for_ingredient,
        notifier=LoggingNotifier(),
        now=now,
        threshold=threshold,
        lookback_days=lookback_days,
    )
    return envelope(result, build_meta(real=0, simulated=0))
