import { Suspense } from 'react'
import { io } from 'next/cache'
import {
  BanknoteIcon,
  FlameIcon,
  PackageXIcon,
  ShoppingBasketIcon,
  WalletIcon,
  TrendingUpIcon,
  TrendingDownIcon,
  MinusIcon,
  ServerOffIcon,
  InfoIcon,
} from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { EmptyState } from '@/components/empty-state'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { HourlyBarChart } from '@/components/bi/hourly-bar-chart'
import { AreaChart } from '@/components/bi/area-chart'
import { fetchBi, isSimulated } from '@/lib/bi'

export const metadata = { title: 'Analytics | Yamcha Corner' }

// ---- API payload types (shapes from services/bi-api, Person 4) ----

type ForecastPoint = { day: string; quantity: number; lower: number; upper: number }
type ForecastProduct = {
  product_name: string
  method: string
  trend: 'growing' | 'declining' | 'stable' | string
  pct_change: number
  next_period_avg: number
  insight: string
  simulated_history: boolean
  points: ForecastPoint[]
}
type ForecastData = { horizon_days: number; products: ForecastProduct[] }

type PeakHoursData = {
  branch_peak_hour: { hour: number; quantity: number } | null
  weekday_weekend: {
    weekday: Record<string, number>
    weekend: Record<string, number>
    weekday_total: number
    weekend_total: number
  }
  products: {
    product_name: string
    total_quantity: number
    sales_by_hour: Record<string, number>
    peak_hours: { hour: number; quantity: number; share_pct: number }[]
  }[]
}

type StockoutRanking = {
  product_name: string
  ingredient_name?: string | null
  stockout_count: number
  avg_duration_minutes: number
  total_estimated_lost_sales: number
}

type ProfitSummary = {
  totals: {
    revenue: number
    cogs: number
    gross_profit: number
    operating_expenses: number
    net_profit: number
  }
  periods: { daily: { period: string; revenue: number; net_profit: number }[] }
}

type ProfitForecast = {
  predicted_revenue: number
  predicted_cogs: number
  predicted_gross_profit: number
  fixed_expenses: number
  predicted_net_profit: number
  assumptions: string[]
}

type SalesSummary = {
  today: { transactions: number; quantity: number; revenue: number }
  revenue_change_pct: number
  last_7_days: { transactions: number; quantity: number; revenue: number }
  top_products: { name: string; quantity: number; revenue: number }[]
}

