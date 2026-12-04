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
create policy "expenses: read for authenticated"
  on public.expenses for select
  to authenticated
  using (true);

-- expenses: owner-only writes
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
create policy "recurring_expenses: read for authenticated"
  on public.recurring_expenses for select
  to authenticated
  using (true);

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
