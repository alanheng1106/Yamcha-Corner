-- Fixes the Security Advisor WARNING findings (2026-12-04):
--   1. function_search_path_mutable (11 functions)
--   2. rls_policy_always_true — bi_* tables granted TO public (incl. anon)
--   3. anon/authenticated can EXECUTE the two SECURITY DEFINER functions
--
-- Note: the other rls_policy_always_true rows (the 9 business tables'
-- "<table>: authenticated full access" policies) are intentional — this is
-- a single shared workspace where any signed-in user may read/write
-- business data (see docs/DATA_CONTRACT.md). They are permissive for
-- authenticated only; anon gets nothing. If those warnings should be
-- silenced, scope the policies per role/branch in a follow-up.
--
-- The auth_leaked_password_protection warning is a dashboard setting, not
-- SQL: enable it in Authentication → Providers → Email → Leaked password
-- protection.

-- === 1. Pin search_path on every flagged function ===

alter function public.apply_stock_change(uuid, uuid, text, numeric, text, timestamptz) set search_path = public;
alter function public.add_stock(uuid, uuid, numeric, text) set search_path = public;
alter function public.remove_stock(uuid, uuid, numeric, text) set search_path = public;
alter function public.adjust_stock(uuid, uuid, numeric, text) set search_path = public;
alter function public.create_inventory_row(uuid, uuid, numeric, numeric) set search_path = public;
alter function public.record_sale(uuid, uuid, integer, text) set search_path = public;
alter function public.record_waste(uuid, uuid, numeric, text, date, text) set search_path = public;
alter function public.recalc_product_unit_cost(uuid) set search_path = public;
alter function public.trg_recalc_recipe() set search_path = public;
alter function public.trg_recalc_ingredient_cost() set search_path = public;
alter function public.set_updated_at() set search_path = public;

-- === 2. SECURITY DEFINER functions callable by anon/authenticated ===
--
-- handle_new_user: only ever runs from the auth trigger on auth.users;
-- no client needs to call it as an RPC. Revoke from PUBLIC — anon and
-- authenticated inherit EXECUTE through PUBLIC, so revoking from them
-- individually is not enough. Trigger functions are invoked by the
-- system during DML (as supabase_auth_admin on signup), which does not
-- require EXECUTE privilege, so signups keep working.
alter function public.handle_new_user() set search_path = public;
revoke execute on function public.handle_new_user() from public;

-- generate_recurring_expenses is not in this repo's SQL files (it was
-- applied to the live project separately). It is a SECURITY DEFINER
-- function taking a branch id. The live project carries an explicit
-- GRANT EXECUTE TO authenticated on it, so revoke from public AND
-- authenticated; if a signed-in admin genuinely needs it, re-grant to
-- authenticated deliberately (and add the function to source control).
revoke execute on function public.generate_recurring_expenses(uuid) from public;
revoke execute on function public.generate_recurring_expenses(uuid) from authenticated;

-- === 3. BI tables: replace TO public policies with authenticated-only ===
-- The bi_* tables are written by the BI API over a direct Postgres
-- connection (bypasses RLS), and the Next.js app never queries them
-- directly — it goes through the BI API. So an authenticated-only policy
-- (read for the dashboard's fallback paths) plus no anon access is safe.

drop policy if exists bi_supplier_notifications_allow_all on public.supplier_notifications;
drop policy if exists bi_expansion_candidates_allow_all on public.expansion_candidates;
drop policy if exists bi_competitors_allow_all on public.competitors;
drop policy if exists bi_forecast_cache_allow_all on public.forecast_cache;
-- also drop the target names so re-running this migration is safe
drop policy if exists bi_supplier_notifications_authenticated on public.supplier_notifications;
drop policy if exists bi_expansion_candidates_authenticated on public.expansion_candidates;
drop policy if exists bi_competitors_authenticated on public.competitors;
drop policy if exists bi_forecast_cache_authenticated on public.forecast_cache;

create policy bi_supplier_notifications_authenticated
  on public.supplier_notifications for all
  to authenticated using (true) with check (true);
create policy bi_expansion_candidates_authenticated
  on public.expansion_candidates for all
  to authenticated using (true) with check (true);
create policy bi_competitors_authenticated
  on public.competitors for all
  to authenticated using (true) with check (true);
create policy bi_forecast_cache_authenticated
  on public.forecast_cache for all
  to authenticated using (true) with check (true);
