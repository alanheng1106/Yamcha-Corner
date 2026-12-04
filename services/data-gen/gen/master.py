"""Master data generator: regions, branches, suppliers, products, ingredients,
recipes, and starting inventory.

All UUIDs are derived deterministically from a fixed namespace so every run
with the same seed produces identical rows (teammates get identical data).
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field

import numpy as np

from gen.config import (
    BRANCHES, INGREDIENTS, MENU, REGION, SUPPLIERS, TREND_DOWN, TREND_UP,
)

NS = uuid.UUID("a0000000-0000-4000-8000-000000000000")


def stable_uuid(label: str) -> uuid.UUID:
    return uuid.uuid5(NS, label)


@dataclass
class MasterData:
    region_id: uuid.UUID
    region_row: tuple
    branches: dict[str, uuid.UUID] = field(default_factory=dict)  # name -> id
    suppliers: dict[str, uuid.UUID] = field(default_factory=dict)  # name -> id
    supplier_behaviour: dict[str, str] = field(default_factory=dict)
    products: dict[str, dict] = field(default_factory=dict)  # name -> row info
    ingredients: dict[str, dict] = field(default_factory=dict)


def generate_master_data(rng: np.random.Generator) -> MasterData:
    md = MasterData(region_id=stable_uuid("region-kl"), region_row=REGION)

    for name in BRANCHES:
        md.branches[name] = stable_uuid(f"branch-{name}")

    for name, email, phone, terms, behaviour in SUPPLIERS:
        md.suppliers[name] = stable_uuid(f"supplier-{name}")
        md.supplier_behaviour[name] = behaviour

    for name, category, price, _peaks in MENU:
        md.products[name] = {
            "id": stable_uuid(f"product-{name}"),
            "category": category,
            "selling_price": price,
            "trend": "up" if name in TREND_UP else ("down" if name in TREND_DOWN else "flat"),
        }

    for name, unit, cost, shelf_life, waste_share in INGREDIENTS:
        md.ingredients[name] = {
            "id": stable_uuid(f"ingredient-{name}"),
            "unit": unit,
            "cost_per_unit": cost,
            "shelf_life_days": shelf_life,
            "waste_share": waste_share,
            # supplier assignment: nearest plausible supplier category
            "supplier": _supplier_for(name, md),
        }

    return md


def _supplier_for(ingredient_name: str, md: MasterData) -> uuid.UUID | None:
    poultry = {"Chicken", "Eggs", "Mutton"}
    veg = {"Vegetables", "Coconut Milk", "Sambal", "Curry Powder", "Lemon", "Garlic", "Potatoes", "Anchovies"}
    bevs = {"Tea Leaves", "Condensed Milk", "Milo Powder", "Milk", "Ice Cream", "Soda Syrup", "Butter"}
    grain = {"Rice", "Wheat Flour", "Maggi Noodles", "Ghee", "Kuey Teow", "Bihun", "Spaghetti Pasta", "Tomato Sauce"}
    meat = {"Beef", "Fish"}
    fastfood = {"Cheese Slices", "Burger Buns", "Hotdog Buns", "Sausages", "Black Pepper Sauce", "Olive Oil"}
    mapping = {
        "Fresh Farm Poultry Sdn Bhd": poultry,
        "Green Valley Veg Supply": veg,
        "Mamak Beverages Distributor": bevs,
        "Spice & Flour Trading": grain,
        "Cold Storage Beef & Fish Sdn Bhd": meat,
        "Fast Food Pack Sdn Bhd": fastfood,
    }
    for supplier, items in mapping.items():
        if ingredient_name in items:
            return md.suppliers[supplier]
    return md.suppliers["Selangor Rice Wholesale"]


# ---------------------------------------------------------------------------
# Recipes (qty of each ingredient per ONE unit of product)
# Human-plausible amounts for a mamak kitchen.
# ---------------------------------------------------------------------------

RECIPES: dict[str, list[tuple[str, float]]] = {
    # -- mamak breakfast --
    "Roti Canai": [("Wheat Flour", 0.12), ("Ghee", 0.02), ("Condensed Milk", 0.01)],
    "Roti Telur": [("Wheat Flour", 0.12), ("Ghee", 0.02), ("Eggs", 1.0)],
    "Roti Tisu": [("Wheat Flour", 0.10), ("Ghee", 0.03), ("Condensed Milk", 0.02)],
    "Thosai": [("Rice", 0.10), ("Curry Powder", 0.005)],
    "Chapati": [("Wheat Flour", 0.10), ("Ghee", 0.01)],
    "Murtabak": [("Wheat Flour", 0.20), ("Mutton", 0.15), ("Eggs", 1.5), ("Vegetables", 0.04)],
    # -- mamak rice & noodles --
    "Nasi Lemak": [("Rice", 0.20), ("Eggs", 1.0), ("Coconut Milk", 0.05), ("Sambal", 0.03), ("Chicken", 0.15)],
    "Nasi Goreng": [("Rice", 0.25), ("Eggs", 1.0), ("Vegetables", 0.05), ("Chicken", 0.10), ("Curry Powder", 0.005)],
    "Nasi Goreng Kampung": [("Rice", 0.25), ("Eggs", 1.0), ("Vegetables", 0.08), ("Anchovies", 0.05), ("Sambal", 0.02)],
    "Nasi Ayam Penyet": [("Rice", 0.20), ("Chicken", 0.25), ("Vegetables", 0.04), ("Sambal", 0.03)],
    "Mee Goreng Mamak": [("Vegetables", 0.08), ("Eggs", 1.0), ("Chicken", 0.08), ("Curry Powder", 0.005), ("Maggi Noodles", 0.0)],
    "Maggi Goreng": [("Maggi Noodles", 1.0), ("Vegetables", 0.06), ("Eggs", 1.0), ("Curry Powder", 0.005)],
    "Kuey Teow Goreng": [("Kuey Teow", 0.25), ("Eggs", 1.0), ("Vegetables", 0.06), ("Chicken", 0.08)],
    "Bihun Goreng": [("Bihun", 0.22), ("Eggs", 1.0), ("Vegetables", 0.06), ("Chicken", 0.08)],
    "Ayam Goreng": [("Chicken", 0.30), ("Curry Powder", 0.01)],
    "Nasi Kandar Plate": [("Rice", 0.25), ("Chicken", 0.15), ("Vegetables", 0.05), ("Curry Powder", 0.01), ("Coconut Milk", 0.04)],
    # -- fast food --
    "Chicken Burger": [("Burger Buns", 2.0), ("Chicken", 0.15), ("Vegetables", 0.03), ("Cheese Slices", 1.0)],
    "Double Cheese Burger": [("Burger Buns", 3.0), ("Beef", 0.18), ("Cheese Slices", 2.0), ("Vegetables", 0.03)],
    "Beef Burger": [("Burger Buns", 2.0), ("Beef", 0.18), ("Vegetables", 0.03)],
    "Hotdog": [("Hotdog Buns", 2.0), ("Sausages", 2.0), ("Vegetables", 0.02)],
    "French Fries": [("Potatoes", 0.25)],
    "Fried Chicken Bucket (8pc)": [("Chicken", 2.4), ("Curry Powder", 0.05)],
    "Chicken Chop": [("Chicken", 0.35), ("Potatoes", 0.20), ("Vegetables", 0.05), ("Black Pepper Sauce", 0.05)],
    "Fish and Chips": [("Fish", 0.30), ("Potatoes", 0.25), ("Vegetables", 0.04)],
    "Aglio Olio": [("Spaghetti Pasta", 0.20), ("Olive Oil", 0.03), ("Garlic", 0.02), ("Cheese Slices", 0.5)],
    "Spaghetti Bolognese": [("Spaghetti Pasta", 0.20), ("Beef", 0.15), ("Tomato Sauce", 0.10), ("Cheese Slices", 0.5)],
    # -- drinks & dessert --
    "Teh Tarik": [("Tea Leaves", 0.008), ("Condensed Milk", 0.08)],
    "Kopi O": [("Tea Leaves", 0.015), ("Condensed Milk", 0.02)],
    "Milo Ais": [("Milo Powder", 0.03), ("Condensed Milk", 0.05)],
    "Teh O Ais": [("Tea Leaves", 0.012), ("Condensed Milk", 0.01)],
    "Iced Lemon Tea": [("Tea Leaves", 0.010), ("Lemon", 0.05), ("Soda Syrup", 0.02)],
    "Soda": [("Soda Syrup", 0.04)],
    "Ice Cream Sundae": [("Ice Cream", 0.15), ("Condensed Milk", 0.02)],
}


def recipe_rows(md: MasterData) -> list[dict]:
    rows = []
    for product_name, items in RECIPES.items():
        for ing_name, qty in items:
            if qty <= 0:
                continue
            rows.append({
                "product_id": md.products[product_name]["id"],
                "ingredient_id": md.ingredients[ing_name]["id"],
                "qty_per_unit": qty,
            })
    return rows


def compute_unit_cost(product_name: str, md: MasterData) -> float:
    return round(
        sum(
            qty * md.ingredients[ing]["cost_per_unit"]
            for ing, qty in RECIPES[product_name]
            if qty > 0
        ),
        2,
    )
