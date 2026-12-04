-- Adds covering indexes for the foreign keys flagged by the Security
-- Advisor's unindexed_foreign_keys lint (Info tab, 2026-12-05).
--
-- The live database was built from sql/01_schema.sql, which has no
-- create-index statements (only supabase/migrations/ has them, and that
-- migration was never applied to this project). FK columns without an
-- index force full-table scans when Postgres validates deletes/updates
-- on the referenced row, and slow down per-branch / per-ingredient
-- filters that the dashboard and BI queries run constantly.
--
-- Idempotent: if not exists on every statement.
-- Tables marked LIVE-ONLY (expenses, stockout_events, supplier_invoices)
-- exist just in the project, not in this repo.

create index if not exists branches_region_id_idx on public.branches (region_id);

create index if not exists ingredients_supplier_id_idx on public.ingredients (supplier_id);

create index if not exists inventory_branch_id_idx on public.inventory (branch_id);
create index if not exists inventory_ingredient_id_idx on public.inventory (ingredient_id);

create index if not exists product_ingredients_ingredient_id_idx on public.product_ingredients (ingredient_id);

create index if not exists sales_transactions_branch_id_idx on public.sales_transactions (branch_id);

create index if not exists sales_items_product_id_idx on public.sales_items (product_id);
create index if not exists sales_items_transaction_id_idx on public.sales_items (transaction_id);

create index if not exists stock_movements_branch_id_idx on public.stock_movements (branch_id);
create index if not exists stock_movements_ingredient_id_idx on public.stock_movements (ingredient_id);
create index if not exists stock_movements_created_at_idx on public.stock_movements (created_at);

create index if not exists food_waste_records_branch_id_idx on public.food_waste_records (branch_id);
create index if not exists food_waste_records_ingredient_id_idx on public.food_waste_records (ingredient_id);
create index if not exists food_waste_records_product_id_idx on public.food_waste_records (product_id);
create index if not exists food_waste_records_waste_date_idx on public.food_waste_records (waste_date);

create index if not exists products_is_active_idx on public.products (is_active);

-- LIVE-ONLY tables below this line.
create index if not exists expenses_branch_id_idx on public.expenses (branch_id);
create index if not exists stockout_events_branch_id_idx on public.stockout_events (branch_id);
create index if not exists stockout_events_ingredient_id_idx on public.stockout_events (ingredient_id);
create index if not exists stockout_events_product_id_idx on public.stockout_events (product_id);
create index if not exists supplier_invoices_branch_id_idx on public.supplier_invoices (branch_id);
create index if not exists supplier_invoices_supplier_id_idx on public.supplier_invoices (supplier_id);
create index if not exists supplier_notifications_ingredient_id_idx on public.supplier_notifications (ingredient_id);
