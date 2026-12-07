# New Supabase setup — remaining steps

Database schema, functions, policies and grants are all applied
(`FULL_SCHEMA.sql` + `GRANTS.sql` ran successfully). The app now points at
`https://api.haeimduck.me` (`.env.local`).

Two steps remain, both done in Supabase Studio (admin / Yamcha888@@):

## 1. Create your login account

SMTP is not configured on the new project, so self-signup fails while
sending the confirmation email. Either:

- **Studio → Authentication → Users → "Add user" → "Create new user"**
  (email + password, tick "Auto Confirm User"), or
- **Studio → Authentication → Sign In / Providers → Email →
  disable "Confirm email"**, then use the signup API.

Then make yourself owner — run in SQL Editor:

```sql
insert into public.profiles (id, display_name, role)
select id, 'Owner', 'owner' from auth.users where email = 'your@email.com'
on conflict (id) do update set role = 'owner';
```

(If a profile row already exists from the signup trigger it just becomes
owner.)

## 2. Seed demo data (45 days of history)

SQL Editor → paste `SEED_AND_CLEAN.sql` (repo root) → Run.
This clears the leftover test sales rows and seeds suppliers, ingredients,
products, recipes, inventory, 45 days of sales/waste/movements.

## Files

- `FULL_SCHEMA.sql` — full idempotent schema (already applied)
- `GRANTS.sql` — anon/authenticated grants (already applied)
- `SEED_AND_CLEAN.sql` — cleanup + demo seed (run once)
