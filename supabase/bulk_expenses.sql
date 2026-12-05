-- Bulk simulated expense records: many rows spread over the last
-- 30 days so the charts have dense daily data. Only touches
-- data_source='simulated' rows (never real owner-entered data).
-- Idempotent guard: delete the window's simulated rows first so reruns
-- don't duplicate.
--
-- Category weights follow a realistic F&B cost structure (rent and
-- salary dominate; utilities/marketing/other are clearly smaller), so
-- the category pie has a readable hierarchy instead of near-equal
-- slices. Ingredients stay the largest group overall (COGS).

delete from public.expenses
where data_source = 'simulated'
  and expense_date >= current_date - 29
  and recurring_id is null;

insert into public.expenses (branch_id, category, amount, expense_date, description, data_source)
select
  b.id,
  c.category,
  round((c.lo + random() * (c.hi - c.lo))::numeric, 2),
  current_date - g.day_offset,
  c.descr || ' (auto-generated)',
  'simulated'
from public.branches b
cross join generate_series(0, 29) as g(day_offset)
cross join (values
  -- rent: ~RM 500-900/day across branches -> clearly the top slice
  ('rent',        500, 900,   'Shop lot rent instalment'),
  -- salary: ~RM 300-500/day -> solid second slice
  ('salary',      300, 500,   'Part-time staff wages'),
  -- utilities: ~RM 60-160/day -> small slice
  ('utilities',    60, 160,   'TNB electricity usage'),
  ('utilities',    30,  70,   'Water bill usage'),
  -- marketing: ~RM 50-130/day -> small slice
  ('marketing',    50, 130,   'Social media ads'),
  ('marketing',    30,  80,   'Foodpanda/Grab promo'),
  -- other: ~RM 25-70/day -> smallest slice
  ('other',        25,  70,   'Cleaning supplies'),
  ('other',        20,  50,   'Packaging materials'),
  -- ingredients (COGS, own section on the page): heaviest group
  ('ingredients', 120, 420,   'Ingredient purchase from Fresh Farm Poultry Sdn Bhd'),
  ('ingredients',  90, 330,   'Ingredient purchase from Spice & Flour Trading'),
  ('ingredients', 100, 400,   'Ingredient purchase from Cold Storage Beef & Fish Sdn Bhd'),
  ('ingredients',  60, 260,   'Ingredient purchase from Green Valley Veg Supply'),
  ('ingredients',  55, 240,   'Ingredient purchase from Fast Food Pack Sdn Bhd'),
  ('ingredients',  50, 220,   'Ingredient purchase from Mamak Beverages Distributor')
) as c(category, lo, hi, descr)
where random() < 0.85;  -- ~85% of slots per day get a row
