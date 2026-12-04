"""Configuration for the data generator (env-driven, no secrets in code)."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

# Timezone for all day/hour logic (contract rule)
TZ = "Asia/Kuala_Lumpur"

DEFAULT_SEED = int(os.getenv("SEED", "42"))
DEFAULT_DAYS = 150

DATABASE_URL = os.getenv("DATABASE_URL", "")

# Master data knobs -----------------------------------------------------------
# 12-15 default mamak items; selling_price/unit_cost follow "cost = 40-60% of price"
MENU = [
    # (name, category, selling_price RM, peak windows)
    ("Roti Canai", "Breakfast", 2.00, [(6, 10), (22, 1)]),
    ("Teh Tarik", "Drinks", 2.50, [(6, 10), (15, 17), (22, 1)]),
    ("Nasi Lemak", "Rice", 6.00, [(11, 14)]),
    ("Mee Goreng Mamak", "Noodles", 7.00, [(11, 14), (19, 22)]),
    ("Maggi Goreng", "Noodles", 6.50, [(19, 1)]),
    ("Nasi Goreng", "Rice", 7.00, [(11, 14), (19, 22)]),
    ("Murtabak", "Breakfast", 8.00, [(18, 22)]),
    ("Kopi O", "Drinks", 2.00, [(6, 10)]),
    ("Milo Ais", "Drinks", 3.50, [(12, 17), (22, 1)]),
    ("Teh O Ais", "Drinks", 2.50, [(12, 17)]),
    ("Ayam Goreng", "Rice", 8.50, [(11, 14), (17, 20)]),
    ("Roti Telur", "Breakfast", 3.00, [(6, 10), (22, 1)]),
    ("Nasi Kandar Plate", "Rice", 12.00, [(11, 14), (19, 22)]),
    ("Thosai", "Breakfast", 2.50, [(6, 10)]),
    ("Chapati", "Breakfast", 2.50, [(6, 10)]),
]

# Products that are cooked in a daily BATCH before the rush (nasi kandar
# sides, nasi lemak trays, fried chicken) — unsold portions are thrown away,
# so waste is recorded per product portion (integer). Order-to-cook items
# (maggi goreng, roti canai, drinks) waste raw ingredients instead.
PRECOOKED = {
    # product name: (batch_size portions, sell-out share 0-1)
    # waste = batch x (1 - sell_out) roughly; sell_out varies daily.
    "Nasi Kandar Plate": (40, 0.90),
    "Nasi Lemak": (60, 0.88),
    "Ayam Goreng": (50, 0.86),
}

INGREDIENTS = [
    # (name, unit, cost RM/unit, shelf_life_days, waste_share)
    # waste_share = share of daily consumption that becomes waste (higher = more wasteful)
    ("Chicken", "kg", 9.50, 3, 0.060),
    ("Rice", "kg", 3.20, 180, 0.012),
    ("Eggs", "pc", 0.55, 21, 0.030),
    ("Coconut Milk", "L", 11.40, 5, 0.020),
    ("Sambal", "kg", 7.00, 14, 0.010),
    ("Vegetables", "kg", 5.40, 4, 0.050),
    ("Tea Leaves", "kg", 28.00, 365, 0.008),
    ("Condensed Milk", "can", 2.10, 365, 0.008),
    ("Wheat Flour", "kg", 2.80, 180, 0.015),
    ("Maggi Noodles", "pack", 1.30, 120, 0.010),
    ("Milo Powder", "kg", 18.00, 365, 0.008),
    ("Ghee", "kg", 24.00, 90, 0.010),
    ("Curry Powder", "kg", 15.00, 200, 0.008),
    ("Mutton", "kg", 32.00, 3, 0.040),
]

# Products trending up / down over the backfill (analytics must detect these)
TREND_UP = ["Nasi Kandar Plate", "Maggi Goreng", "Milo Ais", "Roti Telur"]
TREND_DOWN = ["Chapati", "Thosai", "Murtabak"]

SUPPLIERS = [
    # (name, email, phone, payment_terms_days, lateness behaviour)
    # "on_time": always paid on due date; "sometimes": 25% late 5-10d; "often": 60% late 10-20d
    ("Fresh Farm Poultry Sdn Bhd", "sales@freshfarmpoultry.com.my", "03-9100 2201", 14, "on_time"),
    ("Selangor Rice Wholesale", "orders@selrice.com.my", "03-7800 5512", 30, "sometimes"),
    ("Green Valley Veg Supply", "hello@greenvalleyveg.my", "012-335 8890", 30, "often"),
    ("Mamak Beverages Distributor", "sales@mamakbev.com.my", "03-2288 1177", 21, "sometimes"),
    ("Spice & Flour Trading", "orders@spiceflour.my", "03-4455 9910", 14, "on_time"),
]

REGION = ("Kuala Lumpur", "Federal Territory of Kuala Lumpur", 8200000, "medium", 3.139, 101.687)
BRANCHES = ["Yamcha Corner Main Outlet", "Yamcha Corner Bangsar South"]

# Malaysian public holidays + payday bumps during a typical 150-day window
HOLIDAY_NAMES = ["Awal Muharram", "Deepavali", "Christmas Day", "New Year's Day", "Thaipusam", "Labour Day"]

CONTRACT_TABLES = [
    "regions", "branches", "suppliers", "products", "ingredients",
    "product_ingredients", "inventory",
    "sales_transactions", "sales_items", "expenses", "supplier_invoices",
    "stockout_events", "food_waste_records",
]
