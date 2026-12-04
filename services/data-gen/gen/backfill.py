"""Backfill orchestration: N days of history ending yesterday (default 150).

Usage:
    python -m gen backfill --days 150 --seed 42
"""

from __future__ import annotations

import uuid
from datetime import date, timedelta

import numpy as np

from gen.config import DEFAULT_DAYS, DEFAULT_SEED, TZ
from gen.db import get_engine, write_day_result, write_master_data, write_supplier_invoices
from gen.demand import HOLIDAYS
from gen.master import MasterData, generate_master_data
from gen.simulate import DaySimulator, InventoryState

# Opening stock (branch #1): ~5 days of cover so early days don't instantly stock out
START_QTY = {
    "Chicken": 120.0, "Rice": 200.0, "Eggs": 400.0, "Coconut Milk": 40.0,
    "Sambal": 30.0, "Vegetables": 80.0, "Tea Leaves": 12.0, "Condensed Milk": 120.0,
    "Wheat Flour": 100.0, "Maggi Noodles": 90.0, "Milo Powder": 20.0,
    "Ghee": 15.0, "Curry Powder": 18.0, "Mutton": 40.0,
    "Beef": 30.0, "Fish": 25.0, "Potatoes": 60.0, "Milk": 40.0,
    "Cheese Slices": 200.0, "Burger Buns": 150.0, "Hotdog Buns": 100.0,
    "Sausages": 100.0, "Kuey Teow": 30.0, "Bihun": 30.0, "Spaghetti Pasta": 20.0,
    "Butter": 8.0, "Lemon": 15.0, "Ice Cream": 20.0, "Soda Syrup": 25.0,
    "Black Pepper Sauce": 8.0, "Olive Oil": 6.0, "Garlic": 10.0,
    "Anchovies": 12.0, "Tomato Sauce": 20.0,
}


def run_backfill(
    days: int = DEFAULT_DAYS,
    seed: int = DEFAULT_SEED,
    demand_multiplier: float = 1.0,
    waste_rate: float = 1.0,
    trend_overrides: dict[str, str] | None = None,
    forced_stockouts: list[dict] | None = None,
    write_to_db: bool = True,
) -> dict:
    """Generate `days` of simulated history ending yesterday. Returns stats."""
    rng = np.random.default_rng(seed)
    md: MasterData = generate_master_data(rng)

    state = InventoryState(md, START_QTY)
    sim = DaySimulator(
        md, rng, days, state,
        demand_multiplier=demand_multiplier,
        waste_rate=waste_rate,
        trend_overrides=trend_overrides,
        forced_stockouts=forced_stockouts,
    )

    end = date.today() - timedelta(days=1)
    start = end - timedelta(days=days - 1)

    stats = {
        "start": start.isoformat(), "end": end.isoformat(),
        "days": days, "seed": seed,
        "transactions": 0, "sales_items": 0, "waste_records": 0,
        "stockout_events": 0, "expenses": 0,
    }

    all_invoices: list[dict] = []
    restock_by_day: dict[date, dict] = {}

    engine = get_engine() if write_to_db else None
    if engine is not None:
        # write master data with the opening inventory state
        write_master_data(engine, md, state.qty)

    current = start
    idx = 0
    while current <= end:
        day = sim.simulate_day(current, idx)
        stats["transactions"] += len(day.sales_rows)
        stats["sales_items"] += len(day.sales_items)
        stats["waste_records"] += len(day.waste_rows)
        stats["stockout_events"] += len(day.stockout_rows)
        stats["expenses"] += len(day.expense_rows)
        restock_by_day[current] = day.restock_purchases

        if engine is not None:
            write_day_result(engine, day, md)

        current += timedelta(days=1)
        idx += 1

    # final inventory state
    if engine is not None:
        write_master_data(engine, md, state.qty)

    all_invoices = build_invoices(rng, md, restock_by_day, end)
    if engine is not None and all_invoices:
        write_supplier_invoices(engine, md, all_invoices)
    stats["supplier_invoices"] = len(all_invoices)

    stats["final_inventory"] = {
        f"{n}": round(q, 2)
        for (b, i), q in state.qty.items()
        for n, info in md.ingredients.items()
        if info["id"] == i and b == list(md.branches.values())[0]
    }
    return stats


def build_invoices(
    rng: np.random.Generator,
    md: MasterData,
    restock_by_day: dict[date, dict],
    end: date,
) -> list[dict]:
    """One invoice per supplier per week when they delivered anything.

    Behaviour per supplier (ground truth):
    - Fresh Farm Poultry: always paid on time
    - Selangor Rice / Mamak Beverages: ~25% late by 5-10 days
    - Green Valley Veg: ~60% late by 10-20 days
    Unpaid invoices due before `end` are 'overdue'; due after are 'pending'.
    """
    from gen.config import SUPPLIERS

    terms = {name: t for name, _, _, t, _ in SUPPLIERS}
    behaviour = {name: b for name, _, _, _, b in SUPPLIERS}

    invoices: list[dict] = []
    main_branch = list(md.branches.values())[0]

    # aggregate purchases per supplier per ISO week
    weekly: dict[tuple[int, int], dict[str, float]] = {}
    for d, purchases in restock_by_day.items():
        key = (d.isocalendar()[0], d.isocalendar()[1])
        weekly.setdefault(key, {})
        for supplier, amount in purchases.items():
            weekly[key][supplier] = weekly[key].get(supplier, 0.0) + amount

    for (year, week), purchases in sorted(weekly.items()):
        for supplier, amount in purchases.items():
            if amount < 50:
                continue
            invoice_date = date.fromisocalendar(year, week, 5)  # Friday invoice
            if invoice_date > end:
                continue
            due_date = invoice_date + timedelta(days=terms[supplier])
            paid_date = None
            if behaviour[supplier] == "on_time":
                if rng.random() < 0.95:
                    paid_date = due_date - timedelta(days=int(rng.integers(0, 3)))
            elif behaviour[supplier] == "sometimes":
                if rng.random() < 0.75:
                    paid_date = due_date - timedelta(days=int(rng.integers(0, 3)))
                elif rng.random() < 0.8:
                    paid_date = due_date + timedelta(days=int(rng.integers(5, 11)))
            else:  # often late
                if rng.random() < 0.4:
                    paid_date = due_date - timedelta(days=int(rng.integers(0, 3)))
                else:
                    paid_date = due_date + timedelta(days=int(rng.integers(10, 21)))

            if paid_date is not None and paid_date > end:
                paid_date = None  # payment hasn't happened yet within the window

            status = "paid" if paid_date else ("overdue" if due_date < end else "pending")
            invoices.append({
                "id": uuid.uuid4(),
                "supplier_id": md.suppliers[supplier],
                "branch_id": main_branch,
                "invoice_date": invoice_date,
                "due_date": due_date,
                "amount": round(amount, 2),
                "paid_date": paid_date,
                "status": status,
            })
    return invoices
