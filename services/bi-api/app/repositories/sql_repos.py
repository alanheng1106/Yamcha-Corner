"""SQL implementations of the repository protocols.

All raw SQL lives here. Queries depend ONLY on contract columns; day/hour
bucketing is done inside the views (AT TIME ZONE 'Asia/Kuala_Lumpur'), and
the views group by data_source so repos never re-join sales_transactions.
Aggregation happens in SQL; pandas only receives small aggregated frames.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.repositories.interfaces import (
    DailyProductSalesRow,
    DataSourceCounts,
    HourlyProductSalesRow,
    ProductRow,
    SaleItemInput,
)


def _params_from(params: Any) -> dict[str, Any]:
    return {
        "product_id": params.product_id,
        "branch_id": params.branch_id,
        "date_from": params.date_from,
        "date_to": params.date_to,
        "include_simulated": params.include_simulated,
    }


def _source_filter(include_simulated: bool) -> str:
    return "" if include_simulated else "AND v.data_source = 'real'"


# Filters apply to the view alias `v` (both views expose day, product_id,
# data_source; branch filtering uses b.branch_id via the transaction join
# inside the view, so we must pass branch_id through to the view).
_VIEW_FILTER = """
WHERE (v.product_id = :product_id OR :product_id IS NULL)
  AND (v.day >= :date_from OR :date_from IS NULL)
  AND (v.day <= :date_to OR :date_to IS NULL)
  {extra}
