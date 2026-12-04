-- ============================================================
-- 02 - RPC API functions (public, called from the frontend)
-- Depends on 01_schema.sql
-- ============================================================

-- record_waste: log waste + deduct stock + write movement, atomically.
-- Writes to the contract table food_waste_records (data_source='real').
create or replace function public.record_waste(
  p_ingredient_id uuid,
  p_branch_id uuid,
  p_quantity numeric,
  p_reason text,
  p_waste_date date default current_date,
  p_note text default null
)
returns public.food_waste_records
language plpgsql
set search_path = public
as $$
declare
  v_waste public.food_waste_records;
  v_unit text;
  v_unit_cost numeric;
  v_balance numeric;
begin
  if p_reason not in ('overproduction', 'expired', 'spoiled', 'preparation', 'other') then
    raise exception 'Invalid waste reason: %', p_reason;
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Waste quantity must be greater than 0';
  end if;

  select unit, cost_per_unit into v_unit, v_unit_cost
  from public.ingredients where id = p_ingredient_id;
  if not found then
    raise exception 'Ingredient not found';
  end if;

  -- raises on insufficient stock
  v_balance := public.apply_stock_change(
    p_ingredient_id, p_branch_id, 'waste', p_quantity,
    coalesce('waste: ' || p_reason, p_note)
  );

  insert into public.food_waste_records
    (branch_id, ingredient_id, waste_date, quantity, unit, estimated_cost, reason, data_source)
  values
    (p_branch_id, p_ingredient_id, p_waste_date, p_quantity, v_unit,
     round(p_quantity * v_unit_cost, 2), p_reason, 'real')
  returning * into v_waste;

  return v_waste;
end;
$$;

-- add_stock: receive ingredients from a supplier.
create or replace function public.add_stock(
  p_ingredient_id uuid,
  p_branch_id uuid,
  p_quantity numeric,
  p_note text default null
)
returns numeric
language plpgsql
set search_path = public
as $$
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Stock-in quantity must be greater than 0';
  end if;

  return public.apply_stock_change(p_ingredient_id, p_branch_id, 'stock_in', p_quantity, p_note);
end;
$$;

-- remove_stock: manual stock out (not waste, not sale).
create or replace function public.remove_stock(
  p_ingredient_id uuid,
  p_branch_id uuid,
  p_quantity numeric,
  p_note text default null
)
returns numeric
language plpgsql
set search_path = public
as $$
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Stock-out quantity must be greater than 0';
  end if;

  return public.apply_stock_change(p_ingredient_id, p_branch_id, 'stock_out', p_quantity, p_note);
end;
$$;

-- adjust_stock: set the balance to an exact value (stock count correction).
-- The movement row records the difference, not the new balance.
create or replace function public.adjust_stock(
  p_ingredient_id uuid,
  p_branch_id uuid,
  p_new_quantity numeric,
  p_note text default null
)
returns numeric
language plpgsql
set search_path = public
as $$
declare
  v_current numeric;
  v_delta numeric;
  v_type text;
begin
  if p_new_quantity is null or p_new_quantity < 0 then
    raise exception 'New quantity cannot be negative';
  end if;

  select quantity into v_current from public.inventory
  where ingredient_id = p_ingredient_id and branch_id = p_branch_id;
  if not found then
    raise exception 'No inventory row for this ingredient and branch. Add stock first.';
  end if;

  v_delta := p_new_quantity - v_current;
  if v_delta = 0 then
    return v_current;
  end if;

  -- adjustment direction as movement type keeps stock_out/sale semantics simple
  v_type := case when v_delta > 0 then 'adjustment' else 'adjustment' end;

  return public.apply_stock_change(
    p_ingredient_id, p_branch_id, v_type, abs(v_delta), p_note
  );
end;
$$;

