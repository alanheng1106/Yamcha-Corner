-- ============================================-- Yamcha Corner: full schema (single file, idempotent)-- Every policy/type/function is dropped before creation, so the-- file can be re-run on a partially-migrated database.-- ============================================

-- ============ sql/01_schema.sql ============

-- ============================================================
-- Yamcha Corner - Person 3 module schema
-- Products / Ingredients / Recipes / Inventory / Food Waste
-- Follows the SHARED DATA CONTRACT (docs/DATA_CONTRACT.md)
-- Idempotent: safe to run multiple times.
-- ============================================================

-- ---------- Master data ----------

create table if not exists public.regions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  state text not null,
  population integer,
  avg_income_level text,
  lat numeric(9, 6),
  lng numeric(9, 6),
  created_at timestamptz not null default now()
);

create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  region_id uuid references public.regions (id),
  created_at timestamptz not null default now()
);

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  phone text,
  payment_terms_days integer not null default 30 check (payment_terms_days >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text,
  selling_price numeric(12, 2) not null check (selling_price >= 0),
  unit_cost numeric(12, 2) not null default 0 check (unit_cost >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.ingredients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  unit text not null,
  supplier_id uuid references public.suppliers (id),
  cost_per_unit numeric(12, 4) not null check (cost_per_unit >= 0),
  expiry_date date,
  created_at timestamptz not null default now()
);

-- Recipe: how much of each ingredient one unit of a product needs
create table if not exists public.product_ingredients (
  product_id uuid not null references public.products (id) on delete cascade,
  ingredient_id uuid not null references public.ingredients (id) on delete cascade,
  qty_per_unit numeric(12, 4) not null check (qty_per_unit > 0),
  created_at timestamptz not null default now(),
  primary key (product_id, ingredient_id)
);

-- ---------- Current state ----------

create table if not exists public.inventory (
  id uuid primary key default gen_random_uuid(),
  ingredient_id uuid not null references public.ingredients (id) on delete cascade,
  branch_id uuid not null references public.branches (id) on delete cascade,
  quantity numeric(12, 3) not null default 0 check (quantity >= 0),
  reorder_level numeric(12, 3) not null default 0 check (reorder_level >= 0),
  updated_at timestamptz not null default now(),
  unique (ingredient_id, branch_id)
);

-- ---------- History ----------

-- Person 3's own table (not in the shared contract; Person 4 does not read it).
-- One row per stock change. Never updated or deleted, only inserted by RPCs.
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  ingredient_id uuid not null references public.ingredients (id),
  branch_id uuid not null references public.branches (id),
  movement_type text not null check (movement_type in ('stock_in', 'stock_out', 'adjustment', 'waste', 'sale')),
  quantity numeric(12, 3) not null check (quantity > 0),
  balance_after numeric(12, 3) not null check (balance_after >= 0),
  unit_cost_snapshot numeric(12, 4) not null default 0,
  reference_note text,
  created_at timestamptz not null default now()
);

-- Contract table: Person 4's analytics read this.
create table if not exists public.food_waste_records (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id),
  product_id uuid references public.products (id),
  ingredient_id uuid references public.ingredients (id),
  waste_date date not null default current_date,
  quantity numeric(12, 3) not null check (quantity > 0),
  unit text not null,
  estimated_cost numeric(12, 2) not null check (estimated_cost >= 0),
  reason text not null check (reason in ('overproduction', 'expired', 'spoiled', 'preparation', 'other')),
  data_source text not null default 'real' check (data_source in ('real', 'simulated')),
  created_at timestamptz not null default now(),
  check (product_id is not null or ingredient_id is not null)
);

-- ============================================================
-- RPC functions
-- Every stock change goes through one of these so that
-- stock_movements and inventory can never go out of sync
-- and quantity can never go below 0.
-- ============================================================

-- Apply a signed delta to inventory (insert movement + update balance).
-- Internal helper; returns the new balance.
drop function if exists public.apply_stock_change();
create or replace function public.apply_stock_change(
  p_ingredient_id uuid,
  p_branch_id uuid,
  p_movement_type text,
  p_delta numeric,
  p_reference_note text default null,
  p_movement_time timestamptz default now()
)
returns numeric
language plpgsql
set search_path = public
as $$
declare
  v_balance numeric;
  v_unit_cost numeric;
