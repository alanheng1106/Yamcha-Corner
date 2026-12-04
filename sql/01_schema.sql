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
