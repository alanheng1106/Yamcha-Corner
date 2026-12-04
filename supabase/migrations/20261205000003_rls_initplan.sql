-- Fixes the auth_rls_initplan PERFORMANCE warnings (2026-12-05):
-- policies calling auth.uid() re-evaluate it for every row scanned.
-- Wrapping as (select auth.uid()) lets Postgres evaluate it once per
-- query. Affects: profiles (2 policies), expenses (3), recurring_expenses (3).
--
-- The expenses/recurring_expenses policies exist only in the live project
-- (not in this repo), so this migration rewrites policies generically from
-- the pg_policies catalog: any public-schema policy whose USING or WITH
-- CHECK calls auth.uid() is dropped and recreated with the call wrapped
-- in (select ...). Idempotent — already-wrapped calls are protected by
-- masking them with a placeholder before wrapping bare ones.

do $$
declare
  r record;
  v_using text;
  v_check text;
  v_clauses text;
begin
  for r in
    select tablename, policyname, roles, cmd, permissive, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (
        qual ~ 'auth[.]uid[(][)]' or
        with_check ~ 'auth[.]uid[(][)]'
      )
  loop
    -- mask already-wrapped calls, wrap bare calls, restore the mask
    v_using := regexp_replace(coalesce(r.qual, ''),
        '[(]select auth[.]uid[(][)][)]', '@@UID@@', 'g');
    v_using := regexp_replace(v_using, 'auth[.]uid[(][)]',
        '(select auth.uid())', 'g');
    v_using := replace(v_using, '@@UID@@', '(select auth.uid())');

    v_check := regexp_replace(coalesce(r.with_check, ''),
        '[(]select auth[.]uid[(][)][)]', '@@UID@@', 'g');
    v_check := regexp_replace(v_check, 'auth[.]uid[(][)]',
        '(select auth.uid())', 'g');
    v_check := replace(v_check, '@@UID@@', '(select auth.uid())');

    v_clauses := '';
    if r.qual is not null then
      v_clauses := format(' using (%s)', v_using);
    end if;
    if r.with_check is not null then
      v_clauses := v_clauses || format(' with check (%s)', v_check);
    end if;

    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
    execute format(
      'create policy %I on public.%I as %s for %s to %s%s',
      r.policyname, r.tablename, r.permissive, r.cmd,
      array_to_string(r.roles, ','),
      v_clauses
    );

    raise notice 'rewrote policy % on public.%', r.policyname, r.tablename;
  end loop;
end
$$;
