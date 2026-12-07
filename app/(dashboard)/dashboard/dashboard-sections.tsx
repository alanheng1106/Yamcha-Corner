import Link from 'next/link'
import {
  ArrowRightIcon,
  CalendarClockIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  CoinsIcon,
  ShoppingCartIcon,
  Trash2Icon,
} from 'lucide-react'
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { DailyAreaChart } from '@/components/bi/daily-area-chart'
import { WasteTrendChart } from '@/components/bi/waste-daily-chart'
import { createClient } from '@/lib/supabase/server'
import { getDictionary } from '@/lib/i18n/server'

// Five dashboard sections, all server-rendered with direct Supabase
// queries (same pattern as DashboardCards) and the shared BI chart
// components. Each is wrapped in its own Suspense boundary by the page
// so slow sections stream in independently.

function isoDay(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function dayRange(daysBack: number): { from: string; to: string } {
  const now = new Date()
  const start = new Date(now)
  start.setDate(start.getDate() - daysBack)
  return { from: isoDay(start), to: isoDay(now) }
}

function daysFromNow(n: number): Date {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d
}

// Last n days ending today, zero-filled: [{label: "MM-DD", value: 0}, ...]
function zeroFilledDays(n: number): Map<string, number> {
  const days = new Map<string, number>()
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    days.set(isoDay(d), 0)
  }
  return days
}

