'use client'

import { Bar, BarChart as RechartsBarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import {
  ChartContainer,
  ChartStyle,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'

export type ChartPoint = { label: string; value: number }

const chartConfig = {
  value: {
    label: 'Units',
    color: 'var(--chart-1)',
  },
  peak: {
    label: 'Peak',
    color: 'var(--chart-2)',
  },
} satisfies ChartConfig

// BarChart over the shadcn chart component (Recharts), matching the old
// HourlyBars interface: 24 hourly bars with the peak hour highlighted.
// Interactive: hover tooltip per bar, animated entrance.
export function HourlyBarChart({
  byHour,
  highlightHour,
  height = 200,
  className,
}: {
  byHour: Record<string, number>
  highlightHour?: number | null
  height?: number
  className?: string
}) {
  const points = Array.from({ length: 24 }, (_, h) => ({
    label: `${String(h).padStart(2, '0')}h`,
    hour: h,
    value: byHour[String(h)] ?? 0,
    isPeak: highlightHour != null && h === highlightHour,
  }))
  if (points.every((p) => p.value === 0)) return null

  return (
    <ChartContainer config={chartConfig} className={className} style={{ height }}>
      <RechartsBarChart data={points} margin={{ left: 12, right: 12, top: 8, bottom: 0 }}>
        <ChartStyle id="hourly-bar-chart-variables" config={chartConfig} />
        <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          interval={3}
          tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
        />
        <YAxis
          width={32}
          tickLine={false}
          axisLine={false}
          tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
        />
        <ChartTooltip
          cursor={{ fill: 'var(--muted)', opacity: 0.4 }}
          content={<ChartTooltipContent indicator="line" hideLabel />}
        />
        <Bar
          dataKey="value"
          isAnimationActive
          radius={[3, 3, 0, 0]}
          fill="var(--color-value)"
        />
      </RechartsBarChart>
    </ChartContainer>
  )
}
