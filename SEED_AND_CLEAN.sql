-- Clean orphaned test sales data + seed the demo dataset (45 days).
delete from public.sales_items;
delete from public.sales_transactions;

-- ============================================================
-- Yamcha Corner - Person 3 seed data (45 days)
-- Realistic Malaysian small restaurant, ONE branch.
-- Re-runnable: clears all module tables and regenerates.
-- Deterministic: setseed(42) -> identical data every run.
-- DEV ONLY: truncates everything, including data_source='real'.
-- ============================================================

-- ---------- Clear previous data ----------
truncate public.food_waste_records, public.stock_movements, public.inventory,
  public.product_ingredients, public.products, public.ingredients,
  public.suppliers, public.branches, public.regions
  restart identity cascade;

-- ---------- Master data (fixed UUIDs so re-runs stay stable) ----------

insert into public.regions (id, name, state, population, avg_income_level, lat, lng)
values ('30000000-0000-0000-0000-000000000001', 'Kuala Lumpur',
        'Federal Territory of Kuala Lumpur', 8200000, 'medium', 3.139, 101.687);

insert into public.branches (id, name, region_id)
values ('30000000-0000-0000-0000-000000000002', 'Yamcha Corner Main Outlet',
        '30000000-0000-0000-0000-000000000001');

insert into public.suppliers (id, name, email, phone, payment_terms_days) values
('40000000-0000-0000-0000-000000000001', 'Fresh Farm Poultry Sdn Bhd', 'sales@freshfarmpoultry.com.my', '03-9100 2201', 14),
('40000000-0000-0000-0000-000000000002', 'Selangor Rice Wholesale', 'orders@selrice.com.my', '03-7800 5512', 30),
('40000000-0000-0000-0000-000000000003', 'Green Valley Veg Supply', 'hello@greenvalleyveg.my', '012-335 8890', 30);

-- ingredients: expiry_date on a few items is near today (demo for expiry alert)
insert into public.ingredients (id, name, unit, supplier_id, cost_per_unit, expiry_date) values
('10000000-0000-0000-0000-000000000001', 'Chicken',      'kg',  '40000000-0000-0000-0000-000000000001', 9.50,  current_date + 3),
('10000000-0000-0000-0000-000000000002', 'Rice',         'sack', '40000000-0000-0000-0000-000000000002', 60.00, null),
('10000000-0000-0000-0000-000000000003', 'Eggs',         'tray', null, 12.00, current_date + 25),
('10000000-0000-0000-0000-000000000004', 'Coconut Milk', 'L',   null, 12.00, current_date + 12),
('10000000-0000-0000-0000-000000000005', 'Sambal',       'kg',  null, 15.00, null),
('10000000-0000-0000-0000-000000000006', 'Vegetables',   'kg',  '40000000-0000-0000-0000-000000000003', 5.50,  current_date + 2),
('10000000-0000-0000-0000-000000000007', 'Tea Leaves',   'pack', null, 28.00, null),
('10000000-0000-0000-0000-000000000008', 'Condensed Milk', 'tin', null, 2.80, null);

insert into public.products (id, name, category, selling_price, is_active) values
('20000000-0000-0000-0000-000000000001', 'Nasi Lemak',   'Main Dish', 6.50, true),
('20000000-0000-0000-0000-000000000002', 'Chicken Rice', 'Main Dish', 7.00, true),
('20000000-0000-0000-0000-000000000003', 'Teh Tarik',    'Drinks',    2.50, true),
('20000000-0000-0000-0000-000000000004', 'Mee Goreng',   'Main Dish', 6.00, true);

