# Working Rule — Person 3 (Jimmy)

**Every step, without exception:**

1. **Before starting any new step/feature:**
   ```
   git pull --rebase origin main
   npm install        # only if teammates added dependencies
   ```
2. **After finishing the step (verified build passes):**
   ```
   git add -A
   git commit -m "..."
   git pull --rebase origin main   # in case teammates pushed meanwhile
   git push origin main
   ```

Never build on stale code. Never let finished work sit unpushed.

## Project context

- Repo: https://github.com/alanheng1106/Yamcha-Corner
- Module owner: Person 3 — products, ingredients, recipes, inventory,
  food waste, waste prediction
- Shared schema: docs/DATA_CONTRACT.md is the single source of truth
- Local Supabase project: run sql/01_schema.sql + sql/02_functions.sql
  + sql/03_seed.sql in the SQL Editor to (re)create module data
- Module pages live under app/(dashboard)/ with the team's sidebar layout
- Teammates push frequently (auth, BI backend, layout) — always pull first

## Progress tracker

- [x] Step 1-9: setup, Supabase, schema, seed data
- [x] Step 10.1: ingredients page
- [x] Step 10.2: products page
- [x] Step 10.3: recipes page (user testing)
- [ ] Step 10.4: inventory page (stock in/out/adjust + history + Record Sale dialog)
- [ ] Step 10.5: waste logging form (10-second entry)
- [ ] Step 10.6: waste history with RM value
- [ ] Step 11: business logic checks (waste reduces stock, never below 0)
- [ ] Step 12: Record Sale demo (RPC record_sale)
- [ ] Step 13: waste prediction page (same-weekday average, TypeScript)
- [ ] Step 14: extras (low-stock alert, expiry alert, weekly waste RM)