begin
  -- validate movement type
  if p_movement_type not in ('stock_in', 'stock_out', 'adjustment', 'waste', 'sale') then
    raise exception 'Invalid movement type: %', p_movement_type;
  end if;

  -- lock the inventory row so two simultaneous changes cannot race
  select coalesce(i.quantity, 0) into v_balance
  from public.inventory i
  where i.ingredient_id = p_ingredient_id and i.branch_id = p_branch_id
  for update;

  if not found then
    raise exception 'No inventory row for this ingredient and branch. Add stock first.';
  end if;

  if p_movement_type = 'stock_in' then
    v_balance := v_balance + p_delta;
  else
    v_balance := v_balance - p_delta;
  end if;

  if v_balance < 0 then
    raise exception 'Insufficient stock: available %, requested %',
      (select quantity from public.inventory where ingredient_id = p_ingredient_id and branch_id = p_branch_id),
      p_delta
      using errcode = 'check_violation';
  end if;

  update public.inventory
  set quantity = v_balance, updated_at = p_movement_time
  where ingredient_id = p_ingredient_id and branch_id = p_branch_id;

  select cost_per_unit into v_unit_cost from public.ingredients where id = p_ingredient_id;

  insert into public.stock_movements
    (ingredient_id, branch_id, movement_type, quantity, balance_after, unit_cost_snapshot, reference_note, created_at)
  values
    (p_ingredient_id, p_branch_id, p_movement_type, abs(p_delta), v_balance, coalesce(v_unit_cost, 0), p_reference_note, p_movement_time);

  return v_balance;
end;
$$;

-- ============================================================
-- Indexes for foreign keys (added 2026-12-05 after the Security
-- Advisor flagged unindexed FKs; the live DB was built from this file,
-- which previously had no indexes at all)
-- ============================================================

create index if not exists branches_region_id_idx on public.branches (region_id);
create index if not exists ingredients_supplier_id_idx on public.ingredients (supplier_id);
create index if not exists inventory_ingredient_id_idx on public.inventory (ingredient_id);
create index if not exists inventory_branch_id_idx on public.inventory (branch_id);
create index if not exists product_ingredients_ingredient_id_idx on public.product_ingredients (ingredient_id);
create index if not exists stock_movements_ingredient_id_idx on public.stock_movements (ingredient_id);
create index if not exists stock_movements_branch_id_idx on public.stock_movements (branch_id);
create index if not exists stock_movements_created_at_idx on public.stock_movements (created_at);
create index if not exists food_waste_records_branch_id_idx on public.food_waste_records (branch_id);
create index if not exists food_waste_records_product_id_idx on public.food_waste_records (product_id);
create index if not exists food_waste_records_ingredient_id_idx on public.food_waste_records (ingredient_id);
create index if not exists food_waste_records_waste_date_idx on public.food_waste_records (waste_date);
create index if not exists products_is_active_idx on public.products (is_active);


-- ============ sql/02_functions.sql ============

-- ============================================================
-- 02 - RPC API functions (public, called from the frontend)
-- Depends on 01_schema.sql
-- ============================================================

-- record_waste: log waste + deduct stock + write movement, atomically.
-- Writes to the contract table food_waste_records (data_source='real').
drop function if exists public.record_waste();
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
drop function if exists public.add_stock();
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
drop function if exists public.remove_stock();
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
drop function if exists public.adjust_stock();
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
drop function if exists public.create_inventory_row();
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
drop function if exists public.record_sale();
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

drop function if exists public.recalc_product_unit_cost(uuid);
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
drop trigger if exists product_ingredients_recalc on public.product_ingredients;
drop function if exists public.trg_recalc_recipe();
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
drop trigger if exists ingredients_cost_recalc on public.ingredients;
drop function if exists public.trg_recalc_ingredient_cost();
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

drop policy if exists "regions: authenticated full access" on public.regions;

