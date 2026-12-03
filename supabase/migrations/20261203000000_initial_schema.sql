-- Yamcha-Corner initial schema
-- Single shared workspace: all data visible to any authenticated user.

-- === Enums ===

create type user_role as enum ('owner', 'staff', 'judge');

create type product_unit as enum ('kg', 'g', 'pcs', 'l', 'ml');

create type stock_movement_type as enum ('purchase', 'adjustment', 'waste', 'sale');

create type sale_channel as enum ('dine_in', 'takeaway', 'delivery');

create type waste_reason as enum ('spoiled', 'expired', 'overproduction', 'other');

create type prediction_type as enum ('sales_forecast', 'waste_forecast');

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

-- === Catalog ===

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  color text not null default '#64748b',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category_id uuid references public.categories (id) on delete set null,
  unit product_unit not null default 'pcs',
  cost_price numeric(12, 2) not null default 0 check (cost_price >= 0),
  sell_price numeric(12, 2) not null default 0 check (sell_price >= 0),
  current_stock numeric(12, 3) not null default 0 check (current_stock >= 0),
  low_stock_threshold numeric(12, 3) not null default 0,
  expiry_date date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index products_category_id_idx on public.products (category_id);
create index products_is_active_idx on public.products (is_active);
create index products_expiry_date_idx on public.products (expiry_date);

-- === Stock audit trail ===

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  movement_type stock_movement_type not null,
  quantity numeric(12, 3) not null check (quantity <> 0),
  -- Positive for stock-in, negative for stock-out.
  unit_cost numeric(12, 2),
  note text,
  performed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index stock_movements_product_id_idx on public.stock_movements (product_id);
create index stock_movements_created_at_idx on public.stock_movements (created_at);

-- === Sales ===

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  sold_at timestamptz not null default now(),
  total_amount numeric(12, 2) not null default 0 check (total_amount >= 0),
  channel sale_channel not null default 'dine_in',
  served_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index sales_sold_at_idx on public.sales (sold_at);
create index sales_served_by_idx on public.sales (served_by);

create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete restrict,
  quantity numeric(12, 3) not null check (quantity > 0),
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  line_total numeric(12, 2) not null check (line_total >= 0),
  created_at timestamptz not null default now()
);

create index sale_items_sale_id_idx on public.sale_items (sale_id);
create index sale_items_product_id_idx on public.sale_items (product_id);

-- === Food waste ===

create table public.waste_records (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete restrict,
  quantity numeric(12, 3) not null check (quantity > 0),
  reason waste_reason not null default 'other',
  cost_impact numeric(12, 2) not null default 0 check (cost_impact >= 0),
  note text,
  recorded_by uuid references public.profiles (id) on delete set null,
  wasted_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index waste_records_wasted_at_idx on public.waste_records (wasted_at);
create index waste_records_product_id_idx on public.waste_records (product_id);

-- === AI predictions (Phase 4) ===

create table public.ai_predictions (
  id uuid primary key default gen_random_uuid(),
  prediction_type prediction_type not null,
  target_date date not null,
  product_id uuid references public.products (id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index ai_predictions_type_date_idx on public.ai_predictions (prediction_type, target_date);

-- === updated_at maintenance ===

create function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger categories_set_updated_at
  before update on public.categories
  for each row execute function public.set_updated_at();

create trigger products_set_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

-- === Seed data ===

insert into public.categories (name, color) values
  ('Dim Sum', '#f97316'),
  ('Noodles', '#eab308'),
  ('Rice Dishes', '#22c55e'),
  ('Beverages', '#3b82f6'),
  ('Desserts', '#ec4899'),
  ('Ingredients', '#64748b');

-- === Row Level Security ===
-- Single shared workspace: any authenticated user may read and write
-- business data; anonymous users get nothing.

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.stock_movements enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.waste_records enable row level security;
alter table public.ai_predictions enable row level security;

-- Profiles: readable by all authenticated users (names shown in UI),
-- but a user may only update their own row.
create policy "profiles: read for authenticated"
  on public.profiles for select
  to authenticated
  using (true);

create policy "profiles: insert own row"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

create policy "profiles: update own row"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Business tables: full access for authenticated users.
create policy "categories: authenticated full access"
  on public.categories for all
  to authenticated
  using (true)
  with check (true);

create policy "products: authenticated full access"
  on public.products for all
  to authenticated
  using (true)
  with check (true);

create policy "stock_movements: authenticated full access"
  on public.stock_movements for all
  to authenticated
  using (true)
  with check (true);

create policy "sales: authenticated full access"
  on public.sales for all
  to authenticated
  using (true)
  with check (true);

create policy "sale_items: authenticated full access"
  on public.sale_items for all
  to authenticated
  using (true)
  with check (true);

create policy "waste_records: authenticated full access"
  on public.waste_records for all
  to authenticated
  using (true)
  with check (true);

create policy "ai_predictions: authenticated full access"
  on public.ai_predictions for all
  to authenticated
  using (true)
  with check (true);
