# SHARED DATA CONTRACT (do not rename or retype columns without telling all 4 teammates)

General rules: UUID primary keys; timestamps are timestamptz stored in UTC but bucketed in Asia/Kuala_Lumpur; currency MYR with numeric(12,2); every transactional table has data_source text CHECK IN ('real','simulated') and created_at.

## Master data (Person 3 owns content, Person 1 owns migration)

- regions(id, name, state, population, avg_income_level, lat, lng)
- branches(id, name, region_id)
- products(id, name, category, selling_price, unit_cost, is_active)
- suppliers(id, name, email, phone, payment_terms_days)
- ingredients(id, name, unit, supplier_id)
- product_ingredients(product_id, ingredient_id, qty_per_unit)   -- recipe
- inventory(id, ingredient_id, branch_id, quantity, reorder_level, updated_at)

## Transactional data (written by Person 3's generator for simulated rows; by Person 4's POST /api/bi/sales for real rows)

- sales_transactions(id, branch_id, transaction_time, payment_method, total_amount, created_by, data_source)
- sales_items(id, transaction_id, product_id, quantity, unit_price, unit_cost)
- expenses(id, branch_id, category [rent|salary|utilities|ingredients|marketing|other], amount, expense_date, description, data_source)
- supplier_invoices(id, supplier_id, branch_id, invoice_date, due_date, amount, paid_date nullable, status [pending|paid|overdue], data_source)
- stockout_events(id, product_id, ingredient_id nullable, branch_id, occurred_at, duration_minutes, estimated_lost_sales, data_source)
- food_waste_records(id, branch_id, product_id nullable, ingredient_id nullable, waste_date, quantity, unit, estimated_cost, reason [overproduction|expired|spoiled|preparation|other], data_source)

## Consistency rules the data MUST satisfy (Person 4's analytics depend on these)

1. sales_transactions.total_amount = SUM(sales_items.quantity * unit_price) for that transaction.
2. sales_items.unit_price and unit_cost are copied from products at the time of sale.
3. Every foreign key resolves; no orphan rows.
4. A stockout_event occurs only when inventory for the product's ingredients (via product_ingredients) hit zero, and no sales of that product occur during the stockout window.
5. Supplier invoices: due_date = invoice_date + suppliers.payment_terms_days; status 'overdue' only if due_date < today and paid_date is null; paid_date may be later than due_date (late payment).
6. Daily food waste should be loosely correlated with over-preparation vs actual sales (not random noise).
7. Simulated data never overwrites rows with data_source='real'.
