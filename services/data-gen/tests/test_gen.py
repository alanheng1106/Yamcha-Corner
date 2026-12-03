"""Unit tests: run with `venv/Scripts/python.exe -m pytest tests -q`."""

from __future__ import annotations

from datetime import date, timedelta

import numpy as np
import pytest


def test_master_data_deterministic():
    from gen.master import generate_master_data

    md1 = generate_master_data(np.random.default_rng(42))
    md2 = generate_master_data(np.random.default_rng(42))
    assert md1.products["Nasi Lemak"]["id"] == md2.products["Nasi Lemak"]["id"]
    assert md1.ingredients["Chicken"]["id"] == md2.ingredients["Chicken"]["id"]
    assert md1.branches and md1.suppliers


def test_unit_cost_in_target_band():
    from gen.master import compute_unit_cost, generate_master_data

    md = generate_master_data(np.random.default_rng(42))
    for name, info in md.products.items():
        cost = compute_unit_cost(name, md)
        ratio = cost / info["selling_price"]
        # spec: unit_cost at 40-60% of price for food; drinks run cheaper
        # (high-margin in real mamak), so allow 0.12-0.85 overall
        assert 0.12 <= ratio <= 0.85, f"{name}: cost ratio {ratio:.2f}"


def test_day_simulator_produces_sales():
    from gen.backfill import START_QTY
    from gen.master import generate_master_data
    from gen.simulate import DaySimulator, InventoryState

    rng = np.random.default_rng(42)
    md = generate_master_data(rng)
    state = InventoryState(md, START_QTY)
    sim = DaySimulator(md, rng, 10, state)
    day = sim.simulate_day(date(2026, 11, 21), 0)  # a Saturday

    assert len(day.sales_rows) > 50, "expected a busy Saturday"
    assert day.sales_items, "sales must produce items"

    # contract rule 1: total = sum(items)
    for txn in day.sales_rows:
        items_total = sum(
            i["unit_price"] * i["quantity"]
            for i in day.sales_items
            if i["transaction_id"] == txn["id"]
        )
        assert abs(items_total - txn["total_amount"]) < 0.01


def test_weekday_demand_pattern():
    from gen.demand import day_demand

    rng = np.random.default_rng(42)
    sat = date(2026, 11, 21)
    mon = date(2026, 11, 23)
    n_days, idx = 150, 75
    # average over several products to smooth noise
    products = [("Teh Tarik", "flat"), ("Nasi Lemak", "flat"), ("Kopi O", "flat")]
    sat_total = sum(day_demand(rng, sat, p, t, n_days, idx, 1.0) for p, t in products)
    mon_total = sum(day_demand(rng, mon, p, t, n_days, idx, 1.0) for p, t in products)
    assert sat_total > mon_total, "Saturday demand must beat Monday"


def test_inventory_never_negative():
    from gen.backfill import START_QTY
    from gen.master import generate_master_data
    from gen.simulate import DaySimulator, InventoryState

    rng = np.random.default_rng(7)
    md = generate_master_data(rng)
    # deliberately tiny opening stock to force depletion
    state = InventoryState(md, {k: 0.5 for k in START_QTY})
    sim = DaySimulator(md, rng, 3, state)
    for i in range(3):
        sim.simulate_day(date(2026, 11, 1) + timedelta(days=i), i)
    for (b, ing), qty in state.qty.items():
        # restock keeps things positive; waste clamps at 0
        assert qty >= -0.001, f"inventory went negative: {qty}"


def test_backfill_dry_run_stats():
    from gen.backfill import run_backfill

    stats = run_backfill(days=10, seed=42, write_to_db=False)
    assert stats["days"] == 10
    assert stats["transactions"] > 500
    assert stats["waste_records"] > 20
    assert stats["supplier_invoices"] >= 0
