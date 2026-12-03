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
