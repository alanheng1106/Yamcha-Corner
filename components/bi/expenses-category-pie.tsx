'use client'

import * as am5 from '@amcharts/amcharts5'
import * as am5percent from '@amcharts/amcharts5/percent'
import am5themes_Animated from '@amcharts/amcharts5/themes/Animated'
import am5themes_ResponsiveMax from '@amcharts/amcharts5/themes/ResponsiveMax'
import am5themes_Dark from '@amcharts/amcharts5/themes/Dark'
import { useAmChart } from '@amcharts/amcharts5-react'

export type CategoryDatum = {
  category: string
  catLabel: string
  amount: number
  share: number // 0-100
  color: string // hex, matches the category badge colors
}

// Expenses category pie on amCharts 5, replacing the recharts version
// with the same visual contract: full circle starting at 12 o'clock,
// outside "Category N.N%" labels readable without hovering, and a
// tooltip showing the RM amount plus the share of the range.
//
// Built to the amcharts5-skill rules: useAmChart owns the root
// lifecycle (no manual Root.new/dispose), themes first (Animated +
// ResponsiveMax, Dark last because the card is dark), objects via
// .new(root), and data set last so updates animate.
export function ExpensesCategoryPie({
  data,
  formatValue,
  height = 320,
  className,
}: {
  data: CategoryDatum[]
  /** format the RM amount for the tooltip (client-side; the page is a
      client component so a plain function prop is fine here) */
  formatValue?: (v: number) => string
  height?: number
  className?: string
}) {
  const { ref, result } = useAmChart((root) => {
    root.setThemes([
      am5themes_Animated.new(root),
      am5themes_ResponsiveMax.new(root),
      // the card background is dark, so Dark goes last
      am5themes_Dark.new(root),
    ])

    const chart = root.container.children.push(
      am5percent.PieChart.new(root, {
        endAngle: 270, // full circle, starting and ending at 12 o'clock
      })
    )

    const series = chart.series.push(
      am5percent.PieSeries.new(root, {
        valueField: 'amount',
        categoryField: 'category',
        endAngle: 270,
        // leave ~30% of the half-width for the outside labels so they
        // never clip at the canvas edge
        radius: am5.percent(70),
      })
    )

    // the hidden state lets the pie sweep open on appear()
    series.states.create('hidden', {
      endAngle: -90,
    })

    // each slice keeps its category color; data carries a `color` hex
    series.slices.template.set('fill', am5.color('#71717a'))
    series.slices.template.adapters.add('fill', (_fill, target) => {
      const datum = target.dataItem?.dataContext as CategoryDatum | undefined
      return datum ? am5.color(datum.color) : _fill
    })
    series.slices.template.adapters.add('stroke', (_stroke, target) => {
      const datum = target.dataItem?.dataContext as CategoryDatum | undefined
      return am5.color(datum?.color ?? '#71717a')
    })

    // tooltip: category label, RM amount, share of the range
    series.slices.template.set(
      'tooltipText',
      `{catLabel}: {amount}, {share.formatNumber("#.0")}%`
    )

    // persistent outside labels: "Category N.N%" — no hover needed,
    // same contract as the previous recharts version. Default outside
    // placement with a small radius offset and leader lines; the text
    // template reads the data fields directly.
    series.labels.template.setAll({
      text: '{catLabel} {share.formatNumber("#.0")}%',
      radius: 8,
      textType: 'regular',
      fontSize: 11,
      fontWeight: '500',
    })
    // leader lines connecting labels to their slices
    series.ticks.template.setAll({
      forceHidden: false,
      stroke: am5.color(0x888888),
      strokeOpacity: 0.5,
    })

    return series
  }, [])

  // set data last (per the skill): updates animate instead of rebuilding
  if (result && data.length > 0) {
    result.data.setAll(
      data.map((d) => ({
        ...d,
        // pre-formatted tooltip text can't take a function, so the RM
        // formatting is baked into the data as a field
        tooltip: formatValue ? formatValue(d.amount) : d.amount.toFixed(2),
      }))
    )
    result.slices.template.set(
      'tooltipText',
      `{catLabel}: {tooltip}, {share.formatNumber("#.0")}%`
    )
  }

  return <div ref={ref} className={className} style={{ height }} />
}
