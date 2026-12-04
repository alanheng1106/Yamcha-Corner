'use client'

import { Area, AreaChart as RechartsAreaChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import {
  ChartContainer,
  ChartStyle,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'

export type WasteTrendPoint = { label: string; value: number; cost: number }

const chartConfig = {
  value: {
    label: 'Waste (RM)',
    color: 'var(--destructive)',
  },
} satisfies ChartConfig

const rm = (v: number) =>
  `RM ${v.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// Daily waste cost trend, styled like the analytics AreaChart but in the
// destructive red palette: gradient fill, hover tooltip, animated entrance.
// Falls back to zero-filled days so the timeline never has gaps.
export function WasteTrendChart({
  points,
  height = 240,
  className,
}: {
  points: WasteTrendPoint[]
  height?: number
  className?: string
}) {
  if (points.length === 0) return null

  return (
    <ChartContainer config={chartConfig} className={className} style={{ height }}>
      <RechartsAreaChart data={points} margin={{ left: 12, right: 12, top: 8 }}>
        <ChartStyle id="waste-trend-chart-variables" config={chartConfig} />
        <defs>
          <linearGradient id="wasteTrendFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-value)" stopOpacity={0.5} />
            <stop offset="100%" stopColor="var(--color-value)" stopOpacity={0.03} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={24}
          tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
        />
        <YAxis
          width={44}
          tickLine={false}
          axisLine={false}
          tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
          tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v))}
        />
        <ChartTooltip
          cursor={{ stroke: 'var(--muted-foreground)', strokeDasharray: '3 3' }}
          content={
            <ChartTooltipContent
              indicator="line"
              hideLabel
              formatter={(value) => (
                <span className="font-medium tabular-nums">{rm(Number(value))}</span>
              )}
            />
          }
        />
        <Area
          dataKey="value"
          type="monotone"
          isAnimationActive
          stroke="var(--color-value)"
          strokeWidth={2}
          fill="url(#wasteTrendFill)"
        />
      </RechartsAreaChart>
    </ChartContainer>
  )
}
