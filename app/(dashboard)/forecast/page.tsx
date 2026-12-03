import { Suspense } from 'react'
import { io } from 'next/cache'
import {
  SparklesIcon,
  ServerOffIcon,
  TrendingUpIcon,
  TrendingDownIcon,
  MinusIcon,
} from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { EmptyState } from '@/components/empty-state'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { AreaChart } from '@/components/bi/area-chart'
import { fetchBi, isSimulated } from '@/lib/bi'

export const metadata = { title: 'AI Forecast | Yamcha Corner' }

// ---- API payload types (shapes from services/bi-api, Person 4) ----

type ForecastPoint = { day: string; quantity: number; lower: number; upper: number }
type ForecastProduct = {
  product_name: string
  method: string
  trend: string
  pct_change: number
  prev_period_avg: number
  next_period_avg: number
  insight: string
  history_days: number
  simulated_history: boolean
  points: ForecastPoint[]
}
type ForecastData = { horizon_days: number; products: ForecastProduct[] }

const TREND_META = {
  growing: { icon: TrendingUpIcon, className: 'text-green-600 dark:text-green-400' },
  declining: { icon: TrendingDownIcon, className: 'text-red-600 dark:text-red-400' },
  stable: { icon: MinusIcon, className: 'text-muted-foreground' },
} as const

const METHOD_LABEL: Record<string, string> = {
  holt_winters: 'Holt-Winters (trend + weekly seasonality)',
  fallback: 'Moving average + trend fallback',
}

function dayLabel(day: string) {
  // "2026-12-04" -> "12-04"; labels are sparse so every ~5th is drawn.
  return day.slice(5)
}

export default function Page() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Forecast"
        description="30-day per-product demand forecast from the BI service, re-modelled on every request."
      />
      <Suspense fallback={<ForecastSkeleton />}>
        <ForecastContent />
      </Suspense>
    </div>
  )
}

async function ForecastContent() {
  // Request-time rendering: the date range and API call must not be
  // captured into the static prerender shell (Cache Components).
  await io()

  const to = new Date()
  const from = new Date(to.getTime() - 29 * 86400_000)
  const q = `date_from=${from.toISOString().slice(0, 10)}&date_to=${to.toISOString().slice(0, 10)}`

  const forecast = await fetchBi<ForecastData>(`/api/bi/forecast/products?${q}&days=30`)
  if (forecast.error) {
    return (
      <EmptyState
        icon={ServerOffIcon}
        title="Analytics service unreachable"
        description="The BI API is not responding (it runs separately from the app). Start it locally with uvicorn (services/bi-api) or set BI_API_URL, then reload this page."
      />
    )
  }

  const products = forecast.data?.products ?? []

  if (products.length === 0) {
    return (
      <EmptyState
        icon={SparklesIcon}
        title="No forecastable history yet"
        description="Record sales for a few days and the forecast will appear here. The model needs at least one day of sales per product."
      />
    )
  }

  return (
    <div className="space-y-6">
      {isSimulated(forecast.meta) && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 px-4 py-2.5">
          <Badge variant="secondary">Simulated data</Badge>
          <p className="text-xs text-muted-foreground">
            Forecast is based on the built-in demo dataset — record real sales to
            replace it.
          </p>
        </div>
      )}

      {products.map((p) => {
        const trend =
          TREND_META[p.trend as keyof typeof TREND_META] ?? TREND_META.stable
        const TrendIcon = trend.icon
        return (
          <Card key={p.product_name}>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-lg">{p.product_name}</CardTitle>
                <div className="flex items-center gap-2">
                  {p.simulated_history && (
                    <Badge variant="secondary">simulated history</Badge>
                  )}
                  <span
                    className={`flex items-center gap-1 text-sm font-medium ${trend.className}`}
                  >
                    <TrendIcon className="size-4" />
                    {p.pct_change > 0 ? '+' : ''}
                    {p.pct_change}% vs previous 30 days
                  </span>
                </div>
              </div>
              <CardDescription>{p.insight}</CardDescription>
            </CardHeader>
            <CardContent>
              <AreaChart
                points={p.points.map((pt) => ({
                  label: dayLabel(pt.day),
                  value: pt.quantity,
                }))}
                height={320}
              />
              <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-4">
                <div>
                  <dt className="text-xs text-muted-foreground">Model</dt>
                  <dd className="font-medium">
                    {METHOD_LABEL[p.method] ?? p.method}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">History</dt>
                  <dd className="font-medium tabular-nums">
                    {p.history_days} days
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">
                    Previous 30-day avg
                  </dt>
                  <dd className="font-medium tabular-nums">
                    {p.prev_period_avg} units/day
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">
                    Next 30-day avg
                  </dt>
                  <dd className="font-medium tabular-nums">
                    {p.next_period_avg} units/day
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}

function ForecastSkeleton() {
  return (
    <div className="space-y-6">
      {Array.from({ length: 3 }).map((_, i) => (
        <Card key={i}>
          <CardHeader>
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-4 w-2/3" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-36 w-full" />
            <div className="mt-4 grid gap-2 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, j) => (
                <Skeleton key={j} className="h-9 w-full" />
              ))}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
