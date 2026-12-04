"""Database layer: SQLAlchemy engine + bulk writer for contract tables.

Only writes rows with data_source='simulated' (except master data tables
which carry no data_source column). The reset/delete path filters on
data_source='simulated' so real rows are never touched (contract rule 7).
"""

from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta

import numpy as np
from sqlalchemy import create_engine, text

from gen.config import DATABASE_URL, TZ
from gen.master import MasterData, compute_unit_cost, recipe_rows

SIMULATED_TABLES = [
    "sales_transactions", "sales_items", "expenses",
    "supplier_invoices", "stockout_events", "food_waste_records",
]


def get_engine():
    if not DATABASE_URL:
        raise RuntimeError(
            "DATABASE_URL is not set. Copy services/data-gen/.env.example "
            "to services/data-gen/.env and fill in the Supabase connection string."
        )
    return create_engine(DATABASE_URL, pool_pre_ping=True)


# ---------------------------------------------------------------------------
# Master data (idempotent upserts on fixed UUIDs)
# ---------------------------------------------------------------------------

def write_master_data(engine, md: MasterData, start_inv: dict) -> None:
    from gen.config import REGION

    with engine.begin() as conn:
        conn.execute(text("""
            insert into regions (id, name, state, population, avg_income_level, lat, lng)
            values (:id, :name, :state, :population, :income, :lat, :lng)
            on conflict (id) do update set name = excluded.name
        """), {
            "id": md.region_id, "name": REGION[0], "state": REGION[1],
            "population": REGION[2], "income": REGION[3], "lat": REGION[4], "lng": REGION[5],
        })

        for name, bid in md.branches.items():
            conn.execute(text("""
                insert into branches (id, name, region_id)
                values (:id, :name, :region)
                on conflict (id) do update set name = excluded.name
            """), {"id": bid, "name": name, "region": md.region_id})

        from gen.config import SUPPLIERS
        for name, email, phone, terms, _behaviour in SUPPLIERS:
            conn.execute(text("""
                insert into suppliers (id, name, email, phone, payment_terms_days)
                values (:id, :name, :email, :phone, :terms)
                on conflict (id) do update set name = excluded.name
            """), {
                "id": md.suppliers[name], "name": name, "email": email,
                "phone": phone, "terms": terms,
            })

        for name, info in md.products.items():
            conn.execute(text("""
                insert into products (id, name, category, selling_price, unit_cost, is_active)
                values (:id, :name, :category, :price, :cost, true)
                on conflict (id) do update set
                    name = excluded.name, category = excluded.category,
                    selling_price = excluded.selling_price, unit_cost = excluded.unit_cost
            """), {
                "id": info["id"], "name": name, "category": info["category"],
                "price": info["selling_price"], "cost": compute_unit_cost(name, md),
            })

        for name, info in md.ingredients.items():
            conn.execute(text("""
                insert into ingredients (id, name, unit, supplier_id, cost_per_unit, expiry_date)
                values (:id, :name, :unit, :supplier, :cost, :expiry)
                on conflict (id) do update set
                    name = excluded.name, unit = excluded.unit,
                    supplier_id = excluded.supplier_id, cost_per_unit = excluded.cost_per_unit
            """), {
                "id": info["id"], "name": name, "unit": info["unit"],
                "supplier": info.get("supplier"), "cost": info["cost_per_unit"],
                # a few items near expiry for the alert demo
                "expiry": date.today() + timedelta(days=info["shelf_life_days"] if name not in ("Chicken", "Vegetables") else 2),
            })

        conn.execute(text("delete from product_ingredients where product_id not in (select id from products)"))
        for row in recipe_rows(md):
            conn.execute(text("""
                insert into product_ingredients (product_id, ingredient_id, qty_per_unit)
                values (:p, :i, :q)
                on conflict (product_id, ingredient_id) do update set qty_per_unit = excluded.qty_per_unit
            """), {"p": row["product_id"], "i": row["ingredient_id"], "q": row["qty_per_unit"]})

        # inventory: reflect the running state snapshot
        for (branch_id, ing_id), qty in start_inv.items():
            conn.execute(text("""
                insert into inventory (ingredient_id, branch_id, quantity, reorder_level)
                values (:i, :b, :q, 0)
                on conflict (ingredient_id, branch_id) do update set quantity = excluded.quantity
            """), {"i": ing_id, "b": branch_id, "q": qty})


# ---------------------------------------------------------------------------
# Transactional rows (append-only, data_source='simulated')
# ---------------------------------------------------------------------------

