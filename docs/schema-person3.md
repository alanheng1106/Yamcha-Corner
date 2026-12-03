# Person 3 Module — Database Schema (for Person 2 & Person 4)

Module: Products, Ingredients, Recipes, Inventory, Food Waste, Waste Prediction.
All tables follow the SHARED DATA CONTRACT. Full SQL: `sql/01_schema.sql` (tables)
and `sql/02_functions.sql` (RPCs + triggers).

## Tables

### Master data

| Table | Columns | Notes |
|---|---|---|
| `regions` | id, name, state, population, avg_income_level, lat, lng, created_at | Contract master data |
| `branches` | id, name, region_id → regions, created_at | 1 default branch in dev |
| `suppliers` | id, name, email, phone, payment_terms_days, created_at | Person 1 owns migration, Person 3 owns content |
| `products` | id, name, category, selling_price, unit_cost, is_active, created_at | **unit_cost is auto-calculated from the recipe** (trigger) |
| `ingredients` | id, name, unit, supplier_id → suppliers (nullable), **cost_per_unit** numeric(12,4), expiry_date, created_at | cost_per_unit extra columns beyond contract |
| `product_ingredients` | product_id → products, ingredient_id → ingredients, qty_per_unit, created_at, PK(product_id, ingredient_id) | The recipe table (contract name) |

### State & history

| Table | Columns | Notes |
|---|---|---|
| `inventory` | id, ingredient_id, branch_id, **quantity**, reorder_level, updated_at, UNIQUE(ingredient_id, branch_id) | quantity = CURRENT stock, CHECK ≥ 0 |
| `stock_movements` | id, ingredient_id, branch_id, movement_type ∈ {stock_in, stock_out, adjustment, waste, sale}, quantity, balance_after, unit_cost_snapshot, reference_note, created_at | Person 3's own audit trail; every change writes one row |
| `food_waste_records` | id, branch_id, product_id?, ingredient_id?, waste_date, quantity, unit, estimated_cost, reason ∈ {overproduction, expired, spoiled, preparation, other}, data_source ∈ {real, simulated}, created_at | **Contract table** — Person 4's analytics read this. My UI writes data_source='real'. |

## Business rules enforced in Postgres

1. **Every stock change goes through an RPC** (`add_stock`, `remove_stock`,
   `adjust_stock`, `record_waste`, `record_sale`), which writes a
   `stock_movements` row AND updates `inventory` **in the same transaction**.
   They can never go out of sync.
2. **Stock can never go below 0.** The RPC raises a clear error
   ("Insufficient stock: available X, requested Y") and nothing is saved.
3. **`food_waste_records.estimated_cost` = quantity × ingredient cost_per_unit**
   at the time of the waste event.
4. **`products.unit_cost` is auto-recalculated** whenever a recipe row or an
   ingredient cost changes (triggers on `product_ingredients` and
   `ingredients`). Manual updates are overwritten.
5. `record_sale(product, branch, qty)` deducts each recipe ingredient in one
   atomic call. TEMPORARY for demo — after merging, Person 4's
   `POST /api/bi/sales` should call this RPC (or a trigger on `sales_items`)
   so sales and inventory stay consistent.

## Integration notes for merging

- My `inventory` and master tables are the source of truth for stock.
- `sales_transactions` / `sales_items` are Person 4's; I never write them.
- RLS is currently **disabled** and anon is granted full access (dev only).
  Re-enable + write policies before launch (Person 1).
- If multi-business support is needed later: add `business_id uuid` to
  `branches`, `products`, `ingredients` (+ to the unique key on inventory)
  and pass it through the RPCs — no contract columns change.
