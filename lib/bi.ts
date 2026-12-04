// Server-side client for the BI API (services/bi-api, Person 4).
//
// Every endpoint returns the same envelope:
//   { data: ..., meta: { generated_at, range_from, range_to,
//                        data_sources: { real: n, simulated: n } } }
// so fetchBi() unwraps data + meta and surfaces the simulated-data badge
// info to the page. Failures degrade to null + a message — the analytics
// page must render, never crash, when the service is down or not yet
// deployed (the production pipeline currently runs Next.js only).

const DEFAULT_BASE =
  process.env.BI_API_URL ??
  process.env.NEXT_PUBLIC_BI_API_URL ??
  'http://localhost:8000'

// Real-data endpoints are compute-heavy: the forecast fits an ML model
// (plus walk-forward validation) per product on every request, and
// sales/summary runs several aggregate queries. 5s aborted them on the
// production database; 90s covers worst-case cold requests while still
// failing eventually rather than hanging a page load forever.
const TIMEOUT_MS = 90_000

export type BiMeta = {
  generated_at?: string
  range_from?: string | null
  range_to?: string | null
  data_sources?: { real?: number; simulated?: number }
}

export type BiResult<T> = {
  data: T | null
  meta: BiMeta | null
  error: string | null
}

export async function fetchBi<T>(path: string): Promise<BiResult<T>> {
  const url = `${DEFAULT_BASE}${path}`
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'application/json' },
    })
    if (!res.ok) {
      return {
        data: null,
        meta: null,
        error: `BI API responded ${res.status} for ${path}`,
      }
    }
    const body = (await res.json()) as { data?: T; meta?: BiMeta }
    return { data: body.data ?? null, meta: body.meta ?? null, error: null }
  } catch (err) {
    const reason =
      err instanceof Error ? err.message : 'request failed unexpectedly'
    return { data: null, meta: null, error: `BI API unreachable: ${reason}` }
  }
}

export function isSimulated(meta: BiMeta | null): boolean {
  const sources = meta?.data_sources
  if (!sources) return false
  return (sources.simulated ?? 0) > 0
}
