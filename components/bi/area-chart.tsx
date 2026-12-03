'use client'

import {
  Area,
  AreaChart as RechartsAreaChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from 'recharts'
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartStyle,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'

export type ChartPoint = { label: string; value: number }

const chartConfig = {
  value: {
    label: 'Value',
    color: 'var(--chart-1)',
  },
} satisfies ChartConfig

// AreaChart over the shadcn chart component (Recharts): gradient fill,
// legend, hover tooltip, animated entrance — matching the shadcn
// "Area Chart - Interactive" example styling.
export function AreaChart({
  points,
  height = 288,
  className,
}: {
  points: ChartPoint[]
  className?: string
  height?: number
}) {
  if (points.length < 2) return null

  return (
    <ChartContainer config={chartConfig} className={className} style={{ height }}>
      <RechartsAreaChart data={points} margin={{ left: 12, right: 12, top: 8 }}>
        <ChartStyle id="area-chart-variables" config={chartConfig} />
        <defs>
          <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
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
          width={38}
          tickLine={false}
          axisLine={false}
          tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
        />
        <ChartTooltip
          cursor={{ stroke: 'var(--muted-foreground)', strokeDasharray: '3 3' }}
          content={<ChartTooltipContent indicator="line" hideLabel />}
        />
        <Area
          dataKey="value"
          type="monotone"
          isAnimationActive
          stroke="var(--color-value)"
          strokeWidth={2}
          fill="url(#areaFill)"
        />
        <ChartLegend content={<ChartLegendContent />} />
      </RechartsAreaChart>
    </ChartContainer>
  )
}
