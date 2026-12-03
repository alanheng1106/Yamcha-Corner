// Server-renderable SVG charts for the analytics page — no client JS,
// no chart library. Each takes plain data and draws a compact, labelled
// line or bar chart that works in both light and dark themes.

import { cn } from 'cn'

const LINE_COLOR = 'stroke-chart-1'
const AREA_FILL = 'fill-chart-1/15'
const BAR_FILL = 'fill-chart-1'

type Point = { label: string; value: number }

function niceCeil(v: number): number {
  if (v <= 0) return 1
  const exp = Math.floor(Math.log10(v))
  const base = Math.pow(10, exp)
  const scaled = v / base
  const nice = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10
  return nice * base
}

function niceFormat(v: number): string {
  if (v >= 1000) return `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k`
  if (v >= 100) return Math.round(v).toString()
  return Number.isInteger(v) ? v.toString() : v.toFixed(1)
}

function hoursToPoints(byHour: Record<string, number>): Point[] {
  return Array.from({ length: 24 }, (_, h) => ({
    label: `${String(h).padStart(2, '0')}h`,
    value: byHour[String(h)] ?? 0,
  }))
}

// Max-value label drawn at the top-left of a chart.
function GridLines({ yMax }: { yMax: number }) {
  return (
    <text
      x={0}
      y={10}
      className="fill-muted-foreground text-[9px]"
      textAnchor="start"
    >
      {niceFormat(yMax)}
    </text>
  )
}

export function LineChart({
  points,
  className,
  height = 160,
}: {
  points: Point[]
  className?: string
  height?: number
}) {
  if (points.length < 2) return null
  const w = 600
  const h = height
  const padT = 14
  const padB = 18
  const yMax = niceCeil(Math.max(...points.map((p) => p.value)))
  const x = (i: number) => (i / (points.length - 1)) * w
  const y = (v: number) => h - padB - (v / yMax) * (h - padT - padB)

  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(p.value)}`).join(' ')
  const area = `${line} L${w},${h - padB} L0,${h - padB} Z`

  const ticks = [0, Math.floor((points.length - 1) / 2), points.length - 1]
  const shown = new Set<number>()

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className={cn('w-full', className)}
      role="img"
      aria-label="Line chart"
      preserveAspectRatio="none"
    >
      <path d={area} className={AREA_FILL} stroke="none" />
      <path
        d={line}
        className={cn(LINE_COLOR, 'vector-effect-non-scaling-stroke')}
        fill="none"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {ticks.map((i) => {
        if (shown.has(i)) return null
        shown.add(i)
        return (
          <text
            key={i}
            x={Math.min(Math.max(x(i), 14), w - 14)}
            y={h - 4}
            textAnchor="middle"
            className="fill-muted-foreground text-[10px]"
          >
            {points[i].label}
          </text>
        )
      })}
      <GridLines yMax={yMax} />
    </svg>
  )
}

export function BarChart({
  points,
  className,
  height = 140,
  highlightIndex,
}: {
  points: Point[]
  className?: string
  height?: number
  highlightIndex?: number
}) {
  if (points.length === 0) return null
  const w = 600
  const h = height
  const padT = 14
  const padB = 16
  const yMax = niceCeil(Math.max(...points.map((p) => p.value)))
  const n = points.length
  const gap = Math.max(1, Math.min(4, Math.floor(w / n / 6)))
  const barW = (w - gap * (n - 1)) / n
  const barH = (v: number) => (v / yMax) * (h - padT - padB)

  const labelEvery = n > 14 ? 6 : n > 7 ? 2 : 1

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className={cn('w-full', className)}
      role="img"
      aria-label="Bar chart"
      preserveAspectRatio="none"
    >
      {points.map((p, i) => {
        const bh = barH(p.value)
        const isPeak = i === highlightIndex
        return (
          <g key={i}>
            <rect
              x={i * (barW + gap)}
              y={h - padB - bh}
              width={barW}
              height={Math.max(bh, p.value > 0 ? 1.5 : 0)}
              className={isPeak ? 'fill-chart-2' : BAR_FILL}
              rx={Math.min(2, barW / 2)}
            />
            {i % labelEvery === 0 && (
              <text
                x={i * (barW + gap) + barW / 2}
                y={h - 4}
                textAnchor="middle"
                className="fill-muted-foreground text-[10px]"
              >
                {p.label}
              </text>
            )}
          </g>
        )
      })}
      <GridLines yMax={yMax} />
    </svg>
  )
}

// 24-hour sales distribution; the peak hour bar is highlighted.
export function HourlyBars({
  byHour,
  highlightHour,
}: {
  byHour: Record<string, number>
  highlightHour?: number | null
}) {
  const points = hoursToPoints(byHour)
  const highlightIndex =
    highlightHour != null && byHour[String(highlightHour)] ? highlightHour : undefined
  return <BarChart points={points} highlightIndex={highlightIndex} />
}