create policy "regions: authenticated full access"
  on public.regions for all
  to authenticated using (true) with check (true);
drop policy if exists "branches: authenticated full access" on public.branches;
create policy "branches: authenticated full access"
  on public.branches for all
  to authenticated using (true) with check (true);
drop policy if exists "suppliers: authenticated full access" on public.suppliers;
create policy "suppliers: authenticated full access"
  on public.suppliers for all
  to authenticated using (true) with check (true);
drop policy if exists "products: authenticated full access" on public.products;
create policy "products: authenticated full access"
  on public.products for all
  to authenticated using (true) with check (true);
drop policy if exists "ingredients: authenticated full access" on public.ingredients;
create policy "ingredients: authenticated full access"
  on public.ingredients for all
  to authenticated using (true) with check (true);
drop policy if exists "product_ingredients: authenticated full access" on public.product_ingredients;
create policy "product_ingredients: authenticated full access"
  on public.product_ingredients for all
  to authenticated using (true) with check (true);
drop policy if exists "inventory: authenticated full access" on public.inventory;
create policy "inventory: authenticated full access"
  on public.inventory for all
  to authenticated using (true) with check (true);
drop policy if exists "stock_movements: authenticated full access" on public.stock_movements;
create policy "stock_movements: authenticated full access"
  on public.stock_movements for all
  to authenticated using (true) with check (true);
drop policy if exists "food_waste_records: authenticated full access" on public.food_waste_records;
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


-- ============ services/data-gen/migrations/00_missing_tables.sql ============

-- ============================================================
-- data-gen - 00_missing_tables.sql
-- Idempotent: creates the contract transactional tables that are
-- missing from the current shared Supabase project.
-- Column names follow docs/DATA_CONTRACT.md exactly.
-- Matches Person 1's supabase/migrations/20261203000000_initial_schema.sql
-- so running both is harmless (if not exists).
-- ============================================================

create table if not exists public.sales_transactions (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id),
  transaction_time timestamptz not null default now(),
  payment_method text,
  total_amount numeric(12, 2) not null default 0 check (total_amount >= 0),
  created_by uuid,  -- profile FK added by Person 1's full migration later
  data_source text not null default 'real' check (data_source in ('real', 'simulated')),
  created_at timestamptz not null default now()
);
create index if not exists sales_transactions_transaction_time_idx
  on public.sales_transactions (transaction_time);

create table if not exists public.sales_items (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.sales_transactions (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete restrict,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  unit_cost numeric(12, 2) not null default 0 check (unit_cost >= 0),
  created_at timestamptz not null default now()
);
create index if not exists sales_items_transaction_id_idx
  on public.sales_items (transaction_id);
create index if not exists sales_items_product_id_idx
  on public.sales_items (product_id);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id),
  category text not null check (category in ('rent','salary','utilities','ingredients','marketing','other')),
  amount numeric(12, 2) not null check (amount >= 0),
  expense_date date not null,
  description text,
  data_source text not null default 'real' check (data_source in ('real', 'simulated')),
  created_at timestamptz not null default now()
);
create index if not exists expenses_expense_date_idx on public.expenses (expense_date);

create table if not exists public.supplier_invoices (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers (id),
  branch_id uuid not null references public.branches (id),
  invoice_date date not null,
  due_date date not null,
  amount numeric(12, 2) not null check (amount >= 0),
  paid_date date,
  status text not null check (status in ('pending','paid','overdue')),
  data_source text not null default 'real' check (data_source in ('real', 'simulated')),
  created_at timestamptz not null default now()
);
create index if not exists supplier_invoices_status_idx on public.supplier_invoices (status);

create table if not exists public.stockout_events (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id),
  ingredient_id uuid references public.ingredients (id),
  branch_id uuid not null references public.branches (id),
  occurred_at timestamptz not null default now(),
  duration_minutes integer not null default 0 check (duration_minutes >= 0),
  estimated_lost_sales numeric(12, 2) not null default 0 check (estimated_lost_sales >= 0),
  data_source text not null default 'real' check (data_source in ('real', 'simulated')),
  created_at timestamptz not null default now()
);
create index if not exists stockout_events_occurred_at_idx on public.stockout_events (occurred_at);

