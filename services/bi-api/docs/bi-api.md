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
| 4 | `POST /api/bi/sales` | planned |
| 4 | `GET /api/bi/sales/summary` | planned |
| 4 | `GET /api/bi/sales/trend` | planned |
| 4 | `GET /api/bi/forecast/products` | planned |
| 4 | `GET /api/bi/peak-hours` | planned |
| 4 | `GET /api/bi/stockouts`, `POST /api/bi/stockouts/report`, `POST /api/bi/stockouts/notify` | planned |
| 4 | `GET /api/bi/profit/summary`, `GET /api/bi/profit/forecast` | planned |
| 5 | `GET /api/bi/cashflow` | planned |
| 5 | `GET /api/bi/suppliers/credibility` | planned |
| 5 | `GET /api/bi/report` | planned |
| 6 | `POST /api/bi/expansion/evaluate`, `GET /api/bi/expansion/candidates` | planned |
| — | `GET /health` | live: `{"status": "ok"}` |

## System: `GET /health`

Returns `{"status": "ok"}`. Liveness probe for the Cloudflare tunnel.
