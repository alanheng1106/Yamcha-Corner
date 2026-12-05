"use client";

import { useMemo } from "react";
import { ChartPieIcon } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CountriesPieChart, type CountryDatum } from "@/components/bi/countries-pie-chart";

// The seven-country dataset from the amCharts 5 "Animated Pie Chart"
// example — each slice sized by its value, tooltips showing the country
// and its share of the total.
const COUNTRY_DATA: CountryDatum[] = [
  { category: "Lithuania", value: 501.9 },
  { category: "Czechia", value: 301.9 },
  { category: "Ireland", value: 201.1 },
  { category: "Germany", value: 165.8 },
  { category: "Australia", value: 139.9 },
  { category: "Austria", value: 128.3 },
  { category: "UK", value: 99 },
];

export default function PieDemoPage() {
  const total = useMemo(() => COUNTRY_DATA.reduce((sum, d) => sum + d.value, 0), []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pie Chart Demo"
        description="amCharts 5 pie chart with the ResponsiveMax theme — slices sized by value, tooltips showing each country's share."
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Countries by Value</CardTitle>
            <CardDescription>
              Hover a slice to see the country and its share of the total.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CountriesPieChart data={COUNTRY_DATA} height={360} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ChartPieIcon className="size-4 text-muted-foreground" />
              Values
            </CardTitle>
            <CardDescription>Share of the {total.toFixed(1)} total</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {COUNTRY_DATA.map((d) => (
                <li key={d.category} className="flex items-center justify-between text-sm">
                  <span>{d.category}</span>
                  <span className="tabular-nums text-muted-foreground">
                    {d.value.toFixed(1)} · {((d.value / total) * 100).toFixed(1)}%
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