-- Dev-only: disable RLS on the new tables, mirroring the other contract tables
alter table public.sales_transactions disable row level security;
alter table public.sales_items disable row level security;
alter table public.expenses disable row level security;
alter table public.supplier_invoices disable row level security;
alter table public.stockout_events disable row level security;


-- ============ supabase/migrations/20261204000000_expenses_recurring.sql ============

-- ============================================================
-- Expenses module: recurring templates + RLS (owner-only writes)
-- Depends on services/data-gen/migrations/00_missing_tables.sql
-- (public.expenses) and supabase/migrations/20261203000000_initial_schema.sql
-- (public.profiles, public.branches).
--
-- Non-breaking with the shared data contract (docs/DATA_CONTRACT.md):
-- no existing column is renamed or retyped; expenses only gains a
-- nullable recurring_id. The BI API and data-gen connect with a direct
-- Postgres connection string (service-level role, table owner), which is
-- not subject to RLS unless FORCE ROW LEVEL SECURITY is set — so enabling
-- RLS here cannot break them.
--
-- NOTE: 20261203000000_initial_schema.sql was never applied to the live
-- project, so public.profiles and its user_role enum may be missing
-- (without profiles, lib/auth.ts falls back to role='staff' for everyone
-- and the owner-only policies can never match). Section 0 therefore
-- creates them idempotently, byte-for-byte matching that migration.
-- ============================================================

-- === 0. profiles (copied from 20261203000000_initial_schema.sql) ===

do $$ begin
  create type public.user_role as enum ('owner', 'staff', 'judge');
exception when duplicate_object then null; end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  role public.user_role not null default 'staff',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user();
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1))
  );
  return new;
end;
$$;

-- Seed profiles for users that signed up before this migration ran.
insert into public.profiles (id, display_name)
select u.id, coalesce(u.raw_user_meta_data ->> 'full_name', split_part(u.email, '@', 1))
from auth.users u
on conflict (id) do nothing;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

drop trigger if exists profiles_set_updated_at on public.profiles;
drop function if exists public.set_updated_at();
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;

drop policy if exists "profiles: read for authenticated" on public.profiles;

create policy "profiles: read for authenticated"
  on public.profiles for select
  to authenticated
  using (true);

drop policy if exists "profiles: insert own row" on public.profiles;

create policy "profiles: insert own row"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "profiles: update own row" on public.profiles;

create policy "profiles: update own row"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- === 1. Recurring expense templates ===
-- Same category check as expenses minus 'ingredients' (ingredient cost is
-- already counted as COGS in the profit calculation — double-counted if
-- offered here). day_of_month is capped at 28 so every month is valid.
create table if not exists public.recurring_expenses (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id),
  category text not null check (category in ('rent', 'salary', 'utilities', 'marketing', 'other')),
  amount numeric(12, 2) not null check (amount >= 0),
  description text,
  day_of_month integer not null check (day_of_month between 1 and 28),
  is_active boolean not null default true,
  last_generated_month date,
  created_at timestamptz not null default now()
);

create index if not exists recurring_expenses_branch_id_idx
  on public.recurring_expenses (branch_id);
create index if not exists recurring_expenses_is_active_idx
  on public.recurring_expenses (is_active);

-- === 2. Mark rows generated from a template (non-breaking) ===

alter table public.expenses
  add column if not exists recurring_id uuid
  references public.recurring_expenses (id) on delete set null;

create index if not exists expenses_recurring_id_idx
  on public.expenses (recurring_id);

-- === 3. Row Level Security ===
-- SELECT for all authenticated users (single shared workspace);
-- INSERT/UPDATE/DELETE only for owners. Style follows
-- 20261203000000_initial_schema.sql.

alter table public.expenses enable row level security;
alter table public.recurring_expenses enable row level security;

-- expenses: read for everyone logged in
drop policy if exists "expenses: read for authenticated" on public.expenses;
drop policy if exists "expenses: read for authenticated" on public.expenses;
create policy "expenses: read for authenticated"
  on public.expenses for select
  to authenticated
  using (true);

