# Person 3 Module — Merge & Handover Guide

Module: **Products, Ingredients, Recipes, Inventory, Food Waste, Waste Prediction**
Owner: Person 3 (Jimmy24-MY). This doc is for Person 1 (merge/deploy), Person 2
(frontend shell), and Person 4 (analytics/sales).

---

## 1. What I built

| Page | Route | What it does |
|---|---|---|
| Ingredients | `/ingredients` | CRUD, supplier link, cost per unit, expiry badges (`2d left` / `Expired`) |
| Products | `/products` | CRUD, active toggle, margin column; `unit_cost` auto-calculated from recipe |
| Recipes | `/recipes` | Per-product recipe editor; saving a recipe recalculates `products.unit_cost` automatically (DB trigger) |
| Inventory | `/inventory` | Current stock, low-stock badges, Stock In / Stock Out / Adjust dialogs, movement history, demo **Record Sale** dialog |
| Food Waste | `/waste` | 10-second quick log (ingredient, qty, reason quick-buttons, live RM value), filterable history with RM total |
| Waste Prediction | `/waste-prediction` | Tomorrow's expected waste per ingredient: same-weekday average of the past 4–8 weeks, vs last week's actual, sorted by RM value, plain-language suggestions |

All operations go through Postgres RPCs — stock changes, movements, and
inventory updates are atomic and stock can never go below 0.

## 2. Files that belong to my module

```
app/(dashboard)/products/page.tsx
app/(dashboard)/ingredients/page.tsx
app/(dashboard)/recipes/page.tsx
app/(dashboard)/inventory/page.tsx
app/(dashboard)/waste/page.tsx
app/(dashboard)/waste-prediction/page.tsx
types/inventory.ts
sql/01_schema.sql        # tables (runs under supabase/migrations for the team DB)
sql/02_functions.sql     # RPCs + triggers + grants
sql/03_seed.sql          # 45 days of demo data (data_source='simulated')
docs/schema-person3.md
docs/DATA_CONTRACT.md    # shared contract (all 4 teammates)
```

`lib/supabase/client.ts`, `lib/supabase/server.ts`,
`lib/supabase/database.types.ts` are shared plumbing — keep whatever Person 1's
migration version produces; my pages only need the tables/RPCs below to exist.

## 3. Database contract

Table and column names follow `docs/DATA_CONTRACT.md` exactly
(`product_ingredients` = recipe, `food_waste_records` = waste logs,
waste reasons: `overproduction|expired|spoiled|preparation|other`).

My RPCs (in `sql/02_functions.sql`, all granted to `anon` **and** `authenticated`):

- `add_stock(ingredient_id, branch_id, qty, note)` — stock in
- `remove_stock(...)` — manual stock out
- `adjust_stock(...)` — set exact count, records the delta
- `record_waste(...)` — waste: deduct stock + write movement + insert `food_waste_records` (data_source='real') atomically
- `record_sale(product_id, branch_id, qty, note)` — deducts every recipe ingredient atomically
- `create_inventory_row(...)` — init inventory for an ingredient
- Trigger: any recipe or ingredient-cost change recalculates `products.unit_cost`

**Note:** if you re-run `sql/02_functions.sql`, run the whole file — the
`authenticated` grants at the bottom are required (without them every signed-in
query fails with `permission denied`; this bit us once already).

## 4. Merging checklist

1. **SQL**: Person 1's `supabase/migrations/20261203000000_initial_schema.sql`
   already covers my tables. Only my RPCs/triggers need to come from
   `sql/02_functions.sql`. Run it once in SQL editor after the base migration.
2. **Demo data**: run `sql/03_seed.sql` for the demo (45 days, realistic
   weekday waste pattern so the prediction page has signal). It truncates
   `data_source='simulated'` rows only — never touches `real` rows.
3. **Frontend**: my pages live under `app/(dashboard)/` and render inside the
   shared sidebar layout — nothing to re-wire. Replace any temporary layout
   with the team shell; pages are self-contained.
4. **Person 4**: after merging, your `POST /api/bi/sales` should call
   `record_sale()` (or replicate its logic via trigger on `sales_items`) so
   ingredient stock deducts from real sales. The Record Sale dialog on the
   Inventory page is demo-only and can be removed then.
5. **Multi-business support** (if ever needed): add `business_id uuid` to
   `branches`, `products`, `ingredients`, `suppliers`; default everything to
   the one existing branch; thread it through the RPCs. No other changes —
   no column I use is business-scoped today.
6. **Env vars**: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   (publishable key only — service_role key must never ship to the frontend).

## 5. Verified state (as of 2026-12-04)

- Full `next build` passes (TypeScript strict).
- Automated browser test: all 6 pages render with live data; Stock In
  8.78→10.78; overdraw attempt rejected with a clear error and no data saved;
  Record Sale deducts all 5 recipe ingredients exactly; waste quick-log writes
  `real` row and appears in history; prediction shows RM 24.26 for Saturday
  with Chicken on top.
- API-level checks on all RPC guards (negative qty, insufficient stock,
  waste = qty × unit cost at time of logging).
