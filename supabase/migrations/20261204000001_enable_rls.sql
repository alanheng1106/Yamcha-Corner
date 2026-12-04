-- Re-enable RLS and lock down anon access on the shared/production project.
--
-- Reverses the dev-only block that used to live at the bottom of
-- sql/02_functions.sql: it disabled RLS on the business tables and granted
-- the anon role full read/write. The Security Advisor flagged all 9 of
-- these tables as "RLS Disabled in Public".
--
-- Safe to apply because every dashboard page sits behind getCurrentUser()
-- (app/(dashboard)/layout.tsx), so all app queries run as authenticated —
-- and the RPCs in sql/02_functions.sql are security invoker, so they also
-- pass through these policies as the calling user.

-- === Revoke anon access granted for local development ===

revoke select, insert, update, delete on all tables in schema public from anon;
revoke execute on function public.record_waste(uuid, uuid, numeric, text, date, text) from anon;
revoke execute on function public.add_stock(uuid, uuid, numeric, text) from anon;
revoke execute on function public.remove_stock(uuid, uuid, numeric, text) from anon;
revoke execute on function public.adjust_stock(uuid, uuid, numeric, text) from anon;
revoke execute on function public.create_inventory_row(uuid, uuid, numeric, numeric) from anon;
revoke execute on function public.record_sale(uuid, uuid, integer, text) from anon;

-- === Re-enable RLS on the 9 tables flagged by the Security Advisor ===

alter table public.regions enable row level security;
alter table public.branches enable row level security;
alter table public.suppliers enable row level security;
alter table public.products enable row level security;
alter table public.ingredients enable row level security;
alter table public.product_ingredients enable row level security;
alter table public.inventory enable row level security;
alter table public.stock_movements enable row level security;
alter table public.food_waste_records enable row level security;

-- === Policies: full access for authenticated, nothing for anon ===
-- Single shared workspace: any signed-in user may read and write business
-- data (matches the model in supabase/migrations/20261203000000_initial_schema.sql).

-- Drop-first makes this idempotent: the initial schema migration may have
-- already created these policies, and policies survive RLS being disabled.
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

-- Roles cannot be granted access through a policy they do not have, so the
-- authenticated grants from 02_functions.sql remain valid and are kept:
-- usage on schema public + table/function grants listed there.
