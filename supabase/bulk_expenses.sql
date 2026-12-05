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
  c.descr,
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
  -- other: ~RM 25-70/day -> smallest slice
  ('other',        25,  70,   'Cleaning supplies'),
  ('other',        20,  50,   'Packaging materials')
) as c(category, lo, hi, descr)
where random() < 0.85;  -- ~85% of slots per day get a row

-- Ingredient purchases (COGS, own section on the page): ~36 rows per
-- supplier, spread across EVERY ingredient that supplier supplies, with
-- real units and amounts (qty x cost_per_unit), over the last 30 days.
insert into public.expenses (branch_id, category, amount, expense_date, description, data_source)
select
  b.id,
  'ingredients',
  round((qty.q * i.cost_per_unit)::numeric, 2),
  current_date - ((g.n % 6)::int),  -- last 6 days: inside the current month
  'Ingredient purchase from ' || s.name || ': ' || i.name
    || ' (' || round(qty.q::numeric, 1) || ' ' || i.unit || ')',
  'simulated'
from public.suppliers s
join public.ingredients i on i.supplier_id = s.id
cross join generate_series(1, 36) as g(n)
cross join (select id from public.branches order by id limit 1) b
cross join lateral (select 3 + random() * 12 as q) qty
where (g.n - 1) % 2 = 1;  -- alternate days so dates spread out