-- create_inventory_row: initialise inventory for an ingredient at a branch
-- (also used by the seed script). Does not write a movement.
create or replace function public.create_inventory_row(
  p_ingredient_id uuid,
  p_branch_id uuid,
  p_quantity numeric default 0,
  p_reorder_level numeric default 0
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into public.inventory (ingredient_id, branch_id, quantity, reorder_level)
  values (p_ingredient_id, p_branch_id, p_quantity, p_reorder_level)
  on conflict (ingredient_id, branch_id)
  do update set quantity = excluded.quantity, reorder_level = excluded.reorder_level
  returning id into v_id;
  return v_id;
end;
$$;

-- record_sale (TEMPORARY, demo only - Person 3's module).
-- After merging, Person 4's sales_items should trigger this logic instead
-- (call it from POST /api/bi/sales or a trigger on sales_items).
-- Deducts ingredients via the product's recipe, atomically. Fails if any
-- ingredient would go below 0.
create or replace function public.record_sale(
  p_product_id uuid,
  p_branch_id uuid,
  p_quantity integer,
  p_note text default null
)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_balance numeric;
  v_total_cost numeric := 0;
  v_ingredient record;
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Sale quantity must be greater than 0';
  end if;

  for v_ingredient in
    select pi.ingredient_id, pi.qty_per_unit * p_quantity as total_qty
    from public.product_ingredients pi
    where pi.product_id = p_product_id
  loop
    v_balance := public.apply_stock_change(
      v_ingredient.ingredient_id, p_branch_id, 'sale', v_ingredient.total_qty,
      coalesce(p_note, 'sale of product ' || p_product_id)
    );
    v_total_cost := v_total_cost + v_ingredient.total_qty * (
      select cost_per_unit from public.ingredients where id = v_ingredient.ingredient_id
    );
  end loop;

  return jsonb_build_object(
    'product_id', p_product_id,
    'quantity', p_quantity,
    'total_cost', round(v_total_cost, 2)
  );
end;
$$;

-- ============================================================
-- Auto-update products.unit_cost from the recipe
-- products.unit_cost = SUM(qty_per_unit * ingredients.cost_per_unit)
-- Runs automatically whenever a recipe row or ingredient cost changes.
-- ============================================================

create or replace function public.recalc_product_unit_cost(p_product_id uuid)
returns void
language sql
as $$
  update public.products p
  set unit_cost = coalesce((
    select round(sum(pi.qty_per_unit * i.cost_per_unit), 2)
    from public.product_ingredients pi
    join public.ingredients i on i.id = pi.ingredient_id
    where pi.product_id = p_product_id
  ), 0)
  where p.id = p_product_id;
$$;

-- Trigger: recipe rows change -> recalc that product
create or replace function public.trg_recalc_recipe()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  perform public.recalc_product_unit_cost(
    coalesce(new.product_id, old.product_id)
  );
  return coalesce(new, old);
end;
$$;

drop trigger if exists product_ingredients_recalc on public.product_ingredients;
create trigger product_ingredients_recalc
after insert or update or delete
on public.product_ingredients
for each row execute function public.trg_recalc_recipe();

-- Trigger: ingredient cost changes -> recalc every product using it
create or replace function public.trg_recalc_ingredient_cost()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  perform public.recalc_product_unit_cost(pi.product_id)
  from public.product_ingredients pi
  where pi.ingredient_id = coalesce(new.id, old.id);
  return coalesce(new, old);
end;
$$;

drop trigger if exists ingredients_cost_recalc on public.ingredients;
create trigger ingredients_cost_recalc
after update of cost_per_unit
on public.ingredients
for each row execute function public.trg_recalc_ingredient_cost();

-- ============================================================
-- RLS: enabled on all business tables, authenticated-only access.
-- (The old dev-only block here disabled RLS and granted anon full
-- access — the live Security Advisor flagged all 9 tables for it.
-- See supabase/migrations/20261204000001_enable_rls.sql, which also
-- revokes the anon grants on the shared project.)
-- ============================================================

alter table public.regions enable row level security;
alter table public.branches enable row level security;
alter table public.suppliers enable row level security;
alter table public.products enable row level security;
alter table public.ingredients enable row level security;
alter table public.product_ingredients enable row level security;
alter table public.inventory enable row level security;
alter table public.stock_movements enable row level security;
alter table public.food_waste_records enable row level security;

drop policy if exists "regions: authenticated full access" on public.regions;
drop policy if exists "branches: authenticated full access" on public.branches;
drop policy if exists "suppliers: authenticated full access" on public.suppliers;
drop policy if exists "products: authenticated full access" on public.products;
drop policy if exists "ingredients: authenticated full access" on public.ingredients;
drop policy if exists "product_ingredients: authenticated full access" on public.product_ingredients;
drop policy if exists "inventory: authenticated full access" on public.inventory;
drop policy if exists "stock_movements: authenticated full access" on public.stock_movements;
drop policy if exists "food_waste_records: authenticated full access" on public.food_waste_records;

create policy "regions: authenticated full access"
  on public.regions for all
  to authenticated using (true) with check (true);
create policy "branches: authenticated full access"
  on public.branches for all
  to authenticated using (true) with check (true);
create policy "suppliers: authenticated full access"
  on public.suppliers for all
  to authenticated using (true) with check (true);
create policy "products: authenticated full access"
  on public.products for all
  to authenticated using (true) with check (true);
create policy "ingredients: authenticated full access"
  on public.ingredients for all
  to authenticated using (true) with check (true);
create policy "product_ingredients: authenticated full access"
  on public.product_ingredients for all
  to authenticated using (true) with check (true);
create policy "inventory: authenticated full access"
  on public.inventory for all
  to authenticated using (true) with check (true);
create policy "stock_movements: authenticated full access"
  on public.stock_movements for all
  to authenticated using (true) with check (true);
create policy "food_waste_records: authenticated full access"
  on public.food_waste_records for all
  to authenticated using (true) with check (true);

-- The dashboard signs in via Supabase Auth, after which all client queries
-- run as authenticated, not anon. The RPCs above are security invoker, so
-- they pass through these policies as the calling user.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on function public.record_waste(uuid, uuid, numeric, text, date, text) to authenticated;
grant execute on function public.add_stock(uuid, uuid, numeric, text) to authenticated;
grant execute on function public.remove_stock(uuid, uuid, numeric, text) to authenticated;
grant execute on function public.adjust_stock(uuid, uuid, numeric, text) to authenticated;
grant execute on function public.create_inventory_row(uuid, uuid, numeric, numeric) to authenticated;
grant execute on function public.record_sale(uuid, uuid, integer, text) to authenticated;
