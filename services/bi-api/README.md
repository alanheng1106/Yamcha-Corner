# BI API — analytics & forecasting backend (Person 4)

FastAPI service for the F&B management system's Business Intelligence module.
Reads the shared contract tables, writes only `data_source='real'` rows
through its own endpoints. No UI. All numbers traceable to data; simulated
data is never presented as real.

## Run

```bash
python -m venv venv
venv\Scripts\activate          # Windows; source venv/bin/activate on POSIX
pip install -r requirements.txt
copy .env.example .env         # then set DEMO_MODE=true for a no-DB demo
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Docs: http://localhost:8000/docs · Health: `GET /health`

**Demo mode** (`DEMO_MODE=true` in `.env`): the API serves the built-in
deterministic 30-day simulated dataset (3 products, stockouts, invoices,
expenses) through in-memory repositories — no database, no credentials
needed. Every seeded row is `data_source='simulated'` (POSTed rows are
'real'), so responses always carry honest source counts. Flip
`DEMO_MODE=false` once the real Supabase `DATABASE_URL` is configured.

## Layout

```
app/
  main.py           FastAPI app, CORS, /health, error envelope
  config.py         env-driven settings (thresholds, timezone, cache flag)
  db.py             SQLAlchemy engine (NullPool, UTC sessions)
  api_conventions.py  {"data":..., "meta":{... data_sources}} envelope + error codes
  schemas/          Pydantic request models (BIQueryParams, SaleEntryIn, ...)
  repositories/     interfaces.py (protocols) + sql_repos*.py (all SQL)
  services/         pure business logic — no HTTP, no DB (Stages 3-6)
  routers/          /api/bi endpoints, thin, repo-backed (Stages 4-6)
migrations/         001_bi_core.sql — MY tables/views/RLS only (idempotent)
scripts/            check_data.py, load_samples.py, import_csv.py,
                    seed_expansion.py (later stages)
tests/              pytest, fixture-backed repos — no database needed
  fixtures/         deterministic 30-day dataset (seed=42)
notebooks/          exploration only; production logic lives in app/
docs/bi-api.md      API reference
postman/            bi-api.postman_collection.json
```

## Testing

```bash
venv\Scripts\python -m pytest tests -q
```

Tests use in-memory fixture repositories that mirror the SQL views'
semantics (MYT bucketing, data_source grouping, include_simulated filter),
so they never depend on Person 3's generator or a live database.

## Conventions

- Response envelope: `{"data": ..., "meta": {generated_at, range_from,
  range_to, data_sources: {real: n, simulated: n}}}`; errors
  `{"error": {code, message}}` with correct HTTP status.
- All day/hour bucketing in Asia/Kuala_Lumpur; currency MYR.
- Contract tables are read-only for analytics; real rows are written only
  via POST endpoints (`sales`, `stockouts/report`, `import/sales`).
- Migrations I own are named `NNN_bi_*.sql` and idempotent; shared tables
  belong to Person 1 — never touch them.

## Status

- [x] Stage 2 — skeleton, config, db, repository interfaces, migration, fixtures
- [x] Stage 3 — Tier 1 services (forecasting, peak hours, stockout, profit)
- [x] Stage 4 — Tier 1 endpoints (sales entry/summary/trend, forecast, peak-hours, stockouts, profit)
- [ ] Stage 5 — Tier 2 (cashflow, supplier credibility, report)
- [ ] Stage 6 — Tier 3 expansion advisor
