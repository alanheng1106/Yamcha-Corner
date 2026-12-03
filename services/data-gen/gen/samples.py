"""14-day sample CSVs (one per contract table) so Person 4 can start
building analytics before the full generator runs. No DB needed."""

from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path

import numpy as np

from gen.config import CONTRACT_TABLES
from gen.master import MasterData, generate_master_data, recipe_rows, compute_unit_cost
from gen.simulate import DaySimulator, InventoryState

from gen.backfill import START_QTY, build_invoices

SAMPLES_DIR = Path(__file__).resolve().parent.parent / "samples"


def write_sample_csvs(days: int = 14, seed: int = 42) -> Path:
    import csv

    rng = np.random.default_rng(seed)
    md: MasterData = generate_master_data(rng)
    state = InventoryState(md, START_QTY)
    sim = DaySimulator(md, rng, days, state)

    end = date.today() - timedelta(days=1)
    start = end - timedelta(days=days - 1)

    sales_rows, sales_items, waste, stockouts, expenses = [], [], [], [], []
    restock_by_day: dict[date, dict] = {}

    current, idx = start, 0
    while current <= end:
        day = sim.simulate_day(current, idx)
        sales_rows += day.sales_rows
        sales_items += day.sales_items
        waste += day.waste_rows
        stockouts += day.stockout_rows
        expenses += day.expense_rows
        restock_by_day[current] = day.restock_purchases
        current += timedelta(days=1)
        idx += 1

    invoices = build_invoices(rng, md, restock_by_day, end)

    SAMPLES_DIR.mkdir(parents=True, exist_ok=True)

    def write_csv(name: str, header: list[str], rows: list[list]) -> None:
        with open(SAMPLES_DIR / f"{name}.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            w.writerow(header)
            w.writerows(rows)

    write_csv("regions", ["id", "name", "state", "population", "avg_income_level", "lat", "lng"],
              [[md.region_id, *md.region_row]])
    write_csv("branches", ["id", "name", "region_id"],
              [[bid, name, md.region_id] for name, bid in md.branches.items()])
    write_csv("suppliers", ["id", "name", "email", "phone", "payment_terms_days"],
              [[md.suppliers[n], n, e, p, t] for n, e, p, t, _b in __import__("gen.config", fromlist=["SUPPLIERS"]).SUPPLIERS])
    write_csv("products", ["id", "name", "category", "selling_price", "unit_cost", "is_active"],
              [[p["id"], n, p["category"], p["selling_price"], compute_unit_cost(n, md), True]
               for n, p in md.products.items()])
    write_csv("ingredients", ["id", "name", "unit", "supplier_id", "cost_per_unit", "expiry_date"],
              [[i["id"], n, i["unit"], i.get("supplier"), i["cost_per_unit"], ""]
               for n, i in md.ingredients.items()])
    write_csv("product_ingredients", ["product_id", "ingredient_id", "qty_per_unit", "created_at"],
              [[r["product_id"], r["ingredient_id"], r["qty_per_unit"], ""] for r in recipe_rows(md)])
    write_csv("inventory", ["id", "ingredient_id", "branch_id", "quantity", "reorder_level", "updated_at"],
              [[f"inv-{n}", b, i, q, 0, ""] for n, ((b, i), q) in enumerate(state.qty.items())])
    write_csv("sales_transactions", ["id", "branch_id", "transaction_time", "payment_method", "total_amount", "created_by", "data_source"],
              [[r["id"], r["branch_id"], r["transaction_time"].isoformat(), r["payment_method"], r["total_amount"], "", "simulated"] for r in sales_rows])
    write_csv("sales_items", ["id", "transaction_id", "product_id", "quantity", "unit_price", "unit_cost"],
              [[r["id"], r["transaction_id"], r["product_id"], r["quantity"], r["unit_price"], r["unit_cost"]] for r in sales_items])
    write_csv("expenses", ["id", "branch_id", "category", "amount", "expense_date", "description", "data_source"],
              [[r["id"], r["branch_id"], r["category"], r["amount"], r["expense_date"], r["description"], "simulated"] for r in expenses])
    write_csv("supplier_invoices", ["id", "supplier_id", "branch_id", "invoice_date", "due_date", "amount", "paid_date", "status", "data_source"],
              [[i["id"], i["supplier_id"], i["branch_id"], i["invoice_date"], i["due_date"], i["amount"], i["paid_date"] or "", i["status"], "simulated"] for i in invoices])
    write_csv("stockout_events", ["id", "product_id", "ingredient_id", "branch_id", "occurred_at", "duration_minutes", "estimated_lost_sales", "data_source"],
              [[r["id"], r["product_id"], "", r["branch_id"], r["occurred_at"].isoformat(), r["duration_minutes"], r["estimated_lost_sales"], "simulated"] for r in stockouts])
    write_csv("food_waste_records", ["id", "branch_id", "product_id", "ingredient_id", "waste_date", "quantity", "unit", "estimated_cost", "reason", "data_source"],
              [[r["id"], r["branch_id"], "", r["ingredient_id"], r["waste_date"], r["quantity"], r["unit"], r["estimated_cost"], r["reason"], "simulated"] for r in waste])

    return SAMPLES_DIR
