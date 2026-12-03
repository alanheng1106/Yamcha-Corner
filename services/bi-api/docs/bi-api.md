# BI API Reference (docs/bi-api.md)

Base URL: `/api/bi` · Interactive docs: `/docs` · All responses JSON.

## Conventions

- Query params on GETs: `branch_id`, `product_id`, `date_from`, `date_to`,
  `include_simulated` (default `true`).
- Success: `{"data": ..., "meta": {"generated_at", "range_from", "range_to",
  "data_sources": {"real": n, "simulated": n}}}`.
- Error: `{"error": {"code", "message"}}`; codes: `VALIDATION_ERROR` (422),
  `NOT_FOUND` (404), `INSUFFICIENT_DATA` (200 with explanation), `INTERNAL_ERROR` (500).
- Day/hour bucketing in Asia/Kuala_Lumpur; currency MYR.

## Endpoints (planned — filled in as stages land)

| Stage | Endpoint | Status |
|-------|----------|--------|
| 4 | `POST /api/bi/sales` | **live** |
| 4 | `GET /api/bi/sales/summary` | **live** |
| 4 | `GET /api/bi/sales/trend` | **live** |
| 4 | `GET /api/bi/forecast/products` | **live** (`?days=1..30`, default 7) |
| 4 | `GET /api/bi/peak-hours` | **live** |
| 4 | `GET /api/bi/stockouts`, `POST /api/bi/stockouts/report`, `POST /api/bi/stockouts/notify` | **live** |
| 4 | `GET /api/bi/profit/summary`, `GET /api/bi/profit/forecast` | **live** |
| 5 | `GET /api/bi/cashflow` | planned |
| 5 | `GET /api/bi/suppliers/credibility` | planned |
| 5 | `GET /api/bi/report` | planned |
| 6 | `POST /api/bi/expansion/evaluate`, `GET /api/bi/expansion/candidates` | planned |
| — | `GET /health` | live: `{"status": "ok"}` |

## System: `GET /health`

Returns `{"status": "ok"}`. Liveness probe for the Cloudflare tunnel.

## Tier 1 endpoints (Stage 4)

All follow the standard query parameters and envelope. Notes per endpoint:

### POST /api/bi/sales — quick sale entry

```json
{
  "branch_id": "uuid",
  "items": [{"product_id": "uuid", "quantity": 2}],
  "payment_method": "cash"   // cash|card|ewallet|qr, default cash
}
```

Prices are copied from the current product list at sale time; the row is
written with `data_source='real'` atomically. Response includes the new
`transaction_id`.

### GET /api/bi/sales/summary

`data`: `today` (date, transactions, quantity, revenue), `yesterday`,
`revenue_change_pct`, `last_7_days`, `last_30_days`, `top_products` (top 5
by revenue).

### GET /api/bi/sales/trend

`data.series`: one row per day `{day, quantity, revenue}`.

### GET /api/bi/forecast/products?days=7

`data.products`: per product — `method` (holt_winters|fallback), `trend`
(growing|declining|stable), `pct_change`, `insight` (one-liner),
`simulated_history` (bool — true when the product has no real rows),
`points[]` (`day, quantity, lower, upper`).

### GET /api/bi/peak-hours

`data`: `products[]` (sales_by_hour, peak_hours top 3 with share_pct),
`branch_peak_hour`, `weekday_weekend` split with totals.

### GET /api/bi/stockouts / POST /api/bi/stockouts/report / POST /api/bi/stockouts/notify

GET returns raw `events` + `ranking` (count, avg duration, lost RM).
POST /report takes `{branch_id, product_id, duration_minutes?,
estimated_lost_sales?}` and writes a `data_source='real'` event.
POST /notify runs the threshold check (default: >3 stockouts in 14 days)
and creates + sends supplier notifications, deduped within 24h.

### GET /api/bi/profit/summary, GET /api/bi/profit/forecast

Summary: totals + daily/weekly/monthly breakdown of revenue, COGS, gross
profit, operating expenses, net profit. Forecast: 30-day prediction with
an explicit `assumptions` list (method, COGS ratio, fixed-expense
pro-rating, simulated-data disclaimer when applicable).

