-- ============================================
-- One-time grants for the new Supabase project:
-- business tables were created earlier without
-- privileges for the anon/authenticated roles.
-- Paste into Studio SQL Editor and Run once.
-- ============================================

grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to anon;

grant execute on all functions in schema public to authenticated;
grant execute on all functions in schema public to anon;

-- refresh the PostgREST schema cache
notify pgrst, 'reload schema';
