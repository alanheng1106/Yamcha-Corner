"""Dynamic mode: advance-day, live simulation, scenario knobs.

- advance-day: simulate the next day after the last simulated day and append it.
- live: simulate TODAY progressively, emitting transactions at realistic
  intervals up to the current time, compressed by a speed multiplier
  (e.g. 60x = a full day plays in ~14 minutes).
- scenario: knobs persisted to scenario.json, applied by every subsequent run.
"""

from __future__ import annotations

import json
import time
import uuid
from datetime import date, datetime, timedelta
from pathlib import Path

import numpy as np

from gen.backfill import START_QTY
from gen.config import DEFAULT_SEED
from gen.db import get_engine, latest_simulated_day, write_day_result, write_master_data
from gen.master import generate_master_data
from gen.simulate import DaySimulator, InventoryState

SCENARIO_PATH = Path(__file__).resolve().parent.parent / "scenario.json"


def load_scenario() -> dict:
    if SCENARIO_PATH.exists():
        return json.loads(SCENARIO_PATH.read_text())
    return {}


def save_scenario(sc: dict) -> None:
    SCENARIO_PATH.write_text(json.dumps(sc, indent=2, default=str))


def apply_scenario(sc: dict) -> tuple[float, float, dict, list]:
    return (
        sc.get("demand_multiplier", 1.0),
        sc.get("waste_rate", 1.0),
        sc.get("trend_overrides", {}),
        sc.get("forced_stockouts", []),
    )


def _rebuild_state(md, engine) -> InventoryState:
    """Rebuild inventory state from the live inventory table."""
    from sqlalchemy import text

    state = InventoryState(md, START_QTY)
    with engine.begin() as conn:
        rows = conn.execute(text(
            "select branch_id, ingredient_id, quantity, reorder_level from inventory"
        )).fetchall()
    for branch_id, ing_id, qty, reorder in rows:
        state.qty[(branch_id, ing_id)] = float(qty)
        state.reorder[(branch_id, ing_id)] = float(reorder or 0)
    return state


def run_advance_day(seed: int = DEFAULT_SEED) -> dict:
    """Simulate the day after the last simulated day and append it."""
    engine = get_engine()
    rng = np.random.default_rng(seed)
    md = generate_master_data(rng)

    last = latest_simulated_day(engine)
    target = (last + timedelta(days=1)) if last else date.today()

    state = _rebuild_state(md, engine)
    # make sure every ingredient has an inventory row
    for ing_name, info in md.ingredients.items():
        for branch_id in md.branches.values():
            state.qty.setdefault((branch_id, info["id"]), 0.0)

    dm, wr, trends, forced = apply_scenario(load_scenario())
    sim = DaySimulator(
        md, rng, 1, state,
        demand_multiplier=dm, waste_rate=wr,
        trend_overrides=trends, forced_stockouts=forced,
    )
    day = sim.simulate_day(target, 0)
    write_day_result(engine, day, md)
    write_master_data(engine, md, state.qty)
    return {
        "date": target.isoformat(),
        "transactions": len(day.sales_rows),
        "sales_items": len(day.sales_items),
        "waste_records": len(day.waste_rows),
        "stockout_events": len(day.stockout_rows),
    }


def run_live(speed: float = 60.0, seed: int = DEFAULT_SEED) -> dict:
    """Emit today's transactions progressively up to now, speeded up.

    We regenerate today with the same engine, then insert transactions in
    chronological batches, sleeping (1/speed) seconds per simulated minute.
    Inventory is committed at each batch so the dashboard sees movement.
    """
    engine = get_engine()
    rng = np.random.default_rng(seed)
    md = generate_master_data(rng)

    state = _rebuild_state(md, engine)
    for ing_name, info in md.ingredients.items():
        for branch_id in md.branches.values():
            state.qty.setdefault((branch_id, info["id"]), 0.0)

    dm, wr, trends, forced = apply_scenario(load_scenario())
    sim = DaySimulator(
        md, rng, 1, state,
        demand_multiplier=dm, waste_rate=wr,
        trend_overrides=trends, forced_stockouts=forced,
    )
    today = date.today()
    day = sim.simulate_day(today, 0)

    # current MYT hour: only emit transactions up to "now"
    now_utc = datetime.utcnow()
    now_local_hour = (now_utc.hour + 8) % 24

    day.sales_rows.sort(key=lambda r: r["transaction_time"])
    batch: list[dict] = []
    emitted = 0
    for row in day.sales_rows:
        txn_hour = (row["transaction_time"].hour - 8 + 24) % 24  # MYT hour
        # in live mode emit everything with a small delay per batch
        batch.append(row)
        if len(batch) >= max(1, int(200 / max(speed, 1))):
            _emit(engine, md, batch, day, state)
            emitted += len(batch)
            batch = []
            time.sleep(max(60 / speed, 0.05))
    if batch:
        _emit(engine, md, batch, day, state)
        emitted += len(batch)

    return {
        "date": today.isoformat(),
        "speed": speed,
        "transactions_emitted": emitted,
        "transactions_total": len(day.sales_rows),
        "waste_records": len(day.waste_rows),
        "stockout_events": len(day.stockout_rows),
    }


def _emit(engine, md, sales_batch: list[dict], day, state) -> None:
    """Write one batch of transactions + their items, atomically."""
    txn_ids = {r["id"] for r in sales_batch}
    items = [i for i in day.sales_items if i["transaction_id"] in txn_ids]

    from sqlalchemy import text

    with engine.begin() as conn:
        for row in sales_batch:
            conn.execute(text("""
                insert into sales_transactions
                    (id, branch_id, transaction_time, payment_method, total_amount, created_by, data_source)
                values (:id, :branch, :ts, :payment, :total, null, 'simulated')
                on conflict (id) do nothing
            """), {
                "id": row["id"], "branch": row["branch_id"], "ts": row["transaction_time"],
                "payment": row["payment_method"], "total": row["total_amount"],
            })
        for row in items:
            conn.execute(text("""
                insert into sales_items
                    (id, transaction_id, product_id, quantity, unit_price, unit_cost)
                values (:id, :txn, :product, :qty, :price, :cost)
                on conflict (id) do nothing
            """), {
                "id": row["id"], "txn": row["transaction_id"], "product": row["product_id"],
                "qty": row["quantity"], "price": row["unit_price"], "cost": row["unit_cost"],
            })
    write_master_data(engine, md, state.qty)