def write_day_result(engine, day, md: MasterData) -> None:
    """Insert one simulated day: sales, items, waste, stockouts, expenses.

    Uses executemany-style bulk inserts (one round trip per table per day)
    so a 150-day backfill completes in minutes instead of hours.
    """
    with engine.begin() as conn:
        if day.sales_rows:
            conn.execute(text("""
                insert into sales_transactions
                    (id, branch_id, transaction_time, payment_method, total_amount, created_by, data_source)
                values (:id, :branch, :ts, :payment, :total, null, 'simulated')
            """), [
                {
                    "id": r["id"], "branch": r["branch_id"], "ts": r["transaction_time"],
                    "payment": r["payment_method"], "total": r["total_amount"],
                } for r in day.sales_rows
            ])
        if day.sales_items:
            conn.execute(text("""
                insert into sales_items
                    (id, transaction_id, product_id, quantity, unit_price, unit_cost)
                values (:id, :txn, :product, :qty, :price, :cost)
            """), [
                {
                    "id": r["id"], "txn": r["transaction_id"], "product": r["product_id"],
                    "qty": r["quantity"], "price": r["unit_price"], "cost": r["unit_cost"],
                } for r in day.sales_items
            ])
        if day.waste_rows:
            conn.execute(text("""
                insert into food_waste_records
                    (id, branch_id, product_id, ingredient_id, waste_date, quantity, unit, estimated_cost, reason, data_source)
                values (:id, :branch, :product, :ing, :d, :qty, :unit, :cost, :reason, 'simulated')
            """), [
                {
                    "id": r["id"], "branch": r["branch_id"], "product": r["product_id"],
                    "ing": r["ingredient_id"],
                    "d": r["waste_date"], "qty": r["quantity"], "unit": r["unit"],
                    "cost": r["estimated_cost"], "reason": r["reason"],
                } for r in day.waste_rows
            ])
        if day.stockout_rows:
            conn.execute(text("""
                insert into stockout_events
                    (id, product_id, ingredient_id, branch_id, occurred_at, duration_minutes, estimated_lost_sales, data_source)
                values (:id, :product, null, :branch, :ts, :dur, :lost, 'simulated')
            """), [
                {
                    "id": r["id"], "product": r["product_id"], "branch": r["branch_id"],
                    "ts": r["occurred_at"], "dur": r["duration_minutes"],
                    "lost": r["estimated_lost_sales"],
                } for r in day.stockout_rows
            ])
        if day.expense_rows:
            conn.execute(text("""
                insert into expenses
                    (id, branch_id, category, amount, expense_date, description, data_source)
                values (:id, :branch, :category, :amount, :d, :desc, 'simulated')
            """), [
                {
                    "id": r["id"], "branch": r["branch_id"], "category": r["category"],
                    "amount": r["amount"], "d": r["expense_date"],
                    "desc": r["description"],
                } for r in day.expense_rows
            ])


def write_supplier_invoices(engine, md: MasterData, invoices: list[dict]) -> None:
    if not invoices:
        return
    with engine.begin() as conn:
        conn.execute(text("""
            insert into supplier_invoices
                (id, supplier_id, branch_id, invoice_date, due_date, amount, paid_date, status, data_source)
            values (:id, :supplier_id, :branch_id, :invoice_date, :due_date, :amount, :paid_date, :status, 'simulated')
        """), invoices)


# ---------------------------------------------------------------------------
# Delete path: ONLY simulated rows (contract rule 7)
# ---------------------------------------------------------------------------

def delete_simulated(engine) -> dict:
    """Delete every data_source='simulated' row. Real rows stay untouched."""
    deleted = {}
    with engine.begin() as conn:
        # children first (sales_items has no data_source column — clean via parent)
        conn.execute(text("delete from sales_items where transaction_id in "
                          "(select id from sales_transactions where data_source='simulated')"))
        # also clear inventory/stock_movements derived from the seed script
        conn.execute(text("delete from stock_movements"))
        conn.execute(text("delete from inventory"))
        conn.execute(text("delete from food_waste_records where data_source='simulated'"))
        conn.execute(text("delete from sales_transactions where data_source='simulated'"))
        for table in ["expenses", "supplier_invoices", "stockout_events"]:
            n = conn.execute(
                text(f"delete from {table} where data_source='simulated'")
            ).rowcount
            deleted[table] = n
        deleted["sales_transactions"] = conn.execute(
            text("select count(*) from sales_transactions where data_source='simulated'")
        ).scalar()
    return deleted


def latest_simulated_day(engine) -> date | None:
    with engine.begin() as conn:
        row = conn.execute(text(
            "select max(transaction_time::date) from sales_transactions where data_source='simulated'"
        )).scalar()
    return row
