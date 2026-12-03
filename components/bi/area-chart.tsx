'use client'

import { Area, AreaChart as RechartsAreaChart, CartesianGrid, XAxis, YAxis } from 'recharts'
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
    label: 'Value',
    color: 'var(--chart-1)',
  },
} satisfies ChartConfig

// AreaChart over the shadcn chart component (Recharts), keeping the old
// {label, value} points interface from components/bi/charts.tsx so pages
// swap charts with minimal changes. Interactive: hover tooltip, animated.
export function AreaChart({
  points,
  height = 220,
  className,
}: {
  points: ChartPoint[]
  className?: string
  height?: number
}) {
  if (points.length < 2) return null

  return (
    <ChartContainer config={chartConfig} className={className} style={{ height }}>
      <RechartsAreaChart
        data={points}
        margin={{ left: 12, right: 12, top: 8, bottom: 0 }}
      >
        <ChartStyle id="area-chart-variables" config={chartConfig} />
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
          fill="var(--color-value)"
          fillOpacity={0.15}
          strokeWidth={2}
        />
      </RechartsAreaChart>
    </ChartContainer>
  )
}
