'use client'

import { Bar, BarChart as RechartsBarChart, CartesianGrid, Cell, XAxis, YAxis } from 'recharts'
import {
  ChartContainer,
  ChartStyle,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'

export type WasteChartPoint = { label: string; value: number; sub?: string }

const chartConfig = {
  value: {
    label: 'Waste',
    color: 'var(--chart-1)',
  },
} satisfies ChartConfig

// Horizontal bar chart for waste breakdowns (by ingredient or by reason),
// styled like the analytics HourlyBarChart: shadcn chart wrapper, grid,
// hover tooltip, animated entrance. Long labels truncate with an ellipsis
// so rows stay aligned; the full label and cost show in the tooltip.
export function WasteBarChart({
  points,
  valueLabel = 'Cost (RM)',
  formatValue,
  height,
  className,
}: {
  points: WasteChartPoint[]
  valueLabel?: string
  formatValue?: (v: number) => string
  height?: number
  className?: string
}) {
  if (points.length === 0 || points.every((p) => p.value <= 0)) return null
  const fmt = formatValue ?? ((v: number) => v.toFixed(2))
  const barHeight = 28
  const chartHeight = height ?? Math.max(points.length * barHeight + 24, 120)

  return (
    <ChartContainer
      config={chartConfig}
      className={className}
      style={{ height: chartHeight }}
    >
      <RechartsBarChart
        data={points}
        layout="vertical"
        margin={{ left: 8, right: 16, top: 4, bottom: 4 }}
      >
        <ChartStyle id="waste-bar-chart-variables" config={chartConfig} />
        <CartesianGrid horizontal={false} strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis
          type="number"
          tickLine={false}
          axisLine={false}
          tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
          tickFormatter={(v: number) => fmt(v)}
        />
        <YAxis
          type="category"
          dataKey="label"
          width={120}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
          // long ingredient names truncate; the tooltip shows the full label
          tickFormatter={(label: string) =>
            label.length > 16 ? `${label.slice(0, 15)}…` : label
          }
        />
        <ChartTooltip
          cursor={{ fill: 'var(--muted)', opacity: 0.4 }}
          content={
            <ChartTooltipContent
              indicator="line"
              hideLabel
              formatter={(value, _name, item) => {
                const v = Number(value)
                const p = item?.payload as WasteChartPoint | undefined
                return (
                  <div className="flex w-full items-center justify-between gap-4">
                    <span className="truncate">{p?.label}</span>
                    <span className="font-medium tabular-nums">
                      {valueLabel} {fmt(v)}
                      {p?.sub ? ` · ${p.sub}` : ''}
                    </span>
                  </div>
                )
              }}
            />
          }
        />
        <Bar dataKey="value" isAnimationActive radius={[0, 4, 4, 0]} fill="var(--color-value)">
          {points.map((p) => (
            <Cell key={p.label} fill={p.value > 0 ? 'var(--color-value)' : 'var(--muted)'} />
          ))}
        </Bar>
      </RechartsBarChart>
    </ChartContainer>
  )
}