-- recipes (qty_per_unit = amount needed for ONE unit of the product)
-- products.unit_cost is recalculated automatically by the trigger
insert into public.product_ingredients (product_id, ingredient_id, qty_per_unit) values
('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 0.01), -- nasi lemak: rice (1/100 sack)
('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 0.15), -- chicken
('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', 0.10), -- egg (1/10 tray)
('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000004', 0.05), -- coconut milk
('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000005', 0.03), -- sambal
('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 0.012), -- chicken rice: rice
('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 0.20), -- chicken
('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000006', 0.05), -- vegetables
('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000007', 0.10), -- teh tarik: tea (1/10 pack)
('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000008', 0.08),  -- condensed milk
('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000006', 0.08),  -- mee goreng: veg
('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000003', 0.10),  -- egg
('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 0.05),  -- chicken
('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000005', 0.02);  -- sambal

-- inventory rows: quantity starts at 0, the loop below fills history.
-- reorder_level chosen so that AFTER the 45 days some ingredients end
-- below reorder (perishables) and others above (shelf-stable).
insert into public.inventory (ingredient_id, branch_id, quantity, reorder_level) values
('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 0, 20),   -- chicken (kg)
('10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', 0, 2),    -- rice (sack)
('10000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000002', 0, 8),    -- eggs (tray)
('10000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000002', 0, 4),    -- coconut milk (L)
('10000000-0000-0000-0000-000000000005', '30000000-0000-0000-0000-000000000002', 0, 5),    -- sambal (kg)
('10000000-0000-0000-0000-000000000006', '30000000-0000-0000-0000-000000000002', 0, 6),    -- vegetables (kg)
('10000000-0000-0000-0000-000000000007', '30000000-0000-0000-0000-000000000002', 0, 2),    -- tea leaves (pack)
('10000000-0000-0000-0000-000000000008', '30000000-0000-0000-0000-000000000002', 0, 18);   -- condensed milk (tin)

-- ============================================================
-- 45 days of history.
-- All changes go through apply_stock_change(), so inventory,
-- stock_movements and food_waste_records stay consistent.
--
-- Weekday demand factors (sum over a full week = 7.4):
--   Sun 1.35  Mon 0.85  Tue 0.80  Wed 0.85  Thu 0.90  Fri 1.15  Sat 1.50
-- Weekly delivery tops the balance back up to 7.4 x base_usage,
-- which mathematically guarantees the balance never goes below 0.
-- The last delivery (day 43) tops up to a LOW level for perishables
-- so the demo ends with low-stock alerts for chicken/veg/eggs/coconut.
-- ============================================================

do $$
declare
  v_branch constant uuid := '30000000-0000-0000-0000-000000000002';
  v_chicken constant uuid := '10000000-0000-0000-0000-000000000001';
  v_rice    constant uuid := '10000000-0000-0000-0000-000000000002';
  v_eggs    constant uuid := '10000000-0000-0000-0000-000000000003';
  v_coconut constant uuid := '10000000-0000-0000-0000-000000000004';
  v_veg     constant uuid := '10000000-0000-0000-0000-000000000006';
  v_date date;
  v_dow int;
  v_factor numeric;
  v_consumption numeric;
  v_waste_qty numeric;
  v_out_qty numeric;
  v_target numeric;
  v_delivery numeric;
  v_bal numeric;
  v_reason text;
  r record;
begin
  perform setseed(0.42);  -- deterministic (setseed accepts only -1..1)

  create temp table seed_cfg (
    ingredient_id uuid primary key,
    base numeric(12,3),        -- avg daily consumption at factor 1.0
    par numeric(12,3),         -- weekly top-up level = 7.4 x base
    final_target numeric(12,3),-- last delivery level (low = ends below reorder)
    waste_rate numeric         -- share of consumption that becomes waste
  );

  insert into seed_cfg values
  (v_chicken, 30.5, 225.7,  76.0, 0.04),   -- kg
  (v_rice,    5.4,  40.2,   21.6, 0.005),  -- sack (was 38.0 kg / 25kg sacks)
  (v_eggs,    13.0, 96.2,   32.5, 0.01),   -- tray (30 eggs each)
  (v_coconut,  4.0,  29.6,  10.0, 0.03),   -- L
  ('10000000-0000-0000-0000-000000000005', 3.4, 25.2, 13.6, 0.0),      -- sambal kg
  (v_veg,      7.0,  51.8,  17.5, 0.06),   -- kg
  ('10000000-0000-0000-0000-000000000007', 0.5, 3.7,   2.0, 0.0),     -- tea leaves pack
  ('10000000-0000-0000-0000-000000000008', 12.0, 88.8,  48.0, 0.0);    -- condensed milk tin

  for d in 1..45 loop
    v_date := current_date - (46 - d);  -- day 1 = 45 days ago, day 45 = yesterday
    v_dow := extract(dow from v_date)::int;
    v_factor := case v_dow
      when 0 then 1.35 when 1 then 0.85 when 2 then 0.80 when 3 then 0.85
      when 4 then 0.90 when 5 then 1.15 else 1.50 end;

    for r in select * from seed_cfg order by ingredient_id loop

      -- delivery: every 7th day, top the balance back up to par
      if (d - 1) % 7 = 0 then
        v_target := case when d = 43 then r.final_target else r.par end;
        select coalesce(quantity, 0) into v_bal
        from public.inventory
        where ingredient_id = r.ingredient_id and branch_id = v_branch;
        v_delivery := greatest(v_target - v_bal, 0);
        if v_delivery > 0.01 then
          perform public.apply_stock_change(
            r.ingredient_id, v_branch, 'stock_in', v_delivery,
            'seed: weekly delivery', (v_date + interval '8 hour')::timestamptz);
        end if;
      end if;

      -- daily consumption (weekend factor + small noise, never above factor)
      v_consumption := round((r.base * v_factor * (0.85 + 0.15 * random()))::numeric, 3);

      -- part of consumption becomes waste
      v_waste_qty := round((v_consumption * r.waste_rate * (0.7 + 0.6 * random()))::numeric, 3);

      if v_waste_qty >= 0.05 then
        v_reason := case r.ingredient_id
          when v_chicken then case
            when v_dow in (0, 5, 6) then 'overproduction'
            when random() < 0.4 then 'preparation'
            else 'other' end
          when v_veg then case
            when random() < 0.6 then 'spoiled'
            else 'expired' end
          when v_coconut then 'expired'
          else 'other' end;

        perform public.apply_stock_change(
          r.ingredient_id, v_branch, 'waste', v_waste_qty,
          'seed: ' || v_reason, (v_date + interval '21 hour')::timestamptz);

        insert into public.food_waste_records
          (branch_id, ingredient_id, waste_date, quantity, unit, estimated_cost, reason, data_source, created_at)
        select v_branch, r.ingredient_id, v_date, v_waste_qty, i.unit,
               round(v_waste_qty * i.cost_per_unit, 2), v_reason, 'simulated',
               (v_date + interval '21 hour')::timestamptz
        from public.ingredients i
        where i.id = r.ingredient_id;
      end if;

      -- the rest is normal kitchen usage
      v_out_qty := greatest(v_consumption - v_waste_qty, 0);
      if v_out_qty > 0.01 then
        perform public.apply_stock_change(
          r.ingredient_id, v_branch, 'stock_out', v_out_qty,
          'seed: daily kitchen usage', (v_date + interval '22.5 hour')::timestamptz);
      end if;

    end loop;
  end loop;

  drop table seed_cfg;
end $$;

-- ---------- Quick sanity checks (run separately if you want) ----------
-- select name, selling_price, unit_cost from products;
-- select count(*) as movements from stock_movements;
-- select count(*) as waste_records from food_waste_records;
-- select i.name, inv.quantity, inv.reorder_level
--   from inventory inv join ingredients i on i.id = inv.ingredient_id;