-- expenses: owner-only writes
drop policy if exists "expenses: owner insert" on public.expenses;
drop policy if exists "expenses: owner insert" on public.expenses;
create policy "expenses: owner insert"
  on public.expenses for insert
  to authenticated
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

drop policy if exists "expenses: owner update" on public.expenses;
drop policy if exists "expenses: owner update" on public.expenses;
create policy "expenses: owner update"
  on public.expenses for update
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

drop policy if exists "expenses: owner delete" on public.expenses;
drop policy if exists "expenses: owner delete" on public.expenses;
create policy "expenses: owner delete"
  on public.expenses for delete
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

-- recurring_expenses: same split — everyone reads, owners manage
drop policy if exists "recurring_expenses: read for authenticated" on public.recurring_expenses;
drop policy if exists "recurring_expenses: read for authenticated" on public.recurring_expenses;
create policy "recurring_expenses: read for authenticated"
  on public.recurring_expenses for select
  to authenticated
  using (true);

drop policy if exists "recurring_expenses: owner insert" on public.recurring_expenses;
drop policy if exists "recurring_expenses: owner insert" on public.recurring_expenses;
create policy "recurring_expenses: owner insert"
  on public.recurring_expenses for insert
  to authenticated
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

drop policy if exists "recurring_expenses: owner update" on public.recurring_expenses;
drop policy if exists "recurring_expenses: owner update" on public.recurring_expenses;
create policy "recurring_expenses: owner update"
  on public.recurring_expenses for update
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

drop policy if exists "recurring_expenses: owner delete" on public.recurring_expenses;
drop policy if exists "recurring_expenses: owner delete" on public.recurring_expenses;
create policy "recurring_expenses: owner delete"
  on public.recurring_expenses for delete
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

-- === 4. Atomic generator RPC ===
-- Materialises one expenses row (data_source='real', recurring_id set) per
-- active template per month, from the template's creation month up to the
-- current month in Asia/Kuala_Lumpur. Idempotent: last_generated_month is
-- only advanced to the last month actually inserted, so running it twice
-- (or concurrently, via the FOR UPDATE lock) never duplicates rows.
drop function if exists public.generate_recurring_expenses(uuid);
drop function if exists public.generate_recurring_expenses();
create or replace function public.generate_recurring_expenses(
  p_branch_id uuid default null
)
returns integer
language plpgsql
security definer set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
  v_current_month date := date_trunc('month', v_today)::date;
  v_month date;
  v_expense_date date;
  v_last date;
  v_created integer := 0;
  r public.recurring_expenses;
begin
  -- SECURITY DEFINER runs as the table owner (bypassing RLS), so the
  -- owner check has to happen inside the function, not via policies.
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'owner'
  ) then
    raise exception 'Only owners can generate recurring expenses';
  end if;

  for r in
    select * from public.recurring_expenses
    where is_active
      and (p_branch_id is null or branch_id = p_branch_id)
    order by id
    for update
  loop
    -- first missing month: the month after the last generated one, or the
    -- template's creation month when it has never generated anything
    v_month := coalesce(
      (r.last_generated_month + interval '1 month')::date,
      date_trunc('month', (r.created_at at time zone 'Asia/Kuala_Lumpur'))::date
    );
    v_last := null;

    while v_month <= v_current_month loop
      v_expense_date := make_date(
        extract(year from v_month)::int,
        extract(month from v_month)::int,
        r.day_of_month
      );

      insert into public.expenses
        (branch_id, category, amount, expense_date, description, data_source, recurring_id)
      values
        (r.branch_id, r.category, r.amount, v_expense_date, r.description, 'real', r.id);

      v_created := v_created + 1;
      v_last := v_month;
      v_month := (v_month + interval '1 month')::date;
    end loop;

    if v_last is not null then
      update public.recurring_expenses
      set last_generated_month = v_last
      where id = r.id;
    end if;
  end loop;

  return v_created;
end;
$$;

