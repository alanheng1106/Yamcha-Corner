'use client'

import * as am5percent from '@amcharts/amcharts5/percent'
import am5themes_Animated from '@amcharts/amcharts5/themes/Animated'
import am5themes_ResponsiveMax from '@amcharts/amcharts5/themes/ResponsiveMax'
import am5themes_Dark from '@amcharts/amcharts5/themes/Dark'
import { useAmChart } from '@amcharts/amcharts5-react'

export type CountryDatum = { category: string; value: number }

// The classic seven-country dataset from the amCharts 5 "Animated Pie
// Chart" example. Built per the amcharts5-skill rules: themes first
// (Animated + ResponsiveMax, Dark after them because the app's cards
// are dark), every object through .new(root), data set last, tooltip
// text on the slice template using {valuePercentTotal} for the share.
// useAmChart owns the root lifecycle (created on mount, disposed on
// unmount) — the skill forbids calling Root.new/dispose ourselves.
export function CountriesPieChart({
  data,
  height = 360,
  className,
}: {
  data: CountryDatum[]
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
        valueField: 'value',
        categoryField: 'category',
        endAngle: 270,
      })
    )

    // the hidden state lets the pie sweep open on appear()
    series.states.create('hidden', {
      endAngle: -90,
    })

    // tooltip: country and its share of the total (percent chart
    // placeholder, one decimal like the amCharts example)
    series.slices.template.set('tooltipText', '{category}: {value}, {valuePercentTotal.formatNumber("#.0")}%')

    return series
  }, [])

  // data update without rebuilding the chart
  if (result && data.length > 0) {
    result.data.setAll(data)
  }

  return <div ref={ref} className={className} style={{ height }} />
}
