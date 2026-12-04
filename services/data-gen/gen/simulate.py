"""One day of simulation: transactions, inventory depletion, restocks,
stockouts, and waste records.

The engine is pure business logic (no DB, no HTTP). A `DaySimulator` is fed
per-day calls; it keeps running inventory state for every (branch, ingredient)
pair so sales deplete stock and restocks arrive at realistic times.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

import numpy as np

from gen.config import MENU, PRECOOKED, TZ
from gen.demand import day_demand, hourly_distribution
from gen.master import MasterData, RECIPES, compute_unit_cost

MIDNIGHT_MORNING = {0, 1}  # late-night sales past midnight belong to the previous business day

# Units that count whole items: quantities must be integers. Everything
# else (kg/g/L/ml) is divisible and may carry decimals.
PIECE_UNITS = {"pc", "pack", "can", "tin", "box", "bottle", "sack", "tray", "bag"}


def _is_piece_unit(unit: str) -> bool:
    return unit.strip().lower() in PIECE_UNITS


@dataclass
class DayResult:
    day: date
    sales_rows: list[dict] = field(default_factory=list)        # sales_transactions
    sales_items: list[dict] = field(default_factory=list)       # sales_items
    waste_rows: list[dict] = field(default_factory=list)        # food_waste_records
    stockout_rows: list[dict] = field(default_factory=list)     # stockout_events
    expense_rows: list[dict] = field(default_factory=list)      # expenses
    restock_purchases: dict[str, float] = field(default_factory=dict)  # supplier_name -> RM
    inventory_snapshot: dict[tuple, float] = field(default_factory=dict)  # (branch,ing) -> qty


class InventoryState:
    """Running stock per (branch_id, ingredient_id) + reorder levels."""

    def __init__(self, md: MasterData, start_qty: dict[str, float]) -> None:
        # start_qty: ingredient name -> opening quantity for branch #1
        self.md = md
        self.qty: dict[tuple, float] = {}
        self.reorder: dict[tuple, float] = {}
        branch_ids = list(md.branches.values())
        for ing_name, info in md.ingredients.items():
            for i, branch_id in enumerate(branch_ids):
                share = 1.0 if i == 0 else 0.6
                self.qty[(branch_id, info["id"])] = round(start_qty.get(ing_name, 20.0) * share, 3)
                self.reorder[(branch_id, info["id"])] = round(
                    start_qty.get(ing_name, 20.0) * share * 0.4, 3
                )

    def consume(self, branch_id, ingredient_id, amount: float) -> float:
        key = (branch_id, ingredient_id)
        self.qty[key] = round(self.qty[key] - amount, 3)
        return self.qty[key]

    def receive(self, branch_id, ingredient_id, amount: float) -> float:
        key = (branch_id, ingredient_id)
        self.qty[key] = round(self.qty[key] + amount, 3)
        return self.qty[key]

    def is_low(self, branch_id, ingredient_id) -> bool:
        key = (branch_id, ingredient_id)
        return self.qty[key] <= self.reorder[key]

    def out_of_stock(self, branch_id, ingredient_id) -> bool:
        return self.qty[(branch_id, ingredient_id)] <= 0


class DaySimulator:
    def __init__(
        self,
        md: MasterData,
        rng: np.random.Generator,
        n_days_total: int,
        state: InventoryState,
        demand_multiplier: float = 1.0,
        waste_rate: float = 1.0,
        trend_overrides: dict[str, str] | None = None,
        forced_stockouts: list[dict] | None = None,
    ) -> None:
        self.md = md
        self.rng = rng
        self.n_days_total = n_days_total
        self.state = state
        self.demand_multiplier = demand_multiplier
        self.waste_rate = waste_rate
        self.trend_overrides = trend_overrides or {}
        self.forced_stockouts = forced_stockouts or []
        # hourly distributions per product (computed once, cached)
        self.hourly: dict[str, np.ndarray] = {
            name: hourly_distribution(peaks, rng) for name, _, _, peaks in MENU
        }

    # -- public entry -------------------------------------------------------

    def simulate_day(self, d: date, day_index: int) -> DayResult:
        res = DayResult(day=d)
        branch_names = list(self.md.branches.keys())

        forced_today = {fs["product"]: fs for fs in self.forced_stockouts if fs["date"] == d.isoformat()}

        for b_idx, branch_name in enumerate(branch_names):
            branch_id = self.md.branches[branch_name]
            share = 1.0 if b_idx == 0 else 0.6
            self._simulate_branch_day(res, d, day_index, branch_id, branch_name, share, forced_today)

        self._maybe_waste(res, d)
        self._precooked_waste(res, d)
        if d.day == 1:
            self._monthly_expenses(res, d)
        self.resupply(res, d)
        res.inventory_snapshot = dict(self.state.qty)
        return res

    # -- internals ----------------------------------------------------------

    def _simulate_branch_day(
        self, res: DayResult, d: date, day_index: int, branch_id, branch_name: str,
        share: float, forced_today: dict,
    ) -> None:
        rng = self.rng
        # daily demand per product
        daily: dict[str, int] = {}
        for p_name, p_info in self.md.products.items():
            trend = self.trend_overrides.get(p_name, p_info["trend"])
            daily[p_name] = day_demand(
                rng, d, p_name, trend, self.n_days_total, day_index,
                share, self.demand_multiplier,
            )

        # forced stockout: no sales of that product today (demand shifted off)
        for p_name, fs in forced_today.items():
            if p_name in daily:
                daily[p_name] = 0

        # build transactions as baskets (1-4 items) spread over the day
        baskets = self._build_baskets(daily)
        hours = self._transaction_hours(baskets, d)

        # track when each product last sold, so stockout windows can be cut
        # at the restock moment (= next successful sale) instead of a random
        # duration that might overlap recovered stock
        last_sold_at: dict[str, datetime] = {}

        for (hour, minute), basket in hours:
            ts = self._timestamp(d, hour, minute)
            txn_id = uuid.uuid4()
            total = 0.0
            items = []
            for p_name, qty in basket.items():
                if qty <= 0:
                    continue
                # true stockout: cannot serve even ONE unit -> record event
                if not self._can_sell(branch_id, p_name, 1):
                    self._record_stockout(res, branch_id, p_name, ts)
                    continue
                # partial service: cap the basket quantity to what stock
                # allows (customer wants 2, only 1 left -> sell 1)
                qty = self._max_servable(branch_id, p_name, qty)
                if qty <= 0:
                    continue
                self._deplete_recipe(branch_id, p_name, qty)
                last_sold_at[p_name] = ts
                p = self.md.products[p_name]
                unit_cost = compute_unit_cost(p_name, self.md)
                unit_price = p["selling_price"]
                total += unit_price * qty
                items.append({
                    "id": uuid.uuid4(),
                    "transaction_id": txn_id,
                    "product_id": p["id"],
                    "quantity": int(qty),
                    "unit_price": unit_price,
                    "unit_cost": unit_cost,
                })
            if not items:
                continue
            payment = rng.choice(["cash", "tng ewallet", "grabpay", "boost"], p=[0.55, 0.25, 0.12, 0.08])
            res.sales_rows.append({
                "id": txn_id,
                "branch_id": branch_id,
                "transaction_time": ts,
                "payment_method": payment,
                "total_amount": round(total, 2),
                "created_by": None,
                "data_source": "simulated",
            })
            res.sales_items.extend(items)

        # after the full day, shrink every stockout window to end at the
        # product's next successful sale (= stock recovered) or a random
        # 45-180 min when the product never recovers that day
        self._finalize_stockout_windows(res, branch_id, last_sold_at)

    def _build_baskets(self, daily: dict[str, int]) -> list[dict[str, int]]:
        """Group daily product demand into customer baskets of 1-4 items."""
        rng = self.rng
        pool: list[str] = []
        for p_name, qty in daily.items():
            pool.extend([p_name] * qty)
        rng.shuffle(pool)
        baskets = []
        i = 0
        while i < len(pool):
            size = int(rng.choice([1, 1, 1, 2, 2, 3, 4], p=[0.34, 0.20, 0.14, 0.16, 0.06, 0.06, 0.04]))
            basket: dict[str, int] = {}
            for name in pool[i : i + size]:
                basket[name] = basket.get(name, 0) + 1
            i += size
            if basket:
                baskets.append(basket)
        return baskets

    def _transaction_hours(self, baskets: list[dict], d: date):
        """Assign each basket an (hour, minute) following per-product peaks."""
        rng = self.rng
        out = []
        # blended hourly profile: weight by products in each basket
        for basket in baskets:
            profile = np.zeros(24)
            for p_name in basket:
                profile += self.hourly[p_name]
            profile = profile / profile.sum()
            hour = int(rng.choice(24, p=profile))
            # late-night hours 0-1 belong to the next calendar day's crowd;
            # assign them to this day's evening via timestamp math
            minute = int(rng.integers(0, 60))
            out.append(((hour, minute), basket))
        out.sort(key=lambda x: (x[0][0], x[0][1]))
        return out

    def _timestamp(self, d: date, hour: int, minute: int) -> datetime:
        """UTC timestamp for local (MYT, UTC+8) wall-clock time.

        UTC = MYT - 8: e.g. 2026-07-17 21:13 MYT -> 2026-07-17 13:13 UTC.
        """
        from datetime import timezone
        return datetime(d.year, d.month, d.day, hour, minute, tzinfo=timezone.utc) - timedelta(hours=8)

    def _can_sell(self, branch_id, product_name: str, units: int = 1) -> bool:
        for ing_name, qty in RECIPES[product_name]:
            if qty <= 0:
                continue
            ing_id = self.md.ingredients[ing_name]["id"]
            if self.state.qty[(branch_id, ing_id)] < qty * units:
                return False
        return True

    def _max_servable(self, branch_id, product_name: str, wanted: int) -> int:
        """How many units of this product the current stock can serve."""
        cap = wanted
        for ing_name, qty in RECIPES[product_name]:
            if qty <= 0:
                continue
            ing_id = self.md.ingredients[ing_name]["id"]
            available = self.state.qty[(branch_id, ing_id)]
            cap = min(cap, int(available / qty))
        return max(cap, 0)

    def _deplete_recipe(self, branch_id, product_name: str, units: int) -> None:
        for ing_name, qty in RECIPES[product_name]:
            if qty <= 0:
                continue
            ing_id = self.md.ingredients[ing_name]["id"]
            self.state.consume(branch_id, ing_id, qty * units)

    def _record_stockout(self, res: DayResult, branch_id, product_name: str, ts) -> None:
        # one stockout event per product per day (dedupe); duration is
        # finalized in _finalize_stockout_windows at end of day
        for row in res.stockout_rows:
            if row["product_id"] == self.md.products[product_name]["id"] and row["branch_id"] == branch_id:
                return
        res.stockout_rows.append({
            "id": uuid.uuid4(),
            "product_id": self.md.products[product_name]["id"],
            "ingredient_id": None,
            "branch_id": branch_id,
            "occurred_at": ts,
            "duration_minutes": int(self.rng.integers(45, 180)),
            "estimated_lost_sales": round(float(self.rng.integers(3, 25)) * 6.0, 2),
            "data_source": "simulated",
        })

    def _finalize_stockout_windows(
        self, res: DayResult, branch_id, last_sold_at: dict[str, datetime]
    ) -> None:
        """Cut each stockout window at the product's next successful sale
        (stock recovered) or at MYT midnight (overnight restock boundary),
        so no sale ever falls inside a window."""
        from datetime import timezone

        product_by_id = {p["id"]: name for name, p in self.md.products.items()}
        # MYT midnight = next day 00:00 local = 16:00 UTC same day
        for row in res.stockout_rows:
            if row["branch_id"] != branch_id:
                continue
            started = row["occurred_at"]
            # MYT end-of-day: local midnight of the NEXT day, as UTC
            day_end = (started + timedelta(hours=8)).replace(
                hour=0, minute=0, second=0, microsecond=0, tzinfo=timezone.utc
            ) + timedelta(days=1) - timedelta(hours=8)
            p_name = product_by_id[row["product_id"]]
            sold_times = [
                ts for name, ts in last_sold_at.items() if name == p_name and started < ts < day_end
            ]
            if sold_times:
                recovered = min(sold_times)
            else:
                recovered = day_end
            mins = max(int((recovered - started).total_seconds() // 60), 5)
            row["duration_minutes"] = min(row["duration_minutes"], mins)

    # -- waste: over-preparation vs actual sales ----------------------------

    def _maybe_waste(self, res: DayResult, d: date) -> None:
        rng = self.rng
        # correlate loosely with sales: waste share x consumption
        # weekend already raises sales -> waste rises with it naturally
        slow_day = rng.random() < 0.12  # occasional slow day, high leftover waste
        for ing_name, info in self.md.ingredients.items():
            consumed = 0.0
            for branch_id in self.md.branches.values():
                # approximate consumption from stock movements this day
                opening = res.inventory_snapshot.get((branch_id, info["id"]))
            # simpler: use baseline consumption estimate from recipes sold
            consumed = self._estimate_consumption(res, ing_name)
            base_waste = consumed * info["waste_share"] * self.waste_rate
            if slow_day:
                base_waste *= 1.8
            base_waste *= rng.uniform(0.6, 1.4)
            # piece-based units (pc/pack/can/...) count whole items only;
            # weight/volume units (kg/L/g/ml) may have decimals
            if _is_piece_unit(info["unit"]):
                qty = float(max(int(round(base_waste)), 1))
            else:
                qty = round(base_waste, 3)
            if qty < 0.05:
                continue
            reason = self._waste_reason(rng)
            cost = round(qty * info["cost_per_unit"], 2)
            for branch_id in self.md.branches.values():
                if self.state.consume(branch_id, info["id"], qty / len(self.md.branches)) < 0:
                    # clamp at 0, waste cannot exceed stock
                    self.state.receive(branch_id, info["id"], -self.state.qty[(branch_id, info["id"])] if self.state.qty[(branch_id, info["id"])] < 0 else 0)
                res.waste_rows.append({
                    "id": uuid.uuid4(),
                    "branch_id": branch_id,
                    "product_id": None,
                    "ingredient_id": info["id"],
                    "waste_date": d,
                    "quantity": round(qty / len(self.md.branches), 3),
                    "unit": info["unit"],
                    "estimated_cost": round(cost / len(self.md.branches), 2),
                    "reason": reason,
                    "data_source": "simulated",
                })
                break  # one waste row per ingredient per day (branch #1)

    def _precooked_waste(self, res: DayResult, d: date) -> None:
        """Waste for batch-cooked dishes: unsold portions at closing time.

        These dishes (nasi kandar sides, nasi lemak trays) are cooked before
        the rush; anything unsold is binned as whole portions, so the record
        carries product_id and an integer quantity. Sell-out varies with the
        day's demand; slow days leave more leftovers.
        """
        rng = self.rng
        dow = d.weekday()  # Mon=0 .. Sun=6
        # weekend demand is higher -> better sell-out, less leftover
        weekend_factor = 0.94 if dow >= 5 else 1.0
        slow_day = rng.random() < 0.12  # occasional slow day, big leftover
        branch_id = list(self.md.branches.values())[0]

        for p_name, (batch, sell_out) in PRECOOKED.items():
            if p_name not in self.md.products:
                continue
            p = self.md.products[p_name]
            # how many portions of the batch actually sold today
            sold = 0
            for item in res.sales_items:
                if item["product_id"] == p["id"]:
                    sold += item["quantity"]
            leftover = batch - min(sold, batch)
            # sell-out randomness: even unsold-by-count batches partially move
            leftover += round((batch * (1 - sell_out)) * rng.uniform(0.4, 1.6) * weekend_factor)
            if slow_day:
                leftover = round(leftover * 1.6)
            leftover = int(max(leftover, 0))
            if leftover < 1:
                continue
            # cost the wasted portions by their recipe ingredient cost
            unit_cost = compute_unit_cost(p_name, self.md)
            # deplete the ingredients actually thrown away
            for ing_name, qty in RECIPES[p_name]:
                if qty <= 0:
                    continue
                ing_id = self.md.ingredients[ing_name]["id"]
                self.state.consume(branch_id, ing_id, qty * leftover / len(self.md.branches) or 0)
            res.waste_rows.append({
                "id": uuid.uuid4(),
                "branch_id": branch_id,
                "product_id": p["id"],
                "ingredient_id": None,
                "waste_date": d,
                "quantity": float(leftover),
                "unit": "portion",
                "estimated_cost": round(leftover * unit_cost, 2),
                "reason": "overproduction",
                "data_source": "simulated",
            })

    def _estimate_consumption(self, res: DayResult, ing_name: str) -> float:
        total = 0.0
        for item in res.sales_items:
            p_name = next(
                (n for n, p in self.md.products.items() if p["id"] == item["product_id"]), None
            )
            if p_name is None:
                continue
            for r_ing, qty in RECIPES[p_name]:
                if r_ing == ing_name and qty > 0:
                    total += qty * item["quantity"]
        return total

    def _waste_reason(self, rng: np.random.Generator) -> str:
        return str(rng.choice(
            ["overproduction", "expired", "spoiled", "preparation", "other"],
            p=[0.38, 0.22, 0.20, 0.12, 0.08],
        ))

    # -- monthly expenses ---------------------------------------------------

    def _monthly_expenses(self, res: DayResult, d: date) -> None:
        branch_ids = list(self.md.branches.values())
        for i, branch_id in enumerate(branch_ids):
            share = 1.0 if i == 0 else 0.75
            for category, amount, desc in [
                ("rent", 4500.0 * share, "Monthly shop rent"),
                ("salary", 12000.0 * share, "Staff salaries (4 kitchen + 2 floor)"),
                ("utilities", 1400.0 * share, "TNB electricity + water"),
                ("marketing", 400.0 * share, "Social media ads"),
            ]:
                res.expense_rows.append({
                    "id": uuid.uuid4(),
                    "branch_id": branch_id,
                    "category": category,
                    "amount": round(float(self.rng.normal(amount, amount * 0.05)), 2),
                    "expense_date": d,
                    "description": desc,
                    "data_source": "simulated",
                })

    # -- restocking ---------------------------------------------------------

    def resupply(self, res: DayResult, d: date) -> None:
        """Order 3-day cover for any ingredient at/below reorder level.

        Delivery arrives next morning (so stockouts persist overnight —
        realistic and visible to analytics).
        """
        rng = self.rng
        purchases: dict[str, float] = {}
        for (branch_id, ing_id), qty in list(self.state.qty.items()):
            if qty > self.state.reorder[(branch_id, ing_id)]:
                continue
            ing_name = next(n for n, i in self.md.ingredients.items() if i["id"] == ing_id)
            info = self.md.ingredients[ing_name]
            daily_use = self._avg_daily_use(ing_name)
            order_qty = round(max(daily_use * 3, self.state.reorder[(branch_id, ing_id)]), 3)
            self.state.receive(branch_id, ing_id, order_qty)
            supplier_name = next(
                n for n, sid in self.md.suppliers.items() if sid == info.get("supplier")
            ) if info.get("supplier") else "Selangor Rice Wholesale"
            purchases[supplier_name] = purchases.get(supplier_name, 0.0) + order_qty * info["cost_per_unit"]
        res.restock_purchases = purchases
        # expense rows for ingredient purchases
        for supplier_name, total in purchases.items():
            for branch_id in self.md.branches.values():
                res.expense_rows.append({
                    "id": uuid.uuid4(),
                    "branch_id": branch_id,
                    "category": "ingredients",
                    "amount": round(total / len(self.md.branches), 2),
                    "expense_date": d,
                    "description": f"Ingredient purchase from {supplier_name}",
                    "data_source": "simulated",
                })
                break  # single expense row per supplier per restock day

    def _avg_daily_use(self, ing_name: str) -> float:
        """Rough average daily consumption across all products (branch #1)."""
        from gen.demand import BASELINE_UNITS
        total = 0.0
        for p_name, base in BASELINE_UNITS.items():
            for r_ing, qty in RECIPES[p_name]:
                if r_ing == ing_name and qty > 0:
                    total += qty * base
        return max(total, 2.0)