function rm(value: number): string {
  return `RM ${value.toLocaleString('en-MY', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export async function TodaySnapshot() {
  const supabase = await createClient()
  const { t } = await getDictionary()
  const today = isoDay(new Date())

  const [{ data: sales }, { data: waste }] = await Promise.all([
    supabase
      .from('sales_transactions')
      .select('total_amount')
      .gte('transaction_time', `${today}T00:00:00`)
      .lte('transaction_time', `${today}T23:59:59`),
    supabase
      .from('food_waste_records')
      .select('estimated_cost')
      .eq('waste_date', today),
  ])

  const revenue = (sales ?? []).reduce(
    (sum, row) => sum + Number(row.total_amount ?? 0),
    0
  )
  const transactions = sales?.length ?? 0
  const wasteCost = (waste ?? []).reduce(
    (sum, row) => sum + Number(row.estimated_cost ?? 0),
    0
  )

  const stats = [
    {
      title: t('dashboard.revenueToday'),
      value: revenue > 0 ? rm(revenue) : '—',
      sub:
        transactions > 0
          ? `${transactions} ${t(
              transactions === 1
                ? 'dashboard.transaction'
                : 'dashboard.transactions'
            )}`
          : t('dashboard.noSalesToday'),
      icon: CoinsIcon,
      iconClass: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    },
    {
      title: t('dashboard.wasteCostToday'),
      value: wasteCost > 0 ? rm(wasteCost) : '—',
      sub:
        (waste?.length ?? 0) > 0
          ? `${waste?.length} ${t(
              waste?.length === 1 ? 'dashboard.record' : 'dashboard.records'
            )}`
          : t('dashboard.noWasteToday'),
      icon: Trash2Icon,
      iconClass:
        wasteCost > 0
          ? 'bg-destructive/10 text-destructive'
          : 'bg-muted text-muted-foreground',
    },
    {
      title: t('dashboard.transactionsToday'),
      value: String(transactions),
      sub: transactions > 0 ? t('dashboard.recordedViaPos') : t('dashboard.quietDay'),
      icon: ShoppingCartIcon,
      iconClass: 'bg-primary/10 text-primary',
    },
  ]

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {stats.map((stat) => (
        <Card key={stat.title}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {stat.title}
            </CardTitle>
            <div className={`flex size-8 items-center justify-center rounded-lg ${stat.iconClass}`}>
              <stat.icon className="size-4" />
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold tracking-tight tabular-nums">{stat.value}</p>
            <p className="mt-1 text-xs text-muted-foreground">{stat.sub}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

export async function SalesTrendCard() {
  const supabase = await createClient()
  const { t } = await getDictionary()
  const { from, to } = dayRange(13)

  const { data: sales } = await supabase
    .from('sales_transactions')
    .select('transaction_time, total_amount')
    .gte('transaction_time', `${from}T00:00:00`)
    .lte('transaction_time', `${to}T23:59:59`)
    .order('transaction_time', { ascending: true })

  const days = zeroFilledDays(14)
  for (const row of sales ?? []) {
    const day = (row.transaction_time ?? '').slice(0, 10)
    if (days.has(day)) {
      days.set(day, (days.get(day) ?? 0) + Number(row.total_amount ?? 0))
    }
  }
  const points = [...days.entries()].map(([day, value]) => ({
    label: day.slice(5),
    value: Math.round(value * 100) / 100,
  }))

  const values = [...days.values()]
  const thisWeekSales = values.slice(7).reduce((a, b) => a + b, 0)
  const lastWeekSales = values.slice(0, 7).reduce((a, b) => a + b, 0)
  const totalSales = values.reduce((a, b) => a + b, 0)
  const hasData = points.some((p) => p.value > 0)

  let delta: React.ReactNode = null
  if (hasData && lastWeekSales > 0) {
    const change = ((thisWeekSales - lastWeekSales) / lastWeekSales) * 100
    const up = change >= 0
    delta = (
      <Badge
        className={
          up
            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
            : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
        }
      >
        {up ? '+' : ''}
        {Math.round(change)}% {t('dashboard.vsPriorWeek')}
      </Badge>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('dashboard.salesTrend')}</CardTitle>
        <CardAction>
          <Link
            href="/analytics"
            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            {t('dashboard.viewAnalytics')} <ArrowRightIcon className="size-3" />
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3">
        {hasData ? (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-2xl font-semibold tabular-nums">
                  {rm(totalSales)}
                </p>
                {delta}
              </div>
              <span className="text-xs text-muted-foreground">
                {t('dashboard.last14Days')}
              </span>
            </div>
            <DailyAreaChart
              points={points}
              valueLabel={t('dashboard.revenueLabel')}
              currency
              windowLabel={t('dashboard.last14Days')}
              height={180}
              hideFooter
            />
          </>
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {t('dashboard.noSales14')}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

export async function WasteWeekCard() {
  const supabase = await createClient()
  const { t } = await getDictionary()
  const { from, to } = dayRange(13)

  const { data: waste } = await supabase
    .from('food_waste_records')
    .select('waste_date, estimated_cost')
    .gte('waste_date', from)
    .lte('waste_date', to)
    .order('waste_date', { ascending: true })

  const days = zeroFilledDays(14)
  for (const row of waste ?? []) {
    const day = row.waste_date
    if (days.has(day)) {
      days.set(day, (days.get(day) ?? 0) + Number(row.estimated_cost ?? 0))
    }
  }
  const points = [...days.entries()].map(([day, value]) => ({
    label: day.slice(5),
    value: Math.round(value * 100) / 100,
    cost: Math.round(value * 100) / 100,
  }))

  const values = [...days.values()]
  const thisWeek = values.slice(7).reduce((a, b) => a + b, 0)
  const lastWeek = values.slice(0, 7).reduce((a, b) => a + b, 0)
  const hasData = points.some((p) => p.value > 0)

  // Week-over-week delta badge: waste going up is bad (destructive),
  // going down is good (emerald), matching the waste page's palette.
  let delta: React.ReactNode = null
  if (hasData && lastWeek > 0) {
    const change = ((thisWeek - lastWeek) / lastWeek) * 100
    const up = change >= 0
    delta = (
      <Badge
        className={
          up
            ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
            : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
        }
      >
        {up ? '+' : ''}
        {Math.round(change)}% {t('dashboard.vsLastWeek')}
      </Badge>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('dashboard.wasteThisWeek')}</CardTitle>
        <CardAction>
          <Link
            href="/waste"
            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            {t('dashboard.viewWaste')} <ArrowRightIcon className="size-3" />
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3">
        {hasData ? (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-2xl font-semibold tabular-nums">
                  {rm(thisWeek)}
                </p>
                {delta}
              </div>
              <span className="text-xs text-muted-foreground">
                {t('dashboard.last14Days')}
              </span>
            </div>
            <WasteTrendChart points={points} height={180} />
          </>
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {t('dashboard.noWaste14')}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

export async function LowStockCard() {
  const supabase = await createClient()
  const { t } = await getDictionary()

  const { data: inventory } = await supabase
    .from('inventory')
    .select(
      'quantity, reorder_level, ingredients (name, unit)'
    )
    .gt('reorder_level', 0)
    .order('quantity', { ascending: true })
    .limit(100)

  // PostgREST can't compare two columns, so the low-stock filter runs
  // in code (same as the chat assistant's low_stock tool).
  const low = (inventory ?? [])
    .filter((row) => Number(row.quantity) <= Number(row.reorder_level))
    .map((row) => ({
      name: row.ingredients?.name ?? 'Unknown',
      unit: row.ingredients?.unit ?? '',
      quantity: Number(row.quantity),
      reorderLevel: Number(row.reorder_level),
    }))
    // Most critical first: closest to empty relative to its reorder level.
    .sort((a, b) => a.quantity / a.reorderLevel - b.quantity / b.reorderLevel)
    .slice(0, 6)

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('dashboard.lowStock')}</CardTitle>
        <CardAction>
          <Link
            href="/inventory"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            {t('dashboard.viewInventory')} <ArrowRightIcon className="size-3" />
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-1">
        {low.length === 0 ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <CheckCircle2Icon className="size-4 text-emerald-600" />
            {t('dashboard.allStockHealthy')}
          </div>
        ) : (
          low.map((item) => (
            <Link
              key={item.name}
              href={`/inventory?search=${encodeURIComponent(item.name)}`}
              className="group flex items-center justify-between gap-3 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="truncate font-medium">{item.name}</span>
              <span className="flex shrink-0 items-center gap-2 text-xs tabular-nums text-muted-foreground">
                {item.quantity} {item.unit} · {t('dashboard.reorder')} {item.reorderLevel}
                <Badge variant="destructive">{t('dashboard.low')}</Badge>
                <ChevronRightIcon className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
              </span>
            </Link>
          ))
        )}
      </CardContent>
    </Card>
  )
}

export async function ExpiryCard() {
  const supabase = await createClient()
  const { t } = await getDictionary()
  const soon = isoDay(daysFromNow(7))

  const { data: ingredients } = await supabase
    .from('ingredients')
    .select('name, expiry_date')
    .not('expiry_date', 'is', null)
    .lte('expiry_date', soon)
    .order('expiry_date', { ascending: true })
    .limit(8)

  const nowMs = daysFromNow(0).getTime()
  const rows = (ingredients ?? [])
    .map((row) => {
      const daysLeft = Math.ceil(
        (new Date(`${row.expiry_date}T00:00:00`).getTime() - nowMs) /
          (24 * 60 * 60 * 1000)
      )
      return { ...row, daysLeft }
    })
    .sort((a, b) => a.daysLeft - b.daysLeft)

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('dashboard.expiringSoon')}</CardTitle>
        <CardAction>
          <Link
            href="/inventory"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            {t('dashboard.viewInventory')} <ArrowRightIcon className="size-3" />
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-1">
        {rows.length === 0 ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <CalendarClockIcon className="size-4 text-muted-foreground" />
            {t('dashboard.nothingExpiring')}
          </div>
        ) : (
          rows.map((row) => (
            <Link
              key={row.name}
              href={`/inventory?search=${encodeURIComponent(row.name)}`}
              className="group flex items-center justify-between gap-3 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="truncate font-medium">{row.name}</span>
              <span className="flex shrink-0 items-center gap-2 text-xs tabular-nums text-muted-foreground">
                {row.expiry_date}
                {row.daysLeft < 0 ? (
                  <Badge variant="destructive">{t('dashboard.expired')}</Badge>
                ) : (
                  <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                    {row.daysLeft}
                    {t('dashboard.daysLeft')}
                  </Badge>
                )}
                <ChevronRightIcon className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
              </span>
            </Link>
          ))
        )}
      </CardContent>
    </Card>
  )
}

// ---- Suspense fallbacks ----

export function SectionRowSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {Array.from({ length: 3 }).map((_, i) => (
        <Card key={i}>
          <CardHeader className="pb-2">
            <Skeleton className="h-4 w-24" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-9 w-24" />
            <Skeleton className="mt-2 h-3 w-32" />
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

export function ChartCardSkeleton() {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-5 w-28" />
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-4 w-20" />
        </div>
        <Skeleton className="h-[180px] w-full" />
      </CardContent>
    </Card>
  )
}

export function ListCardSkeleton() {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-5 w-24" />
      </CardHeader>
      <CardContent className="space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-6 w-full" />
        ))}
      </CardContent>
    </Card>
  )
}
