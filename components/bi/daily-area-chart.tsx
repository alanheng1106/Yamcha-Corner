'use client'

import { TrendingDownIcon, TrendingUpIcon } from 'lucide-react'
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts'

import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'

export type DailyAreaPoint = { label: string; value: number }

const singleConfig = {
  value: {
    label: 'Amount',
    color: 'var(--chart-1)',
  },
} satisfies ChartConfig

// Dual-series config matching the shadcn "Area Chart - Gradient" example
// (desktop/mobile): two stacked gradient areas, series 1 = primary metric,
// series 2 = secondary metric.
const dualConfig = {
  primary: {
    label: 'Revenue',
    color: 'var(--chart-1)',
  },
  secondary: {
    label: 'Expenses',
    color: 'var(--chart-2)',
  },
} satisfies ChartConfig

// Daily area chart with gradient fill, following the shadcn
// "Area Chart - Gradient" example: natural curve, gradient fill fading to
// transparent, dashed grid, hover tooltip, and a footer line summarising
// the trend vs the previous week.
//
// Two modes:
//  - single series (points): one gradient area
//  - dual series (dualPoints): two gradient areas (e.g. revenue vs
//    expenses / net profit), stacked like the shadcn example
export function DailyAreaChart({
  points,
  dualPoints,
  seriesLabels,
  valueLabel = 'Amount',
  currency = false,
  windowLabel = 'Last 30 days',
  height = 200,
  showYAxis = true,
  hideFooter = false,
  className,
  footerClassName,
}: {
  points?: DailyAreaPoint[]
  dualPoints?: { label: string; primary: number; secondary: number }[]
  /** [primary label, secondary label] for the legend + tooltip */
  seriesLabels?: [string, string]
  valueLabel?: string
  /** render values as RM x.xx instead of a plain number (client-side,
      so server components can pass a flag instead of a function) */
  currency?: boolean
  windowLabel?: string
  height?: number
  showYAxis?: boolean
  hideFooter?: boolean
  className?: string
  footerClassName?: string
}) {
  const fmt = currency
    ? (v: number) => `RM ${v.toFixed(2)}`
    : (v: number) => v.toFixed(2)

  if (dualPoints) {
    if (dualPoints.length < 2) return null
    const [primaryLabel = 'Revenue', secondaryLabel = 'Expenses'] =
      seriesLabels ?? []

    const config: ChartConfig = {
      primary: { ...dualConfig.primary, label: primaryLabel },
      secondary: { ...dualConfig.secondary, label: secondaryLabel },
    }

    const primaryTotal = dualPoints.reduce((s, p) => s + p.primary, 0)
    const secondaryTotal = dualPoints.reduce((s, p) => s + p.secondary, 0)

    return (
      <div className={className}>
        <ChartContainer config={config} style={{ height }}>
          <AreaChart
            accessibilityLayer
            data={dualPoints}
            margin={{ left: 12, right: 12, top: 8 }}
          >
            <CartesianGrid
              vertical={false}
              strokeDasharray="3 3"
              stroke="var(--border)"
            />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              minTickGap={24}
              tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
            />
            {showYAxis && (
              <YAxis
                width={44}
                tickLine={false}
                axisLine={false}
                tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                tickFormatter={(v: number) =>
                  v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v)
                }
              />
            )}
            <ChartTooltip
              cursor={{ stroke: 'var(--muted-foreground)', strokeDasharray: '3 3' }}
              content={<ChartTooltipContent indicator="dot" hideLabel />}
            />
            <defs>
              <linearGradient id="dailyAreaPrimaryFill" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="5%"
                  stopColor="var(--color-primary)"
                  stopOpacity={0.8}
                />
                <stop
                  offset="95%"
                  stopColor="var(--color-primary)"
                  stopOpacity={0.1}
                />
              </linearGradient>
              <linearGradient id="dailyAreaSecondaryFill" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="5%"
                  stopColor="var(--color-secondary)"
                  stopOpacity={0.8}
                />
                <stop
                  offset="95%"
                  stopColor="var(--color-secondary)"
                  stopOpacity={0.1}
                />
              </linearGradient>
            </defs>
            <Area
              dataKey="secondary"
              type="monotone"
              fill="url(#dailyAreaSecondaryFill)"
              fillOpacity={0.4}
              stroke="var(--color-secondary)"
              strokeWidth={2}
              stackId="a"
              isAnimationActive
            />
            <Area
              dataKey="primary"
              type="monotone"
              fill="url(#dailyAreaPrimaryFill)"
              fillOpacity={0.4}
              stroke="var(--color-primary)"
              strokeWidth={2}
              stackId="a"
              isAnimationActive
            />
            <ChartLegend content={<ChartLegendContent />} />
          </AreaChart>
        </ChartContainer>
        {/* trend footer OUTSIDE ChartContainer — ResponsiveContainer only
            accepts chart children; a stray div inside breaks the layout */}
        <div
          className={`flex w-full items-start gap-2 pt-2 text-sm ${footerClassName ?? ''}`}
        >
          <div className="grid gap-2">
            <div className="flex items-center gap-2 leading-none font-medium">
              {primaryLabel} {fmt(primaryTotal)} · {secondaryLabel}{' '}
              {fmt(secondaryTotal)}
            </div>
            <div className="flex items-center gap-2 leading-none text-muted-foreground">
              {windowLabel}
            </div>
          </div>
        </div>
      </div>
    )
  }

  // single-series mode
  if (!points || points.length < 2) return null

  const recent = points.slice(-7).reduce((s, p) => s + p.value, 0)
  const prior = points.length >= 14
    ? points.slice(-14, -7).reduce((s, p) => s + p.value, 0)
    : null
  const changePct =
    prior != null && prior > 0 ? ((recent - prior) / prior) * 100 : null
  const total = points.reduce((s, p) => s + p.value, 0)

  return (
    <div className={className}>
      <ChartContainer config={singleConfig} style={{ height }}>
        <AreaChart
          accessibilityLayer
          data={points}
          margin={{ left: 12, right: 12, top: 8 }}
        >
          <CartesianGrid
            vertical={false}
            strokeDasharray="3 3"
            stroke="var(--border)"
          />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            minTickGap={24}
            tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
          />
          {showYAxis && (
            <YAxis
              width={44}
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
              tickFormatter={(v: number) =>
                v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v)
              }
            />
          )}
          <ChartTooltip
            cursor={{ stroke: 'var(--muted-foreground)', strokeDasharray: '3 3' }}
            content={
              <ChartTooltipContent
                indicator="dot"
                hideLabel
                formatter={
                  currency
                    ? (v) => (
                        <span className="font-medium tabular-nums">
                          {fmt(Number(v))}
                        </span>
                      )
                    : undefined
                }
              />
            }
          />
          <defs>
            <linearGradient id="dailyAreaFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="var(--color-value)" stopOpacity={0.5} />
              <stop offset="95%" stopColor="var(--color-value)" stopOpacity={0.03} />
            </linearGradient>
          </defs>
          <Area
            dataKey="value"
            name={valueLabel}
            type="monotone"
            fill="url(#dailyAreaFill)"
            fillOpacity={0.4}
            stroke="var(--color-value)"
            strokeWidth={2}
            isAnimationActive
          />
        </AreaChart>
      </ChartContainer>
      {!hideFooter && (
        <div
          className={`flex w-full items-start gap-2 pt-2 text-sm ${footerClassName ?? ''}`}
        >
          <div className="grid gap-2">
            <div className="flex items-center gap-2 leading-none font-medium">
              {changePct !== null ? (
                <>
                  {changePct >= 0 ? 'Trending up' : 'Trending down'} by{' '}
                  {Math.abs(changePct).toFixed(1)}% vs prior week
                  {changePct >= 0 ? (
                    <TrendingUpIcon className="h-4 w-4" />
                  ) : (
                    <TrendingDownIcon className="h-4 w-4" />
                  )}
                </>
              ) : (
                <>Total {fmt(total)}</>
              )}
            </div>
            <div className="flex items-center gap-2 leading-none text-muted-foreground">
              {windowLabel} · total {fmt(total)}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
