"""SQL implementations for stockouts, expenses/invoices, and the forecast cache."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import text
from sqlalchemy.engine import Connection


class SQLStockoutRepository:
    def __init__(self, conn: Connection) -> None:
        self._conn = conn

    def get_stockouts(self, params: Any) -> list[dict[str, Any]]:
        src = "" if params.include_simulated else "AND se.data_source = 'real'"
        sql = f"""
            SELECT se.id, se.product_id, p.name AS product_name,
                   se.ingredient_id, i.name AS ingredient_name,
                   se.branch_id, se.occurred_at, se.duration_minutes,
                   se.estimated_lost_sales, se.data_source
            FROM stockout_events se
            LEFT JOIN products p ON p.id = se.product_id
            LEFT JOIN ingredients i ON i.id = se.ingredient_id
            WHERE (se.branch_id = :branch_id OR :branch_id IS NULL)
              AND (se.product_id = :product_id OR :product_id IS NULL)
              AND (se.occurred_at >= CAST(CAST(:date_from AS date) AS timestamptz)
                   OR :date_from IS NULL)
              AND (se.occurred_at < CAST(CAST(:date_to AS date) + 1 AS timestamptz)
                   OR :date_to IS NULL)
              {src}
            ORDER BY se.occurred_at DESC
        """
        return [
            {
                "id": r["id"],
                "product_id": r["product_id"],
                "product_name": r["product_name"],
                "ingredient_id": r["ingredient_id"],
                "ingredient_name": r["ingredient_name"],
                "branch_id": r["branch_id"],
                "occurred_at": r["occurred_at"],
                "duration_minutes": r["duration_minutes"],
                "estimated_lost_sales": (
                    float(r["estimated_lost_sales"])
                    if r["estimated_lost_sales"] is not None
                    else None
                ),
                "data_source": r["data_source"],
            }
            for r in self._conn.execute(
                text(sql),
                {
                    "branch_id": params.branch_id,
                    "product_id": params.product_id,
                    "date_from": params.date_from,
                    "date_to": params.date_to,
                },
            )
            .mappings()
            .all()
        ]

    def insert_real_stockout(
        self,
        product_id: uuid.UUID,
        branch_id: uuid.UUID,
        occurred_at: datetime,
        duration_minutes: int | None,
        estimated_lost_sales: Decimal | None,
    ) -> uuid.UUID:
        result = self._conn.execute(
            text("""
                INSERT INTO stockout_events
                    (product_id, ingredient_id, branch_id, occurred_at,
                     duration_minutes, estimated_lost_sales, data_source)
                VALUES (:product_id, NULL, :branch_id, :occurred_at,
                        :duration, :lost, 'real')
                RETURNING id
            """),
            {
                "product_id": product_id,
                "branch_id": branch_id,
                "occurred_at": occurred_at,
                "duration": duration_minutes,
                "lost": estimated_lost_sales,
            },
        ).scalar_one()
        return uuid.UUID(str(result))

    def create_supplier_notification(
        self,
        supplier_id: uuid.UUID,
        ingredient_id: uuid.UUID,
        message: str,
        reason: str,
    ) -> uuid.UUID:
        result = self._conn.execute(
            text("""
                INSERT INTO supplier_notifications
                    (supplier_id, ingredient_id, message, reason, status)
                VALUES (:supplier_id, :ingredient_id, :message, :reason, 'pending')
                RETURNING id
            """),
            {
                "supplier_id": supplier_id,
                "ingredient_id": ingredient_id,
                "message": message,
                "reason": reason,
            },
        ).scalar_one()
        return uuid.UUID(str(result))

    def latest_notification_for(
        self, supplier_id: uuid.UUID, ingredient_id: uuid.UUID
    ) -> datetime | None:
        return self._conn.execute(
            text("""
                SELECT MAX(created_at) FROM supplier_notifications
                WHERE supplier_id = :supplier_id AND ingredient_id = :ingredient_id
            """),
            {"supplier_id": supplier_id, "ingredient_id": ingredient_id},
        ).scalar()

    def supplier_for_ingredient(self, ingredient_id: uuid.UUID) -> uuid.UUID | None:
        result = self._conn.execute(
            text("SELECT supplier_id FROM ingredients WHERE id = :id"),
            {"id": ingredient_id},
        ).scalar()
        return uuid.UUID(str(result)) if result is not None else None


class SQLExpensesRepository:
    def __init__(self, conn: Connection) -> None:
        self._conn = conn

    def get_expenses(self, params: Any) -> list[dict[str, Any]]:
        src = "" if params.include_simulated else "AND e.data_source = 'real'"
        sql = f"""
            SELECT id, branch_id, category, amount, expense_date,
                   description, data_source
            FROM expenses e
            WHERE (branch_id = :branch_id OR :branch_id IS NULL)
              AND (expense_date >= :date_from OR :date_from IS NULL)
              AND (expense_date <= :date_to OR :date_to IS NULL)
              {src}
            ORDER BY expense_date
        """
        return [
            {
                "id": r["id"],
                "branch_id": r["branch_id"],
                "category": r["category"],
                "amount": float(r["amount"]),
                "expense_date": r["expense_date"],
                "description": r["description"],
                "data_source": r["data_source"],
            }
            for r in self._conn.execute(
                text(sql),
                {
                    "branch_id": params.branch_id,
                    "date_from": params.date_from,
                    "date_to": params.date_to,
                },
            )
            .mappings()
            .all()
        ]

    def get_supplier_invoices(self, params: Any) -> list[dict[str, Any]]:
        src = "" if params.include_simulated else "AND si.data_source = 'real'"
        sql = f"""
            SELECT si.id, si.supplier_id, s.name AS supplier_name,
                   si.branch_id, si.invoice_date, si.due_date, si.amount,
                   si.paid_date, si.status, si.data_source
            FROM supplier_invoices si
            JOIN suppliers s ON s.id = si.supplier_id
            WHERE (si.branch_id = :branch_id OR :branch_id IS NULL)
              AND (si.invoice_date >= :date_from OR :date_from IS NULL)
              AND (si.invoice_date <= :date_to OR :date_to IS NULL)
              {src}
            ORDER BY si.invoice_date
        """
        return [
            {
                "id": r["id"],
                "supplier_id": r["supplier_id"],
                "supplier_name": r["supplier_name"],
                "branch_id": r["branch_id"],
                "invoice_date": r["invoice_date"],
                "due_date": r["due_date"],
                "amount": float(r["amount"]),
                "paid_date": r["paid_date"],
                "status": r["status"],
                "data_source": r["data_source"],
            }
            for r in self._conn.execute(
                text(sql),
                {
                    "branch_id": params.branch_id,
                    "date_from": params.date_from,
                    "date_to": params.date_to,
                },
            )
            .mappings()
            .all()
        ]

    def get_supplier_payment_terms(
        self, supplier_ids: Sequence[uuid.UUID]
    ) -> dict[str, int]:
        if not supplier_ids:
            return {}
        rows = (
            self._conn.execute(
                text("""
                SELECT id, payment_terms_days FROM suppliers
                WHERE id = ANY(:ids)
            """),
                {"ids": [str(s) for s in supplier_ids]},
            )
            .mappings()
            .all()
        )
        return {str(r["id"]): int(r["payment_terms_days"]) for r in rows}


class SQLCacheRepository:
    """forecast_cache with activity-checked invalidation."""

    def __init__(self, conn: Connection) -> None:
        self._conn = conn

    def get(
        self, kind: str, entity_id: uuid.UUID | None
    ) -> tuple[str, datetime] | None:
        row = (
            self._conn.execute(
                text("""
                SELECT payload, generated_at FROM forecast_cache
                WHERE kind = :kind AND entity_id IS :entity_id
                ORDER BY generated_at DESC LIMIT 1
            """),
                {"kind": kind, "entity_id": entity_id},
            )
            .mappings()
            .first()
        )
        if row is None:
            return None
        return row["payload"], row["generated_at"]

    def put(self, kind: str, entity_id: uuid.UUID | None, payload: str) -> None:
        self._conn.execute(
            text("""
                INSERT INTO forecast_cache (kind, entity_id, payload)
                VALUES (:kind, :entity_id, CAST(:payload AS jsonb))
            """),
            {"kind": kind, "entity_id": entity_id, "payload": payload},
        )