const myr = (v: number) =>
  `RM ${v.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

function hourLabel(h: number) {
  return `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}`
}

const TREND_META = {
  growing: { icon: TrendingUpIcon, className: 'text-green-600 dark:text-green-400' },
  declining: { icon: TrendingDownIcon, className: 'text-red-600 dark:text-red-400' },
  stable: { icon: MinusIcon, className: 'text-muted-foreground' },
} as const

export default function Page() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics"
        description="Sales, forecasts, peak hours, stockouts and profit from the BI service."
      />
      <Suspense fallback={<AnalyticsSkeleton />}>
        <AnalyticsContent />
      </Suspense>
    </div>
  )
}

async function AnalyticsContent() {
  // Request-time rendering: the date range and API calls must not be
  // captured into the static prerender shell (Cache Components).
  await io()

  // One shared date range: last 30 days. Requests run in parallel; each
  // degrades independently so one failing endpoint never blanks the page.
  const to = new Date()
  const from = new Date(to.getTime() - 29 * 86400_000)
  const q = `date_from=${from.toISOString().slice(0, 10)}&date_to=${to.toISOString().slice(0, 10)}`

  const [sales, forecast, peak, stockouts, profit, profitForecast] = await Promise.all([
    fetchBi<SalesSummary>(`/api/bi/sales/summary?${q}`),
    fetchBi<ForecastData>(`/api/bi/forecast/products?${q}&days=7`),
    fetchBi<PeakHoursData>(`/api/bi/peak-hours?${q}`),
    fetchBi<{ ranking: StockoutRanking[] }>(`/api/bi/stockouts?${q}`),
    fetchBi<ProfitSummary>(`/api/bi/profit/summary?${q}`),
    fetchBi<{ prediction: ProfitForecast }>(`/api/bi/profit/forecast?${q}`),
  ])

  const errors = [sales, forecast, peak, stockouts, profit, profitForecast]
    .filter((r) => r.error)
    .map((r) => r.error)

  // The BI service isn't running/deployed — every endpoint failed.
  if (errors.length === 6) {
    return (
      <EmptyState
        icon={ServerOffIcon}
        title="Analytics service unreachable"
        description="The BI API is not responding (it runs separately from the app). Start it locally with uvicorn (services/bi-api) or set BI_API_URL, then reload this page."
      />
    )
  }

  const anySimulated =
    isSimulated(sales.meta) ||
    isSimulated(forecast.meta) ||
    isSimulated(peak.meta) ||
    isSimulated(profit.meta)

  return (
    <div className="space-y-6">
      {anySimulated && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 px-4 py-2.5">
          <Badge variant="secondary">Simulated data</Badge>
          <p className="text-xs text-muted-foreground">
            Some or all figures come from the built-in demo dataset — record real
            sales to replace them.
          </p>
        </div>
      )}

      <KpiRow
        sales={sales.data}
        profit={profit.data}
        forecast={profitForecast.data?.prediction ?? null}
      />
      <PeakHoursSection peak={peak.data} />
      <ForecastSection forecast={forecast.data} />
      <StockoutsSection ranking={stockouts.data?.ranking ?? []} />
      <ProfitSection
        profit={profit.data}
        prediction={profitForecast.data?.prediction ?? null}
      />
    </div>
  )
}

// ---- Sections ----

function KpiRow({
  sales,
  profit,
  forecast,
}: {
  sales: SalesSummary | null
  profit: ProfitSummary | null
  forecast: ProfitForecast | null
}) {
  const stats = [
    {
      title: "Today's revenue",
      value: sales ? myr(sales.today.revenue) : '—',
      sub: sales
        ? `${sales.revenue_change_pct >= 0 ? '+' : ''}${sales.revenue_change_pct}% vs yesterday`
        : undefined,
      icon: BanknoteIcon,
    },
    {
      title: 'Last 7 days',
      value: sales ? myr(sales.last_7_days.revenue) : '—',
      sub: sales ? `${sales.last_7_days.transactions} transactions` : undefined,
      icon: ShoppingBasketIcon,
    },
    {
      title: 'Net profit (30d)',
      value: profit ? myr(profit.totals.net_profit) : '—',
      sub: profit ? `from ${myr(profit.totals.revenue)} revenue` : undefined,
      icon: WalletIcon,
    },
    {
      title: 'Profit forecast (30d)',
      value: forecast ? myr(forecast.predicted_net_profit) : '—',
      sub: forecast ? `predicted from ${myr(forecast.predicted_revenue)} revenue` : undefined,
      icon: TrendingUpIcon,
    },
  ]

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {stats.map((stat) => (
        <Card key={stat.title}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {stat.title}
            </CardTitle>
            <stat.icon className="size-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold tabular-nums">{stat.value}</p>
            {stat.sub && (
              <p className="mt-1 text-xs text-muted-foreground">{stat.sub}</p>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

function PeakHoursSection({ peak }: { peak: PeakHoursData | null }) {
  const branchPeak = peak?.branch_peak_hour
  const top = peak?.products?.[0]
  const wew = peak?.weekday_weekend

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Sales by hour</CardTitle>
          <CardDescription>
            {top ? `Busiest product: ${top.product_name}` : 'No hourly sales in range'}
            {branchPeak
              ? ` · Branch peak ${hourLabel(branchPeak.hour)} (${branchPeak.quantity} units)`
              : ''}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {top ? (
            <HourlyBarChart
              byHour={top.sales_by_hour}
              highlightHour={top.peak_hours[0]?.hour ?? branchPeak?.hour}
            />
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No data in the selected range.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Top products</CardTitle>
          <CardDescription>By units sold in the last 30 days</CardDescription>
        </CardHeader>
        <CardContent>
          {peak && peak.products.length > 0 ? (
            <ul className="space-y-2">
              {peak.products.slice(0, 5).map((p) => (
                <li
                  key={p.product_name}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <span className="truncate">{p.product_name}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {p.total_quantity} units
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">No data.</p>
          )}
          {wew && (wew.weekday_total > 0 || wew.weekend_total > 0) && (
            <div className="mt-4 flex items-center gap-2 border-t pt-3 text-xs text-muted-foreground">
              <FlameIcon className="size-3.5" />
              Weekday {wew.weekday_total} · Weekend {wew.weekend_total} units
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function ForecastSection({ forecast }: { forecast: ForecastData | null }) {
  const products = forecast?.products ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle>Next 7-day forecast</CardTitle>
        <CardDescription>
          Per-product daily quantity, modelled with Holt-Winters (or a
          moving-average fallback on short history).
        </CardDescription>
      </CardHeader>
      <CardContent>
        {products.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No forecastable sales history in the selected range.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {products.slice(0, 6).map((p) => {
              const trend = TREND_META[p.trend as keyof typeof TREND_META] ?? TREND_META.stable
              const TrendIcon = trend.icon
              return (
                <div
                  key={p.product_name}
                  className="rounded-lg border bg-muted/20 p-4"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium">
                      {p.product_name}
                    </span>
                    <span
                      className={`flex shrink-0 items-center gap-1 text-xs font-medium ${trend.className}`}
                    >
                      <TrendIcon className="size-3.5" />
                      {p.pct_change > 0 ? '+' : ''}
                      {p.pct_change}%
                    </span>
                  </div>
                  <AreaChart
                    points={p.points.map((pt) => ({
                      label: pt.day.slice(5),
                      value: pt.quantity,
                    }))}
                    height={180}
                  />
                  <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">
                    {p.insight}
                  </p>
                  {p.simulated_history && (
                    <Badge variant="secondary" className="mt-2">
                      simulated history
                    </Badge>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function StockoutsSection({ ranking }: { ranking: StockoutRanking[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Stockout ranking</CardTitle>
        <CardDescription>
          Products ranked by how often they ran out in the last 30 days.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {ranking.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No stockouts recorded — that&apos;s a good thing.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>Ingredient</TableHead>
                <TableHead className="text-right">Times out</TableHead>
                <TableHead className="text-right">Avg duration</TableHead>
                <TableHead className="text-right">Lost sales</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ranking.slice(0, 8).map((r) => (
                <TableRow key={r.product_name}>
                  <TableCell className="font-medium">{r.product_name}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {r.ingredient_name ?? '—'}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <PackageXIcon className="size-3.5 text-muted-foreground" />
                      {r.stockout_count}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.avg_duration_minutes > 0
                      ? `${r.avg_duration_minutes} min`
                      : '—'}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.total_estimated_lost_sales > 0
                      ? myr(r.total_estimated_lost_sales)
                      : '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}

function ProfitSection({
  profit,
  prediction,
}: {
  profit: ProfitSummary | null
  prediction: ProfitForecast | null
}) {
  const daily = profit?.periods?.daily ?? []
  const t = profit?.totals

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Daily revenue vs net profit</CardTitle>
          <CardDescription>Last 30 days, from recorded sales and expenses</CardDescription>
        </CardHeader>
        <CardContent>
          {daily.length >= 2 ? (
            <AreaChart
              points={daily.map((d) => ({
                label: d.period.slice(5),
                value: d.revenue,
              }))}
            />
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Not enough data to chart yet.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>30-day outlook</CardTitle>
          <CardDescription>Predicted next month</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {prediction ? (
            <>
              <dl className="space-y-1.5 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Revenue</dt>
                  <dd className="tabular-nums">{myr(prediction.predicted_revenue)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">COGS</dt>
                  <dd className="tabular-nums">− {myr(prediction.predicted_cogs)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Fixed expenses</dt>
                  <dd className="tabular-nums">
                    − {myr(prediction.fixed_expenses)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2 border-t pt-1.5 font-medium">
                  <dt>Net profit</dt>
                  <dd className="tabular-nums">
                    {myr(prediction.predicted_net_profit)}
                  </dd>
                </div>
              </dl>
              <div className="rounded-md bg-muted/40 p-3">
                <p className="mb-1 flex items-center gap-1 text-xs font-medium text-muted-foreground">
                  <InfoIcon className="size-3.5" /> Assumptions
                </p>
                <ul className="list-inside list-disc space-y-0.5 text-xs text-muted-foreground">
                  {prediction.assumptions.slice(0, 4).map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              </div>
            </>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No prediction available.
            </p>
          )}
          {t && (
            <p className="text-xs text-muted-foreground">
              Trailing 30 days: gross {myr(t.gross_profit)} · net {myr(t.net_profit)}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function AnalyticsSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i}>
            <CardHeader className="pb-2">
              <Skeleton className="h-4 w-24" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-9 w-28" />
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <Skeleton className="h-5 w-40" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-40 w-full" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <Skeleton className="h-5 w-28" />
          </CardHeader>
          <CardContent className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-4 w-full" />
            ))}
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-36" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-60 w-full" />
        </CardContent>
      </Card>
    </div>
  )
}
