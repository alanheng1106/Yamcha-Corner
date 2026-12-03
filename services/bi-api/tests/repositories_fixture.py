"""Fixture-backed repository implementations (in-memory dicts).

Same protocols as the SQL repos in app/repositories, so route handlers and
services can be tested with no database. Mirrors the SQL views' semantics:
MYT bucketing and the include_simulated filter.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

from app.repositories.interfaces import DataSourceCounts
from app.schemas.common import BIQueryParams
from tests.fixtures import fixture_data as fx


def _myt_day(ts: datetime) -> Any:
    """UTC datetime -> MYT-local date (mirrors the SQL view bucketing)."""
    return (ts + timedelta(hours=8)).date()


def _myt_hour(ts: datetime) -> int:
    return (ts + timedelta(hours=8)).hour


def _product_lookup(pid: uuid.UUID) -> dict[str, Any]:
    for p in fx.PRODUCTS:
        if p["id"] == pid:
            return p
    raise KeyError(f"Unknown product {pid}")


class FixtureSalesRepository:
    def __init__(self, transactions: list[dict[str, Any]] | None = None) -> None:
        self._txns = transactions if transactions is not None else list(fx.TRANSACTIONS)

    def _filter_txns(self, params: BIQueryParams) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for t in self._txns:
            if params.branch_id and t["branch_id"] != params.branch_id:
                continue
            if params.date_from and _myt_day(t["transaction_time"]) < params.date_from:
                continue
            if params.date_to and _myt_day(t["transaction_time"]) > params.date_to:
                continue
            if not params.include_simulated and t["data_source"] != "real":
                continue
            out.append(t)
        return out

    def get_daily_product_sales(self, params: BIQueryParams) -> list[dict[str, Any]]:
        rows: dict[tuple[Any, uuid.UUID, str], dict[str, Any]] = {}
        for t in self._filter_txns(params):
            day = _myt_day(t["transaction_time"])
            for item in t["items"]:
                prod = _product_lookup(item["product_id"])
                key = (day, item["product_id"], t["data_source"])
                r = rows.setdefault(
                    key,
                    {
                        "day": day,
                        "product_id": item["product_id"],
                        "product_name": prod["name"],
                        "quantity": 0,
                        "revenue": Decimal(0),
                        "cogs": Decimal(0),
                        "data_source": t["data_source"],
                    },
                )
                r["quantity"] += item["quantity"]
                r["revenue"] += item["quantity"] * item["unit_price"]
                r["cogs"] += item["quantity"] * item["unit_cost"]
        return sorted(rows.values(), key=lambda r: (r["day"], str(r["product_id"])))

    def get_hourly_product_sales(self, params: BIQueryParams) -> list[dict[str, Any]]:
        rows: dict[tuple[Any, int, uuid.UUID], dict[str, Any]] = {}
        for t in self._filter_txns(params):
            day = _myt_day(t["transaction_time"])
            hour = _myt_hour(t["transaction_time"])
            for item in t["items"]:
                prod = _product_lookup(item["product_id"])
                key = (day, hour, item["product_id"])
                r = rows.setdefault(
                    key,
                    {
                        "day": day,
                        "hour": hour,
                        "product_id": item["product_id"],
                        "product_name": prod["name"],
                        "quantity": 0,
                        "revenue": Decimal(0),
                    },
                )
                r["quantity"] += item["quantity"]
                r["revenue"] += item["quantity"] * item["unit_price"]
        return sorted(
            rows.values(), key=lambda r: (r["day"], r["hour"], str(r["product_id"]))
        )

    def get_summary_top_products(
        self, params: BIQueryParams, limit: int
    ) -> list[dict[str, Any]]:
        rows: dict[uuid.UUID, dict[str, Any]] = {}
        for t in self._filter_txns(params):
            for item in t["items"]:
                prod = _product_lookup(item["product_id"])
                r = rows.setdefault(
                    item["product_id"],
                    {"name": prod["name"], "quantity": 0, "revenue": Decimal(0)},
                )
                r["quantity"] += item["quantity"]
                r["revenue"] += item["quantity"] * item["unit_price"]
        top = sorted(rows.values(), key=lambda r: -r["revenue"])[:limit]
        return [
            {
                "name": r["name"],
                "quantity": int(r["quantity"]),
                "revenue": float(r["revenue"]),
            }
            for r in top
        ]

    def data_source_counts(self, params: BIQueryParams) -> DataSourceCounts:
        counts = {"real": 0, "simulated": 0}
        for t in self._filter_txns(params):
            counts[t["data_source"]] += 1
        return DataSourceCounts(**counts)

    def insert_real_sale(
        self,
        branch_id: uuid.UUID,
        items: Sequence[Any],
        payment_method: str,
        transaction_time: datetime,
    ) -> uuid.UUID:
        prod_by_id = {p["id"]: p for p in fx.PRODUCTS}
        new_id = uuid.uuid5(fx.NS, f"txn-inserted-{len(self._txns)}")
        total = Decimal("0.00")
        item_rows = []
        for it in items:
            prod = prod_by_id[it.product_id]
            total += prod["selling_price"] * it.quantity
            item_rows.append(
                {
                    "product_id": it.product_id,
                    "quantity": it.quantity,
                    "unit_price": prod["selling_price"],
                    "unit_cost": prod["unit_cost"],
                }
            )
        self._txns.append(
            {
                "id": new_id,
                "branch_id": branch_id,
                "transaction_time": transaction_time,
                "payment_method": payment_method,
                "total_amount": total,
                "created_at": datetime.now(UTC),
                "data_source": "real",
                "items": item_rows,
            }
        )
        return new_id

    def latest_activity(self, params: BIQueryParams) -> datetime | None:
        txns = self._filter_txns(params)
        if not txns:
            return None
        return max(max(t["transaction_time"], t["created_at"]) for t in txns)

    def get_products(
        self, product_ids: Sequence[uuid.UUID] | None = None
    ) -> list[dict[str, Any]]:
        products = list(fx.PRODUCTS)
        if product_ids:
            wanted = {str(p) for p in product_ids}
            products = [p for p in products if str(p["id"]) in wanted]
        return products


class FixtureStockoutRepository:
    def __init__(
        self,
        stockouts: list[dict[str, Any]] | None = None,
        clock: datetime | None = None,
    ) -> None:
        self._stockouts = stockouts if stockouts is not None else list(fx.STOCKOUTS)
        self._clock = clock  # deterministic created_at for notifications
        self.notifications: list[dict[str, Any]] = []

    def get_stockouts(self, params: BIQueryParams) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for s in self._stockouts:
            day = _myt_day(s["occurred_at"])
            if params.branch_id and s["branch_id"] != params.branch_id:
                continue
            if params.product_id and s["product_id"] != params.product_id:
                continue
            if params.date_from and day < params.date_from:
                continue
            if params.date_to and day > params.date_to:
                continue
            if not params.include_simulated and s["data_source"] != "real":
                continue
            prod = _product_lookup(s["product_id"])
            ing = next(
                (i for i in fx.INGREDIENTS if i["id"] == s["ingredient_id"]), None
            )
            out.append(
                {
                    "id": s["id"],
                    "product_id": s["product_id"],
                    "product_name": prod["name"],
                    "ingredient_id": s["ingredient_id"],
                    "ingredient_name": ing["name"] if ing else None,
                    "branch_id": s["branch_id"],
                    "occurred_at": s["occurred_at"],
                    "duration_minutes": s["duration_minutes"],
                    "estimated_lost_sales": float(s["estimated_lost_sales"]),
                    "data_source": s["data_source"],
                }
            )
        return out

    def insert_real_stockout(
        self,
        product_id: uuid.UUID,
        branch_id: uuid.UUID,
        occurred_at: datetime,
        duration_minutes: int | None,
        estimated_lost_sales: Decimal | None,
    ) -> uuid.UUID:
        new_id = uuid.uuid5(fx.NS, f"stockout-inserted-{len(self._stockouts)}")
        self._stockouts.append(
            {
                "id": new_id,
                "product_id": product_id,
                "ingredient_id": None,
                "branch_id": branch_id,
                "occurred_at": occurred_at,
                "duration_minutes": duration_minutes,
                "estimated_lost_sales": estimated_lost_sales,
                "data_source": "real",
            }
        )
        return new_id

    def create_supplier_notification(
        self,
        supplier_id: uuid.UUID,
        ingredient_id: uuid.UUID,
        message: str,
        reason: str,
    ) -> uuid.UUID:
        new_id = uuid.uuid5(fx.NS, f"notif-inserted-{len(self.notifications)}")
        self.notifications.append(
            {
                "id": new_id,
                "supplier_id": supplier_id,
                "ingredient_id": ingredient_id,
                "message": message,
                "reason": reason,
                "status": "pending",
                "created_at": self._clock or datetime.now(UTC),
            }
        )
        return new_id

    def latest_notification_for(
        self, supplier_id: uuid.UUID, ingredient_id: uuid.UUID
    ) -> datetime | None:
        matching = [
            n
            for n in self.notifications
            if n["supplier_id"] == supplier_id and n["ingredient_id"] == ingredient_id
        ]
        if not matching:
            return None
        return max(n["created_at"] for n in matching)

    def mark_notification_sent(self, notification_id: uuid.UUID) -> None:
        for n in self.notifications:
            if n["id"] == notification_id:
                n["status"] = "sent"

    def supplier_for_ingredient(self, ingredient_id: uuid.UUID) -> uuid.UUID | None:
        for i in fx.INGREDIENTS:
            if i["id"] == ingredient_id:
                return i["supplier_id"]
        return None


class FixtureExpensesRepository:
    def __init__(
        self,
        expenses: list[dict[str, Any]] | None = None,
        invoices: list[dict[str, Any]] | None = None,
    ) -> None:
        self._expenses = expenses if expenses is not None else list(fx.EXPENSES)
        self._invoices = invoices if invoices is not None else list(fx.INVOICES)

    def get_expenses(self, params: BIQueryParams) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for e in self._expenses:
            if params.branch_id and e["branch_id"] != params.branch_id:
                continue
            if params.date_from and e["expense_date"] < params.date_from:
                continue
            if params.date_to and e["expense_date"] > params.date_to:
                continue
            if not params.include_simulated and e["data_source"] != "real":
                continue
            out.append(
                {
                    "id": e["id"],
                    "branch_id": e["branch_id"],
                    "category": e["category"],
                    "amount": float(e["amount"]),
                    "expense_date": e["expense_date"],
                    "description": e["description"],
                    "data_source": e["data_source"],
                }
            )
        return out

    def get_supplier_invoices(self, params: BIQueryParams) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for inv in self._invoices:
            if params.branch_id and inv["branch_id"] != params.branch_id:
                continue
            if params.date_from and inv["invoice_date"] < params.date_from:
                continue
            if params.date_to and inv["invoice_date"] > params.date_to:
                continue
            if not params.include_simulated and inv["data_source"] != "real":
                continue
            out.append(inv)
        return out

    def get_supplier_payment_terms(
        self, supplier_ids: Sequence[uuid.UUID]
    ) -> dict[str, int]:
        wanted = {str(s) for s in supplier_ids}
        return {
            str(s["id"]): s["payment_terms_days"]
            for s in fx.SUPPLIERS
            if str(s["id"]) in wanted
        }


class FixtureCacheRepository:
    def __init__(self) -> None:
        self._store: dict[tuple[str, uuid.UUID | None], tuple[str, datetime]] = {}

    def get(
        self, kind: str, entity_id: uuid.UUID | None
    ) -> tuple[str, datetime] | None:
        return self._store.get((kind, entity_id))

    def put(self, kind: str, entity_id: uuid.UUID | None, payload: str) -> None:
        self._store[(kind, entity_id)] = (payload, datetime.now(UTC))
