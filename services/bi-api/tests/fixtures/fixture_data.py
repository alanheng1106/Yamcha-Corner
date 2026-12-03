"""Deterministic synthetic fixture dataset for pytest.

~30 days, 3 products, stockouts and supplier invoices. Generated with a
fixed seed so every test run sees identical numbers; tests never depend on
Person 3's generator or a live database. All data_source='simulated'
except a handful of 'real' rows on the final day to exercise the
real-on-top-of-simulated layering.

Plain dicts consumed by the fixture-backed repositories in
tests/fixture_repos.py.
"""

from __future__ import annotations

import random
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any

SEED = 42
DAYS = 30
# Fixed "today" anchor so all tests are deterministic across wall-clock time.
ANCHOR_DATE = date(2026, 12, 1)
START_DATE = ANCHOR_DATE - timedelta(days=DAYS - 1)

# Stable UUIDs (uuid5 under a fixed namespace) so cross-references are fixed.
NS = uuid.UUID("00000000-0000-4000-8000-000000000000")

BRANCH_PJ = uuid.uuid5(NS, "branch-pj")

ROTI_ID = uuid.uuid5(NS, "product-roti")
TEH_ID = uuid.uuid5(NS, "product-teh")
MAGGI_ID = uuid.uuid5(NS, "product-maggi")

FLOUR_ID = uuid.uuid5(NS, "ingredient-flour")
TEA_MIX_ID = uuid.uuid5(NS, "ingredient-tea")
NOODLES_ID = uuid.uuid5(NS, "ingredient-noodles")

SUPPLIER_A_ID = uuid.uuid5(NS, "supplier-a")
SUPPLIER_B_ID = uuid.uuid5(NS, "supplier-b")

PRODUCTS: list[dict[str, Any]] = [
    {
        "id": ROTI_ID,
        "name": "Roti Canai",
        "category": "food",
        "selling_price": Decimal("2.50"),
        "unit_cost": Decimal("1.00"),
        "is_active": True,
    },
    {
        "id": TEH_ID,
        "name": "Teh Tarik",
        "category": "beverage",
        "selling_price": Decimal("2.80"),
        "unit_cost": Decimal("0.90"),
        "is_active": True,
    },
    {
        "id": MAGGI_ID,
        "name": "Maggi Goreng",
        "category": "food",
        "selling_price": Decimal("6.00"),
        "unit_cost": Decimal("2.50"),
        "is_active": True,
    },
]

INGREDIENTS: list[dict[str, Any]] = [
    {"id": FLOUR_ID, "name": "Flour", "supplier_id": SUPPLIER_A_ID},
    {"id": TEA_MIX_ID, "name": "Teh Tarik Mix", "supplier_id": SUPPLIER_B_ID},
    {"id": NOODLES_ID, "name": "Maggi Noodles", "supplier_id": SUPPLIER_A_ID},
]

SUPPLIERS: list[dict[str, Any]] = [
    {"id": SUPPLIER_A_ID, "name": "A1 Provision", "payment_terms_days": 30},
    {"id": SUPPLIER_B_ID, "name": "Beverage Trading", "payment_terms_days": 14},
]


def myt_to_utc(day: date, hour: int, minute: int = 0) -> datetime:
    """MYT wall clock -> UTC timestamptz (MYT = UTC+8, no DST)."""
    naive = datetime.combine(day, time(hour, minute))
    return (naive - timedelta(hours=8)).replace(tzinfo=UTC)


def _daily_quantities(day: date, rng: random.Random) -> dict[uuid.UUID, int]:
    """Base demand with weekend uplift, mild noise, and a gentle upward
    trend for Teh Tarik (so trend-direction tests have a signal)."""
    dow = day.weekday()  # Mon=0..Sun=6; Fri/Sat/Sun are busier for mamak
    weekend_factor = 1.25 if dow >= 4 else 1.0
    base = {ROTI_ID: 120, TEH_ID: 150, MAGGI_ID: 40}
    out: dict[uuid.UUID, int] = {}
    for pid, b in base.items():
        trend = 1.0 + 0.008 * (day - START_DATE).days if pid == TEH_ID else 1.0
        noise = rng.uniform(0.9, 1.1)
        out[pid] = max(5, round(b * weekend_factor * trend * noise))
    return out


def build_transactions() -> list[dict[str, Any]]:
    """3 transactions per (day, product): morning/afternoon/night blocks at
    fixed MYT hours 8, 13, 20. Real rows only on the anchor day's evening
    roti block, so layering tests have a small 'real' layer."""
    rng = random.Random(SEED)
    prod_by_id = {p["id"]: p for p in PRODUCTS}
    txns: list[dict[str, Any]] = []
    for offset in range(DAYS):
        day = START_DATE + timedelta(days=offset)
        quantities = _daily_quantities(day, rng)
        for pid, qty in quantities.items():
            prod = prod_by_id[pid]
            for hour, share in ((8, 0.4), (13, 0.3), (20, 0.3)):
                block_qty = max(1, round(qty * share))
                is_real = day == ANCHOR_DATE and hour == 20 and pid == ROTI_ID
                txn_time = myt_to_utc(day, hour)
                txns.append(
                    {
                        "id": uuid.uuid5(NS, f"txn-{day}-{pid}-{hour}"),
                        "branch_id": BRANCH_PJ,
                        "transaction_time": txn_time,
                        "payment_method": "cash",
                        "total_amount": prod["selling_price"] * block_qty,
                        "created_at": txn_time + timedelta(minutes=5),
                        "data_source": "real" if is_real else "simulated",
                        "items": [
                            {
                                "product_id": pid,
                                "quantity": block_qty,
                                "unit_price": prod["selling_price"],
                                "unit_cost": prod["unit_cost"],
                            }
                        ],
                    }
                )
    return txns


