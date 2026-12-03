"""Repository interfaces (typing.Protocol) and row dataclasses.

Route handlers and services depend only on these protocols, so tests can
substitute fixture-backed implementations and never touch a database.
All SQL lives in the impl modules behind these interfaces.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Protocol

from app.schemas.common import BIQueryParams


@dataclass(frozen=True, slots=True)
class DailyProductSalesRow:
    """One row of daily_sales_by_product (MYT bucketing)."""

    day: date
    product_id: uuid.UUID
    product_name: str
    quantity: int
    revenue: Decimal
    cogs: Decimal
    data_source: str


@dataclass(frozen=True, slots=True)
class HourlyProductSalesRow:
    """One row of hourly_sales_by_product (MYT bucketing)."""

    day: date
    hour: int
    product_id: uuid.UUID
    product_name: str
    quantity: int
    revenue: Decimal


@dataclass(frozen=True, slots=True)
class ProductRow:
    id: uuid.UUID
    name: str
    category: str | None
    selling_price: Decimal
    unit_cost: Decimal
    is_active: bool


@dataclass(frozen=True, slots=True)
class SaleItemInput:
    product_id: uuid.UUID
    quantity: int


@dataclass(frozen=True, slots=True)
class DataSourceCounts:
    real: int = 0
    simulated: int = 0

    def as_dict(self) -> dict[str, int]:
        return {"real": self.real, "simulated": self.simulated}


class SalesRepository(Protocol):
    """Read access to sales_transactions / sales_items (contract tables)."""

    def get_daily_product_sales(
        self, params: BIQueryParams
    ) -> Sequence[DailyProductSalesRow]: ...

    def get_hourly_product_sales(
        self, params: BIQueryParams
    ) -> Sequence[HourlyProductSalesRow]: ...

    def get_summary_top_products(
        self, params: BIQueryParams, limit: int
    ) -> Sequence[Any]: ...

    def data_source_counts(self, params: BIQueryParams) -> DataSourceCounts: ...

    def insert_real_sale(
        self,
        branch_id: uuid.UUID,
        items: Sequence[SaleItemInput],
        payment_method: str,
        transaction_time: datetime,
    ) -> uuid.UUID: ...

    def latest_activity(self, params: BIQueryParams) -> datetime | None: ...


class StockoutRepository(Protocol):
    """Read access to stockout_events + write of real rows / notifications."""

    def get_stockouts(self, params: BIQueryParams) -> Sequence[Any]: ...

    def insert_real_stockout(
        self,
        product_id: uuid.UUID,
        branch_id: uuid.UUID,
        occurred_at: datetime,
        duration_minutes: int | None,
        estimated_lost_sales: Decimal | None,
    ) -> uuid.UUID: ...

    def create_supplier_notification(
        self,
        supplier_id: uuid.UUID,
        ingredient_id: uuid.UUID,
        message: str,
        reason: str,
    ) -> uuid.UUID: ...

    def latest_notification_for(
        self, supplier_id: uuid.UUID, ingredient_id: uuid.UUID
    ) -> datetime | None: ...

    def supplier_for_ingredient(self, ingredient_id: uuid.UUID) -> uuid.UUID | None: ...


class ExpensesRepository(Protocol):
    """Read access to expenses / supplier_invoices."""

    def get_expenses(self, params: BIQueryParams) -> Sequence[Any]: ...

    def get_supplier_invoices(self, params: BIQueryParams) -> Sequence[Any]: ...

    def get_supplier_payment_terms(
        self, supplier_ids: Sequence[uuid.UUID]
    ) -> dict[str, int]: ...


class CacheRepository(Protocol):
    """forecast_cache: payload keyed by (kind, entity_id), invalidated by
    comparing cached generated_at against latest data activity."""

    def get(
        self, kind: str, entity_id: uuid.UUID | None
    ) -> tuple[str, datetime] | None: ...

    def put(self, kind: str, entity_id: uuid.UUID | None, payload: str) -> None: ...