"""


class SQLSalesRepository:
    def __init__(self, conn: Connection) -> None:
        self._conn = conn

    # The views include branch_id so callers can filter without a join.
    _BRANCH_FILTER = "AND (v.branch_id = :branch_id OR :branch_id IS NULL)"

    def get_daily_product_sales(self, params: Any) -> list[dict[str, Any]]:
        sql = f"""
            SELECT v.day, v.product_id, p.name AS product_name,
                   v.quantity, v.revenue, v.cogs, v.data_source
            FROM daily_sales_by_product v
            JOIN products p ON p.id = v.product_id
            {_VIEW_FILTER.format(extra=self._BRANCH_FILTER + _source_filter(params.include_simulated))}
            ORDER BY v.day, v.product_id
        """
        rows = self._conn.execute(text(sql), _params_from(params)).mappings().all()
        # Dicts, not dataclasses: the service layer consumes subscriptable
        # rows, matching the demo repositories' contract.
        return [
            {
                "day": r["day"],
                "product_id": r["product_id"],
                "product_name": r["product_name"],
                "quantity": int(r["quantity"]),
                "revenue": Decimal(r["revenue"]),
                "cogs": Decimal(r["cogs"]),
                "data_source": r["data_source"],
            }
            for r in rows
        ]

    def get_hourly_product_sales(self, params: Any) -> list[dict[str, Any]]:
        sql = f"""
            SELECT v.day, v.hour, v.product_id, p.name AS product_name,
                   v.quantity, v.revenue
            FROM hourly_sales_by_product v
            JOIN products p ON p.id = v.product_id
            {_VIEW_FILTER.format(extra=self._BRANCH_FILTER + _source_filter(params.include_simulated))}
            ORDER BY v.day, v.hour, v.product_id
        """
        rows = self._conn.execute(text(sql), _params_from(params)).mappings().all()
        return [
            {
                "day": r["day"],
                "hour": int(r["hour"]),
                "product_id": r["product_id"],
                "product_name": r["product_name"],
                "quantity": int(r["quantity"]),
                "revenue": Decimal(r["revenue"]),
            }
            for r in rows
        ]

    def get_summary_top_products(self, params: Any, limit: int) -> list[dict[str, Any]]:
        sql = f"""
            SELECT p.name, SUM(v.quantity) AS qty, SUM(v.revenue) AS revenue
            FROM daily_sales_by_product v
            JOIN products p ON p.id = v.product_id
            {_VIEW_FILTER.format(extra=self._BRANCH_FILTER + _source_filter(params.include_simulated))}
            GROUP BY p.name
            ORDER BY revenue DESC
            LIMIT :limit
        """
        return [
            {
                "name": r["name"],
                "quantity": int(r["qty"]),
                "revenue": float(r["revenue"]),
            }
            for r in self._conn.execute(
                text(sql), {**_params_from(params), "limit": limit}
            )
            .mappings()
            .all()
        ]

    def data_source_counts(self, params: Any) -> DataSourceCounts:
        sql = """
            SELECT data_source, COUNT(*) AS n
            FROM sales_transactions
            WHERE (branch_id = :branch_id OR :branch_id IS NULL)
              AND (transaction_time >= CAST(CAST(:date_from AS date) AS timestamptz)
                   OR :date_from IS NULL)
              AND (transaction_time < CAST(CAST(:date_to AS date) + 1 AS timestamptz)
                   OR :date_to IS NULL)
            GROUP BY data_source
        """
        counts = {"real": 0, "simulated": 0}
        for r in self._conn.execute(text(sql), _params_from(params)).mappings().all():
            counts[r["data_source"]] = int(r["n"])
        return DataSourceCounts(**counts)

    def insert_real_sale(
        self,
        branch_id: uuid.UUID,
        items: Sequence[SaleItemInput],
        payment_method: str,
        transaction_time: datetime,
    ) -> uuid.UUID:
        """Atomic insert: one transaction + items, prices copied from products
        at time of sale, data_source='real' (contract rules 1, 2, 7).
        The connection is already inside a transaction (db.get_conn
        commits on success), so transaction + items are atomic."""
        product_ids = [i.product_id for i in items]
        prices = {p.id: p for p in self.get_products(product_ids)}
        missing = [pid for pid in product_ids if pid not in prices]
        if missing:
            raise LookupError(f"Unknown product ids: {missing}")

        total = Decimal("0.00")
        lines: list[tuple[uuid.UUID, int, Decimal, Decimal]] = []
        for it in items:
            prod = prices[it.product_id]
            unit_price = Decimal(str(prod.selling_price)).quantize(Decimal("0.01"))
            unit_cost = Decimal(str(prod.unit_cost)).quantize(Decimal("0.01"))
            lines.append((it.product_id, it.quantity, unit_price, unit_cost))
            total += unit_price * it.quantity

        txn_id = self._conn.execute(
            text("""
                INSERT INTO sales_transactions
                    (branch_id, transaction_time, payment_method, total_amount,
                     created_by, data_source)
                VALUES (:branch_id, :txn_time, :payment_method, :total, 'bi-api', 'real')
                RETURNING id
            """),
            {
                "branch_id": branch_id,
                "txn_time": transaction_time,
                "payment_method": payment_method,
                "total": total,
            },
        ).scalar_one()
        for pid, qty, price, cost in lines:
            self._conn.execute(
                text("""
                    INSERT INTO sales_items
                        (transaction_id, product_id, quantity, unit_price, unit_cost)
                    VALUES (:txn_id, :product_id, :qty, :price, :cost)
                """),
                {
                    "txn_id": txn_id,
                    "product_id": pid,
                    "qty": qty,
                    "price": price,
                    "cost": cost,
                },
            )
        return uuid.UUID(str(txn_id))

    def latest_activity(self, params: Any) -> datetime | None:
        sql = """
            SELECT MAX(GREATEST(transaction_time, created_at)) AS latest
            FROM sales_transactions
            WHERE (branch_id = :branch_id OR :branch_id IS NULL)
              AND (transaction_time >= CAST(CAST(:date_from AS date) AS timestamptz)
                   OR :date_from IS NULL)
        """
        return self._conn.execute(text(sql), _params_from(params)).scalar()

    def get_products(
        self, product_ids: Sequence[uuid.UUID] | None = None
    ) -> list[ProductRow]:
        sql = "SELECT id, name, category, selling_price, unit_cost, is_active FROM products"
        if product_ids:
            sql += " WHERE id = ANY(:ids)"
            rows = (
                self._conn.execute(text(sql), {"ids": [str(p) for p in product_ids]})
                .mappings()
                .all()
            )
        else:
            rows = self._conn.execute(text(sql)).mappings().all()
        return [
            ProductRow(
                id=uuid.UUID(str(r["id"])),
                name=r["name"],
                category=r["category"],
                selling_price=Decimal(r["selling_price"]),
                unit_cost=Decimal(r["unit_cost"]),
                is_active=bool(r["is_active"]),
            )
            for r in rows
        ]
