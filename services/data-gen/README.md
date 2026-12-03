# Data-Gen — Person 3's dynamic synthetic data generator

Generates realistic Malaysian mamak data straight into the shared Supabase
tables (`data_source='simulated'`). Real rows (`data_source='real'`) are never
touched or deleted.

## Run

```bash
cd services/data-gen
python -m venv venv
venv\Scripts\activate                # Windows; source venv/bin/activate on POSIX
pip install -r requirements.txt
copy .env.example .env               # fill DATABASE_URL (Supabase -> Project Settings -> Database -> URI)

# CLI
python -m gen backfill --days 150 --seed 42     # full history, deterministic
python -m gen advance-day                        # append tomorrow
python -m gen live --speed 60                    # today at 60x
python -m gen reset                              # delete ONLY simulated rows
python -m gen samples --days 14                  # CSVs, no DB needed
python -m gen validate                           # contract rules PASS/FAIL

# Control API (for the dashboard "Simulate" panel)
uvicorn app.main:app --port 8001
```

## Control API

| Endpoint | Body | What it does |
|---|---|---|
| `GET /health` | — | liveness |
| `POST /api/sim/backfill` | `{"days":150,"seed":42}` | regenerate history (resets simulated rows first is **not** automatic — call reset if you want a clean slate) |
| `POST /api/sim/advance-day` | — | simulate + append the next day |
| `POST /api/sim/live/start` | `{"speed":60}` | today's transactions stream in at 60x |
| `POST /api/sim/live/stop` | — | stop the live stream |
| `GET /api/sim/status` | — | live running? current scenario? |
| `POST /api/sim/scenario` | knobs (below) | persist scenario knobs |
| `POST /api/sim/reset` | — | delete only `data_source='simulated'` rows |

Responses: `{"data": ..., "meta": {...}}`; errors: `{"error": {"code","message"}}`.

### Scenario knobs

```json
{
  "demand_multiplier": 1.5,          // 50% more sales everywhere
  "waste_rate": 2.0,                 // double the waste
  "trend_overrides": {"Milo Ais": "down"},   // force a product's trend
  "forced_stockouts": [
    {"product": "Nasi Lemak", "date": "2026-12-05", "hour": 12}
  ],
  "supplier_lateness": {"Green Valley Veg Supply": "on_time"}
}
```

Knobs persist in `scenario.json` and apply to every subsequent advance-day /
live run until changed.

## Tables written (contract-compliant)

Master: `regions`, `branches`, `suppliers`, `products`, `ingredients`,
`product_ingredients`, `inventory` — fixed UUIDs, idempotent upserts.
Transactional (append-only, `data_source='simulated'`): `sales_transactions`,
`sales_items`, `expenses`, `supplier_invoices`, `stockout_events`,
`food_waste_records`.

See `../DATA_CONTRACT.md` for column-level details and
`docs/data-gen-ground-truth` (= `ground_truth.json`) for the patterns baked
into the data (which products trend, which suppliers pay late, holiday dates).
`scripts/validate_contract.py` checks all 7 contract rules — run it after
every backfill.

## Notes

- `expenses` / `supplier_invoices` / `stockout_events` tables are created by
  Person 1's migration in the shared DB. If they are missing, run the
  migration first.
- `samples/*.csv` (14 days) exist so Person 4 can build analytics before
  running the full generator.
- Dev only: this service writes with the postgres superuser connection string.
  Keep `DATABASE_URL` out of git (`.env` is ignored).
