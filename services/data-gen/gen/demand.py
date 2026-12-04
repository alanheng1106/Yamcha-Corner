"""Daily demand model: per product quantity of sales per day per branch.

Patterns baked in (ground truth for Person 4's forecasting):
- Weekly seasonality: Fri/Sat/Sun higher (multiplier 1.35/1.5/1.45), Mon lowest (0.85)
- Product trends: 4 growing (+35% over the window), 3 declining (-30%), rest flat
- Public holidays: +40% (mamak crowd on public holidays)
- Payday (1st & 15th of month): +15%
- Gaussian noise: sigma = 15% of the day mean
"""

from __future__ import annotations

from datetime import date

import numpy as np

WEEKDAY_MULT = {0: 0.85, 1: 0.95, 2: 1.00, 3: 1.05, 4: 1.35, 5: 1.50, 6: 1.45}

TREND_RATE = {"up": 0.35, "down": -0.30, "flat": 0.0}

# Baseline daily units at branch #1 (branch #2 gets ~60% of it)
BASELINE_UNITS = {
    # mamak breakfast
    "Roti Canai": 110, "Roti Telur": 45, "Roti Tisu": 30, "Thosai": 30,
    "Chapati": 25, "Murtabak": 20,
    # mamak rice & noodles
    "Nasi Lemak": 60, "Nasi Kandar Plate": 25, "Nasi Goreng": 50,
    "Nasi Goreng Kampung": 35, "Nasi Ayam Penyet": 30, "Mee Goreng Mamak": 45,
    "Maggi Goreng": 40, "Kuey Teow Goreng": 35, "Bihun Goreng": 30,
    "Ayam Goreng": 35,
    # fast food & western (evening-leaning)
    "Chicken Burger": 45, "Double Cheese Burger": 25, "Beef Burger": 30,
    "Hotdog": 20, "French Fries": 80, "Fried Chicken Bucket (8pc)": 8,
    "Chicken Chop": 25, "Fish and Chips": 18, "Aglio Olio": 15,
    "Spaghetti Bolognese": 18,
    # drinks & dessert
    "Teh Tarik": 180, "Kopi O": 120, "Milo Ais": 60, "Teh O Ais": 55,
    "Iced Lemon Tea": 50, "Soda": 40, "Ice Cream Sundae": 25,
}

# Fixed dates so every run has identical bumps (window 2026-07 to 2026-12)
HOLIDAYS = {
    date(2026, 7, 20), date(2026, 8, 31), date(2026, 9, 13),
    date(2026, 10, 20), date(2026, 11, 8), date(2026, 12, 25),
}


def day_demand(
    rng: np.random.Generator,
    d: date,
    product: str,
    trend: str,
    n_days_total: int,
    day_index: int,
    branch_share: float,
    demand_multiplier: float = 1.0,
) -> int:
    """Expected units of `product` sold on date `d` at a given branch."""
    base = BASELINE_UNITS[product] * branch_share

    # linear trend across the whole window (index 0 .. n-1)
    progress = day_index / max(n_days_total - 1, 1)
    trend_mult = 1.0 + TREND_RATE[trend] * progress

    weekday_mult = WEEKDAY_MULT[d.weekday()]

    holiday_mult = 1.40 if d in HOLIDAYS else 1.0
    payday_mult = 1.15 if d.day in (1, 15) else 1.0

    mean = (
        base * trend_mult * weekday_mult * holiday_mult * payday_mult
        * demand_multiplier
    )
    # Gaussian noise, floored at 0
    qty = rng.normal(mean, max(mean * 0.15, 1.0))
    return max(int(round(qty)), 0)


def hourly_distribution(peaks: list[tuple[int, int]], rng: np.random.Generator) -> np.ndarray:
    """Per-hour share of a day's sales, built from peak windows.

    peaks: list of (start_hour, end_hour) windows (end may wrap past midnight).
    Returns a 24-element array summing to 1.
    """
    weights = np.full(24, 0.35, dtype=float)
    for start, end in peaks:
        h = start
        while h != end:
            weights[h % 24] += 1.0
            h = (h + 1) % 24
    weights = weights + rng.uniform(0, 0.05, 24)
    return weights / weights.sum()
