-- Bulk simulated expense records: many more rows spread over the last
-- 30 days so the charts have dense daily data. Only touches
-- data_source='simulated' rows (never real owner-entered data).
-- Idempotent guard: delete the window's simulated rows first so reruns
-- don't duplicate.

delete from public.expenses
where data_source = 'simulated'
  and expense_date >= current_date - 29
  and recurring_id is null;

insert into public.expenses (branch_id, category, amount, expense_date, description, data_source)
select
  b.id,
  c.category,
  -- random but realistic RM amounts per category
  round((c.lo + random() * (c.hi - c.lo))::numeric, 2),
  current_date - g.day_offset,
  c.descr || ' (auto-generated)',
  'simulated'
from public.branches b
cross join generate_series(0, 29) as g(day_offset)
cross join (values
  ('rent',        300, 700,   'Shop lot rent instalment'),
  ('salary',      200, 500,   'Part-time staff wages'),
  ('utilities',    50, 180,   'TNB electricity usage'),
  ('utilities',    30,  90,   'Water bill usage'),
  ('marketing',    60, 240,   'Social media ads'),
  ('marketing',    40, 150,   'Foodpanda/Grab promo'),
  ('other',        35, 120,   'Cleaning supplies'),
  ('other',        25,  80,   'Packaging materials'),
  ('ingredients',  90, 320,   'Ingredient purchase from Fresh Farm Poultry Sdn Bhd'),
  ('ingredients',  70, 260,   'Ingredient purchase from Spice & Flour Trading'),
  ('ingredients',  80, 300,   'Ingredient purchase from Cold Storage Beef & Fish Sdn Bhd'),
  ('ingredients',  50, 200,   'Ingredient purchase from Green Valley Veg Supply'),
  ('ingredients',  45, 180,   'Ingredient purchase from Fast Food Pack Sdn Bhd'),
  ('ingredients',  40, 160,   'Ingredient purchase from Mamak Beverages Distributor')
) as c(category, lo, hi, descr)
where random() < 0.75;  -- ~75% of slots per day get a row

-- ~30 days x 2 branches x 14 categories x 0.75 ≈ 600+ rows