def build_stockouts() -> list[dict[str, Any]]:
    """Roti runs out at peak hours 4 times in the last 14 days (crosses the
    default threshold of 3 -> should trigger a supplier notification);
    Teh Tarik once (below threshold)."""
    roti_peak = [
        (1, 13, 45, Decimal("38.50")),
        (3, 20, 30, Decimal("25.00")),
        (6, 13, 60, Decimal("50.00")),
        (10, 20, 35, Decimal("29.00")),
    ]
    out: list[dict[str, Any]] = []
    for i, (days_ago, hour, dur, lost) in enumerate(roti_peak, start=1):
        out.append(
            {
                "id": uuid.uuid5(NS, f"stockout-roti-{i}"),
                "product_id": ROTI_ID,
                "ingredient_id": FLOUR_ID,
                "branch_id": BRANCH_PJ,
                "occurred_at": myt_to_utc(ANCHOR_DATE - timedelta(days=days_ago), hour),
                "duration_minutes": dur,
                "estimated_lost_sales": lost,
                "data_source": "simulated",
            }
        )
    out.append(
        {
            "id": uuid.uuid5(NS, "stockout-teh-1"),
            "product_id": TEH_ID,
            "ingredient_id": TEA_MIX_ID,
            "branch_id": BRANCH_PJ,
            "occurred_at": myt_to_utc(ANCHOR_DATE - timedelta(days=5), 9),
            "duration_minutes": 60,
            "estimated_lost_sales": Decimal("40.00"),
            "data_source": "simulated",
        }
    )
    return out


def build_invoices() -> list[dict[str, Any]]:
    """Supplier A (30d terms): paid on time then 5 days late -> Good.
    Supplier B (14d terms): paid 16 days late + one currently overdue
    -> Risky/Poor. due_date = invoice_date + terms (contract rule 5)."""
    return [
        {
            "id": uuid.uuid5(NS, "inv-a1"),
            "supplier_id": SUPPLIER_A_ID,
            "branch_id": BRANCH_PJ,
            "invoice_date": ANCHOR_DATE - timedelta(days=60),
            "amount": Decimal("2500.00"),
            "paid_date": ANCHOR_DATE - timedelta(days=55),
            "status": "paid",
            "data_source": "simulated",
        },
        {
            "id": uuid.uuid5(NS, "inv-a2"),
            "supplier_id": SUPPLIER_A_ID,
            "branch_id": BRANCH_PJ,
            "invoice_date": ANCHOR_DATE - timedelta(days=45),
            "amount": Decimal("1800.00"),
            "paid_date": ANCHOR_DATE - timedelta(days=10),  # 5 days late
            "status": "paid",
            "data_source": "simulated",
        },
        {
            "id": uuid.uuid5(NS, "inv-b1"),
            "supplier_id": SUPPLIER_B_ID,
            "branch_id": BRANCH_PJ,
            "invoice_date": ANCHOR_DATE - timedelta(days=50),
            "amount": Decimal("900.00"),
            "paid_date": ANCHOR_DATE - timedelta(days=20),  # 16 days late
            "status": "paid",
            "data_source": "simulated",
        },
        {
            "id": uuid.uuid5(NS, "inv-b2"),
            "supplier_id": SUPPLIER_B_ID,
            "branch_id": BRANCH_PJ,
            "invoice_date": ANCHOR_DATE - timedelta(days=40),
            "amount": Decimal("1100.00"),
            "paid_date": None,
            "status": "overdue",
            "data_source": "simulated",
        },
    ]


def build_expenses() -> list[dict[str, Any]]:
    """Fixed monthly costs: rent + salary + utilities on the start date."""
    return [
        {
            "id": uuid.uuid5(NS, "exp-rent"),
            "branch_id": BRANCH_PJ,
            "category": "rent",
            "amount": Decimal("3500.00"),
            "expense_date": START_DATE,
            "description": "Monthly rent",
            "data_source": "simulated",
        },
        {
            "id": uuid.uuid5(NS, "exp-salary"),
            "branch_id": BRANCH_PJ,
            "category": "salary",
            "amount": Decimal("9000.00"),
            "expense_date": START_DATE,
            "description": "Staff wages",
            "data_source": "simulated",
        },
        {
            "id": uuid.uuid5(NS, "exp-utilities"),
            "branch_id": BRANCH_PJ,
            "category": "utilities",
            "amount": Decimal("1200.00"),
            "expense_date": START_DATE,
            "description": "Electricity & water",
            "data_source": "simulated",
        },
    ]


TRANSACTIONS = build_transactions()
STOCKOUTS = build_stockouts()
INVOICES = build_invoices()
EXPENSES = build_expenses()


@contextmanager
def frozen_today() -> Iterator[None]:
    """No-op anchor doc: tests compare against ANCHOR_DATE directly.

    Kept as a contextmanager so Stage 3+ services that need "today" can be
    patched centrally if we ever switch to dynamic dates.
    """
    yield