-- === 5. Grants (table-level rights; RLS above narrows them) ===

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.expenses to authenticated;
grant select, insert, update, delete on public.recurring_expenses to authenticated;
grant execute on function public.generate_recurring_expenses(uuid) to authenticated;


-- ============ supabase/migrations/20261206000000_chat_tables.sql ============

-- Chat assistant: per-user conversations and messages.
--
-- Unlike the shared business tables, chat history is personal: each
-- authenticated user may only read/write their own rows (user_id = auth.uid()).

create table if not exists public.chat_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'New chat',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.chat_conversations (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz not null default now()
);

create index if not exists chat_conversations_user_updated_idx
  on public.chat_conversations (user_id, updated_at desc);

create index if not exists chat_messages_conversation_created_idx
  on public.chat_messages (conversation_id, created_at);

alter table public.chat_conversations enable row level security;
alter table public.chat_messages enable row level security;

-- Drop-first for idempotency, matching 20261204000001_enable_rls.sql.
drop policy if exists "chat_conversations: own rows" on public.chat_conversations;
drop policy if exists "chat_messages: via own conversation" on public.chat_messages;

drop policy if exists "chat_conversations: own rows" on public.chat_conversations;

create policy "chat_conversations: own rows"
  on public.chat_conversations for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Messages have no user_id of their own: access is granted through
-- ownership of the parent conversation.
drop policy if exists "chat_messages: via own conversation" on public.chat_messages;
create policy "chat_messages: via own conversation"
  on public.chat_messages for all
  to authenticated
  using (
    exists (
      select 1 from public.chat_conversations c
      where c.id = conversation_id and c.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.chat_conversations c
      where c.id = conversation_id and c.user_id = auth.uid()
    )
  );

-- updated_at is bumped by the client on every new message.
drop trigger if exists chat_messages_touch_conversation on public.chat_messages;
drop function if exists public.touch_conversation();
create or replace function public.touch_conversation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.chat_conversations
  set updated_at = now()
  where id = new.conversation_id;
  return new;
end;
$$;

create trigger chat_messages_touch_conversation
  after insert on public.chat_messages
  for each row execute function public.touch_conversation();


-- ============ supabase/migrations/20261207000000_purchase_orders.sql ============

-- ============================================================
-- Smart Purchasing: AI drafts supplier orders, owner approves.
--
-- purchase_orders: one draft per supplier, status
--   draft -> approved -> sent -> delivered (+ rejected/cancelled)
-- purchase_order_items: one line per ingredient with the AI's
--   reasoning (need/have/order quantities), urgency and a
--   price-change flag.
-- receive_purchase_order(): marks delivered + adds stock via
--   add_stock() so the movement audit trail stays consistent.
--
-- RLS: everyone authenticated reads; only owners write
-- (same split as expenses, 20261204000000_expenses_recurring.sql).
-- ============================================================

drop type if exists public.purchase_status;
create type public.purchase_status as enum (
  'draft', 'approved', 'sent', 'delivered', 'rejected', 'cancelled'
);

drop type if exists public.urgency_level;
create type public.urgency_level as enum ('critical', 'soon', 'normal');

create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers (id) on delete restrict,
  branch_id uuid not null references public.branches (id),
  status public.purchase_status not null default 'draft',
  total_cost numeric(12, 2) not null default 0 check (total_cost >= 0),
  -- ready-to-send message composed when the draft was generated
  message_text text,
  generated_reason text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  sent_at timestamptz,
  delivered_at timestamptz,
  unique (supplier_id, branch_id, created_at)
);

create table if not exists public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.purchase_orders (id) on delete cascade,
  ingredient_id uuid not null references public.ingredients (id) on delete cascade,
  quantity numeric(12, 3) not null check (quantity > 0),
  unit text not null,
  unit_cost numeric(12, 2) not null default 0 check (unit_cost >= 0),
  urgency public.urgency_level not null default 'normal',
  price_increased boolean not null default false,
  reason text not null,
  unique (order_id, ingredient_id)
);

