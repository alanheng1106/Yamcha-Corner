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
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Progress } from '@/components/ui/progress'
import { AreaChart } from '@/components/bi/area-chart'
import { fetchBi } from '@/lib/bi'
import { getDictionary } from '@/lib/i18n/server'

export const metadata = { title: 'AI Forecast | Yamcha Corner' }

// ---- API payload types (shapes from services/bi-api, Person 4) ----

type ForecastPoint = { day: string; quantity: number; lower: number; upper: number }
type Validation = {
  folds?: number
  steps?: number
  ml_mae?: number
  ml_mape_pct?: number
  naive_mae?: number
  selected?: string
}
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
  validation?: Validation | null
  feature_importances?: Record<string, number>
  points: ForecastPoint[]
}
type ForecastData = { horizon_days: number; products: ForecastProduct[] }

const TREND_META = {
  growing: { icon: TrendingUpIcon, className: 'text-green-600 dark:text-green-400' },
  declining: { icon: TrendingDownIcon, className: 'text-red-600 dark:text-red-400' },
  stable: { icon: MinusIcon, className: 'text-muted-foreground' },
} as const

const METHOD_LABEL: Record<string, string> = {
  ml_gbm: 'Gradient-boosted ML (lags + calendar features)',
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
      <Suspense
        fallback={
          <div className="mb-6 space-y-2">
            <Skeleton className="h-8 w-36" />
            <Skeleton className="h-4 w-96" />
          </div>
        }
      >
        <ForecastHeader />
      </Suspense>
      <Suspense fallback={<ForecastSkeleton />}>
        <ForecastContent />
      </Suspense>
    </div>
  )
}

async function ForecastHeader() {
  const { t } = await getDictionary()
  return (
    <PageHeader
      title={t('forecast.title')}
      description={t('forecast.description')}
    />
  )
}

async function ForecastContent() {
  // Request-time rendering: the date range and API call must not be
  // captured into the static prerender shell (Cache Components).
  await io()
  const { t } = await getDictionary()

  // Full history (capped at 150 days) so the ML model has the long
  // window it needs: with only 30 days it never enters the competition.
  const to = new Date()
  const from = new Date(to.getTime() - 149 * 86400_000)
  const q = `date_from=${from.toISOString().slice(0, 10)}&date_to=${to.toISOString().slice(0, 10)}`

  const forecast = await fetchBi<ForecastData>(`/api/bi/forecast/products?${q}&days=30`)
  if (forecast.error) {
    return (
      <EmptyState
        icon={ServerOffIcon}
        title={t('analytics.biUnreachableTitle')}
        description={t('analytics.biUnreachableDesc')}
      />
    )
  }

  const products = forecast.data?.products ?? []

  if (products.length === 0) {
    return (
      <EmptyState
        icon={SparklesIcon}
        title={t('forecast.emptyTitle')}
        description={t('forecast.emptyDesc')}
      />
    )
  }

  return (
    <div className="space-y-6">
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
                    {p.method === 'ml_gbm' && (
                      <Badge variant="secondary" className="ml-2">
                        ML
                      </Badge>
                    )}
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
              {p.validation && (
                <p className="mt-3 text-xs text-muted-foreground">
                  {p.validation.selected === 'ml_gbm' ? (
                    <>
                      ML selected by walk-forward validation (
                      {p.validation.folds} folds × {p.validation.steps} days):
                      MAE {p.validation.ml_mae} vs naive {p.validation.naive_mae}{' '}
                      (MAPE {p.validation.ml_mape_pct}%).
                    </>
                  ) : (
                    <>
                      Walk-forward validation ({p.validation.folds} folds ×{' '}
                      {p.validation.steps} days): the statistical model matched
                      or beat ML (MAE {p.validation.ml_mae} vs naive{' '}
                      {p.validation.naive_mae}), so it serves this forecast.
                    </>
                  )}
                </p>
              )}
              {p.method === 'ml_gbm' &&
                p.feature_importances &&
                Object.keys(p.feature_importances).length > 0 && (
                  <Accordion className="mt-2">
                    <AccordionItem value="features" className="border-none">
                      <AccordionTrigger className="text-xs text-muted-foreground">
                        Top features
                      </AccordionTrigger>
                      <AccordionContent>
                        <ul className="space-y-1">
                          {Object.entries(p.feature_importances)
                            .sort((a, b) => b[1] - a[1])
                            .map(([name, weight]) => (
                              <li key={name} className="flex items-center gap-2 text-xs">
                                <span className="w-36 shrink-0 truncate text-muted-foreground">
                                  {name}
                                </span>
                                <Progress value={weight * 100} className="h-1.5 flex-1" />
                                <span className="tabular-nums text-muted-foreground">
                                  {Math.round(weight * 100)}%
                                </span>
                              </li>
                            ))}
                        </ul>
                      </AccordionContent>
                    </AccordionItem>
                  </Accordion>
                )}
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
