-- Yamcha-Corner initial schema — CONTRACT-COMPLIANT version
-- Single shared workspace: all data visible to any authenticated user.
--
-- Business tables follow the SHARED DATA CONTRACT exactly (see
-- docs/DATA_CONTRACT.md): products(selling_price, unit_cost), ingredients,
-- product_ingredients, inventory, food_waste_records, data_source, etc.
-- Person 3's RPCs in sql/02_functions.sql provide the atomic stock logic.
--
-- NOTE for the team: this replaces the earlier draft that used
-- cost_price/sell_price/current_stock on products and a separate
-- waste_records table. The contract version is the source of truth.

-- === Enums ===

create type user_role as enum ('owner', 'staff', 'judge');

-- === Profiles (extends auth.users) ===

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  role user_role not null default 'staff',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Auto-create a profile row whenever a user signs up.
create function public.handle_new_user()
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

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- === Contract: master data ===

create table public.regions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  state text not null,
  population integer,
  avg_income_level text,
  lat numeric(9, 6),
  lng numeric(9, 6),
  created_at timestamptz not null default now()
);

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  region_id uuid references public.regions (id),
  created_at timestamptz not null default now()
);

create index branches_region_id_idx on public.branches (region_id);

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  phone text,
  payment_terms_days integer not null default 30 check (payment_terms_days >= 0),
  created_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text,
  selling_price numeric(12, 2) not null check (selling_price >= 0),
  unit_cost numeric(12, 2) not null default 0 check (unit_cost >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index products_is_active_idx on public.products (is_active);

create table public.ingredients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  unit text not null,
  supplier_id uuid references public.suppliers (id),
  cost_per_unit numeric(12, 4) not null check (cost_per_unit >= 0),
  expiry_date date,
  created_at timestamptz not null default now()
);

create index ingredients_supplier_id_idx on public.ingredients (supplier_id);

-- Recipe: how much of each ingredient one unit of a product needs
create table public.product_ingredients (
  product_id uuid not null references public.products (id) on delete cascade,
  ingredient_id uuid not null references public.ingredients (id) on delete cascade,
  qty_per_unit numeric(12, 4) not null check (qty_per_unit > 0),
  created_at timestamptz not null default now(),
  primary key (product_id, ingredient_id)
);

-- === Contract: current state ===

create table public.inventory (
  id uuid primary key default gen_random_uuid(),
  ingredient_id uuid not null references public.ingredients (id) on delete cascade,
  branch_id uuid not null references public.branches (id) on delete cascade,
  quantity numeric(12, 3) not null default 0 check (quantity >= 0),
  reorder_level numeric(12, 3) not null default 0 check (reorder_level >= 0),
  updated_at timestamptz not null default now(),
  unique (ingredient_id, branch_id)
);

create index inventory_ingredient_id_idx on public.inventory (ingredient_id);
create index inventory_branch_id_idx on public.inventory (branch_id);

-- === Contract: transactional ===

-- Person 3's audit trail — not in the contract, but harmless to include;
-- every row is written by the RPCs in sql/02_functions.sql.
create table public.stock_movements (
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

create index stock_movements_ingredient_id_idx on public.stock_movements (ingredient_id);
create index stock_movements_created_at_idx on public.stock_movements (created_at);

create table public.food_waste_records (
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

create index food_waste_records_waste_date_idx on public.food_waste_records (waste_date);
create index food_waste_records_ingredient_id_idx on public.food_waste_records (ingredient_id);

-- === Sales (Person 4 owns these; contract shape, RLS-ready) ===

create table public.sales_transactions (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id),
  transaction_time timestamptz not null default now(),
  payment_method text,
  total_amount numeric(12, 2) not null default 0 check (total_amount >= 0),
  created_by uuid references public.profiles (id) on delete set null,
  data_source text not null default 'real' check (data_source in ('real', 'simulated')),
  created_at timestamptz not null default now()
);

create index sales_transactions_transaction_time_idx on public.sales_transactions (transaction_time);

create table public.sales_items (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.sales_transactions (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete restrict,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  unit_cost numeric(12, 2) not null default 0 check (unit_cost >= 0),
  created_at timestamptz not null default now()
);

create index sales_items_transaction_id_idx on public.sales_items (transaction_id);
create index sales_items_product_id_idx on public.sales_items (product_id);

-- === updated_at maintenance ===

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger inventory_set_updated_at
  before update on public.inventory
  for each row execute function public.set_updated_at();

-- === Row Level Security ===
-- Single shared workspace: any authenticated user may read and write
-- business data; anonymous users get nothing. (Dev note: Person 3's
-- module pages currently run unauthenticated against local dev —
-- sql/02_functions.sql grants anon access for local development.
-- For the shared/production project, drop those grants and require login.)

alter table public.profiles enable row level security;
alter table public.regions enable row level security;
alter table public.branches enable row level security;
alter table public.suppliers enable row level security;
alter table public.products enable row level security;
alter table public.ingredients enable row level security;
alter table public.product_ingredients enable row level security;
alter table public.inventory enable row level security;
alter table public.stock_movements enable row level security;
alter table public.food_waste_records enable row level security;
alter table public.sales_transactions enable row level security;
alter table public.sales_items enable row level security;

-- Profiles: readable by all authenticated users (names shown in UI),
-- but a user may only update their own row.
create policy "profiles: read for authenticated"
  on public.profiles for select
  to authenticated
  using (true);

create policy "profiles: insert own row"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

create policy "profiles: update own row"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Business tables: full access for authenticated users.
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
create policy "sales_transactions: authenticated full access"
  on public.sales_transactions for all
  to authenticated using (true) with check (true);
create policy "sales_items: authenticated full access"
  on public.sales_items for all
  to authenticated using (true) with check (true);