create index if not exists purchase_orders_status_idx on public.purchase_orders (status);
create index if not exists purchase_orders_supplier_idx on public.purchase_orders (supplier_id);
create index if not exists purchase_order_items_order_idx on public.purchase_order_items (order_id);
create index if not exists purchase_order_items_ingredient_idx on public.purchase_order_items (ingredient_id);

-- === Row Level Security: read for all, writes owner-only ===

alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;

drop policy if exists "purchase_orders: read for authenticated" on public.purchase_orders;
drop policy if exists "purchase_orders: read for authenticated" on public.purchase_orders;
create policy "purchase_orders: read for authenticated"
  on public.purchase_orders for select
  to authenticated
  using (true);

drop policy if exists "purchase_orders: owner insert" on public.purchase_orders;
drop policy if exists "purchase_orders: owner insert" on public.purchase_orders;
create policy "purchase_orders: owner insert"
  on public.purchase_orders for insert
  to authenticated
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

drop policy if exists "purchase_orders: owner update" on public.purchase_orders;
drop policy if exists "purchase_orders: owner update" on public.purchase_orders;
create policy "purchase_orders: owner update"
  on public.purchase_orders for update
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

drop policy if exists "purchase_orders: owner delete" on public.purchase_orders;
drop policy if exists "purchase_orders: owner delete" on public.purchase_orders;
create policy "purchase_orders: owner delete"
  on public.purchase_orders for delete
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

-- items: readable when the parent order is readable; writes owner-only
drop policy if exists "purchase_order_items: read for authenticated" on public.purchase_order_items;
drop policy if exists "purchase_order_items: read for authenticated" on public.purchase_order_items;
create policy "purchase_order_items: read for authenticated"
  on public.purchase_order_items for select
  to authenticated
  using (true);

drop policy if exists "purchase_order_items: owner insert" on public.purchase_order_items;
drop policy if exists "purchase_order_items: owner insert" on public.purchase_order_items;
create policy "purchase_order_items: owner insert"
  on public.purchase_order_items for insert
  to authenticated
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

drop policy if exists "purchase_order_items: owner update" on public.purchase_order_items;
drop policy if exists "purchase_order_items: owner update" on public.purchase_order_items;
create policy "purchase_order_items: owner update"
  on public.purchase_order_items
  for update
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

drop policy if exists "purchase_order_items: owner delete" on public.purchase_order_items;
drop policy if exists "purchase_order_items: owner delete" on public.purchase_order_items;
create policy "purchase_order_items: owner delete"
  on public.purchase_order_items
  for delete
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

-- === Delivery RPC: mark delivered + add stock atomically ===
-- Reuses public.add_stock so inventory and stock_movements stay consistent.
drop function if exists public.receive_purchase_order(uuid);
drop function if exists public.receive_purchase_order();
create or replace function public.receive_purchase_order(
  p_order_id uuid
)
returns integer
language plpgsql
security definer set search_path = public
as $$
declare
  v_order public.purchase_orders;
  v_added integer := 0;
  v_item record;
begin
  -- SECURITY DEFINER bypasses RLS; check the caller is an owner here.
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'owner'
  ) then
    raise exception 'Only owners can receive purchase orders';
  end if;

  select * into v_order from public.purchase_orders where id = p_order_id;
  if not found then
    raise exception 'Purchase order not found';
  end if;
  if v_order.status <> 'sent' then
    raise exception 'Only sent orders can be marked delivered (current: %)', v_order.status;
  end if;

  for v_item in
    select i.*, o.branch_id
    from public.purchase_order_items i
    join public.purchase_orders o on o.id = i.order_id
    where i.order_id = p_order_id
  loop
    perform public.add_stock(
      v_item.ingredient_id, v_item.branch_id, v_item.quantity,
      'purchase order ' || p_order_id
    );
    v_added := v_added + 1;
  end loop;

  update public.purchase_orders
  set status = 'delivered', delivered_at = now()
  where id = p_order_id;

  return v_added;
end;
$$;

-- === Grants ===

grant select, insert, update, delete on public.purchase_orders to authenticated;
grant select, insert, update, delete on public.purchase_order_items to authenticated;
grant execute on function public.receive_purchase_order(uuid) to authenticated;
