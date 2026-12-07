"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangleIcon, SproutIcon } from 'lucide-react'
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { RecipeEditorSkeleton } from "@/components/table-skeleton";
import { WasteBarChart } from "@/components/bi/waste-bar-chart";
import { WasteTrendChart } from "@/components/bi/waste-daily-chart";
import { toast } from "sonner";
import { friendlyDbError } from "@/lib/friendly-errors";
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useLanguage } from '@/components/i18n/language-provider'

type WasteRecord = {
  waste_date: string;
  quantity: number;
  estimated_cost: number;
  reason: string;
  unit: string;
  ingredient_id: string | null;
  product_id: string | null;
  ingredient: { name: string; unit: string } | null;
  product: { name: string } | null;
};

type Ingredient = {
  id: string;
  name: string;
  unit: string;
  cost_per_unit: number;
};

type Product = {
  id: string;
  name: string;
  selling_price: number;
};

// A predicted item is either a batch-cooked dish (product) or a raw
// ingredient. `key` is a stable unique id; `unit` is "portion" for dishes.
type PredictedItem = {
  key: string;
  name: string;
  kind: "product" | "ingredient";
  unit: string;
  predictedQty: number | null; // null = not enough data
  lastWeekActual: number | null;
  predictedRM: number | null;
  weeksUsed: number;
  suggestion: string;
  trend: "up" | "down" | "flat" | "none";
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const REASON_LABEL: Record<string, string> = {
  overproduction: "Overproduction",
  expired: "Expired",
  spoiled: "Spoiled",
  preparation: "Preparation error",
  other: "Other",
};

// Tomorrow's date in Malaysia (UTC+8), as YYYY-MM-DD
function tomorrowMY(): { dateISO: string; weekday: number } {
  const now = Date.now() + 8 * 3600 * 1000;
  const d = new Date(now + 24 * 3600 * 1000);
  return { dateISO: d.toISOString().slice(0, 10), weekday: d.getUTCDay() };
}

const MAX_WEEKS = 8;

function weekdayDates(target: Date): string[] {
  const dates: string[] = [];
  for (let i = 1; i <= MAX_WEEKS; i++) {
    const d = new Date(target.getTime() - i * 7 * 24 * 3600 * 1000);
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

// Piece units count whole items; kg/L-style units keep decimals.
const PIECE_UNITS = new Set(["pc", "pack", "can", "tin", "box", "bottle", "sack", "tray", "bag"]);

function formatQty(qty: number, unit: string): string {
  if (PIECE_UNITS.has(unit.trim().toLowerCase())) return String(Math.round(qty));
  const rounded = Math.round(qty * 100) / 100;
  return rounded.toFixed(2).replace(/\.?0+$/, "");
}

const rm = (v: number) =>
  `RM ${v.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Same-weekday prediction for one waste series (per dish or ingredient).
function predictSeries(
  m: Map<string, number> | undefined,
  dates: string[],
  costPerUnit: number
): { predictedQty: number | null; lastWeekActual: number | null; predictedRM: number | null; weeksUsed: number } {
  if (!m) {
    return { predictedQty: null, lastWeekActual: null, predictedRM: null, weeksUsed: 0 };
  }
  const weeklies = dates.map((d) => m.get(d) ?? 0).filter((q) => q > 0);
  const observed = dates.filter((d) => (m.get(d) ?? 0) > 0).length;
  const avgQty =
    weeklies.length > 0 ? weeklies.reduce((s, q) => s + q, 0) / weeklies.length : null;
  const lastWeekActual = m.get(dates[0]) ?? null;
  const predictedRM = avgQty !== null ? avgQty * costPerUnit : null;
  return { predictedQty: avgQty, lastWeekActual, predictedRM, weeksUsed: observed };
}

function buildPredictions(
  records: WasteRecord[],
  ingredients: Ingredient[],
  products: Product[]
): PredictedItem[] {
  const { dateISO } = tomorrowMY();
  const target = new Date(dateISO + "T00:00:00Z");
  const dates = weekdayDates(target);

  // waste quantity per item (product or ingredient) keyed by date
  const byProduct = new Map<string, Map<string, number>>();
  const byIngredient = new Map<string, Map<string, number>>();
  for (const r of records) {
    const target = r.product_id ? byProduct : r.ingredient_id ? byIngredient : null;
    const id = r.product_id ?? r.ingredient_id;
    if (!target || !id) continue;
    let m = target.get(id);
    if (!m) {
      m = new Map<string, number>();
      target.set(id, m);
    }
    m.set(r.waste_date, (m.get(r.waste_date) ?? 0) + Number(r.quantity));
  }

  // cost per portion for dishes from history (cost / qty averages)
  const costByProduct = new Map<string, Map<string, number>>();
  for (const r of records) {
    if (!r.product_id) continue;
    let m = costByProduct.get(r.product_id);
    if (!m) {
      m = new Map<string, number>();
      costByProduct.set(r.product_id, m);
    }
    m.set(r.waste_date, (m.get(r.waste_date) ?? 0) + Number(r.estimated_cost));
  }

  const items: PredictedItem[] = [];

  // Dishes: batch-cooked items sold as whole portions.
  for (const p of products) {
    const m = byProduct.get(p.id);
    let costPerPortion = 0;
    const costMap = costByProduct.get(p.id);
    if (m && costMap) {
      let totalQty = 0;
      let totalCost = 0;
      for (const [d, q] of m) {
        totalQty += q;
        totalCost += costMap.get(d) ?? 0;
      }
      if (totalQty > 0) costPerPortion = totalCost / totalQty;
    }
    const r = predictSeries(m, dates, costPerPortion);
    items.push({
      key: `product:${p.id}`,
      name: p.name,
      kind: "product",
      unit: "portion",
      ...r,
      suggestion: "",
      trend: "none",
    });
  }

  // Raw ingredients (order-to-cook items waste ingredients, not dishes).
  for (const ing of ingredients) {
    const m = byIngredient.get(ing.id);
    const r = predictSeries(m, dates, Number(ing.cost_per_unit));
    items.push({
      key: `ingredient:${ing.id}`,
      name: ing.name,
      kind: "ingredient",
      unit: ing.unit,
      ...r,
      suggestion: "",
      trend: "none",
    });
  }

  return items;
}

export default function WastePredictionPage() {
  const { t } = useLanguage()
  const [records, setRecords] = useState<WasteRecord[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  // computed after mount so prerendering never sees an unstable Date.now()
  const [tomorrow, setTomorrow] = useState<{ dateISO: string; weekday: number } | null>(null);

  useEffect(() => {
    setTomorrow(tomorrowMY());
  }, [refreshKey]);

  const fetchData = useCallback(async () => {
    setError(null);
    // Fetch the window the charts read: 30 days for the trend, 14 days for
    // the reason/ingredient breakdowns, and the 8 same-weekday dates for the
    // prediction. supabase-js caps each request at 1000 rows, so page through.
    const { dateISO } = tomorrowMY();
    const target = new Date(dateISO + "T00:00:00Z");
    const dates = weekdayDates(target);
    const oldest = dates[dates.length - 1];
    const windowStart = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
    const fromDate = oldest < windowStart ? oldest : windowStart;

    const client = createClient();
    const PAGE = 1000;
    const fetched: WasteRecord[] = [];
    for (let offset = 0; offset < 20000; offset += PAGE) {
      const { data: page, error: pageError } = await client
        .from("food_waste_records")
        .select(
          "waste_date, quantity, unit, estimated_cost, reason, ingredient_id, product_id, ingredient:ingredients(name, unit), product:products(name)"
        )
        .gte("waste_date", fromDate)
        .order("waste_date", { ascending: false })
        .range(offset, offset + PAGE - 1);
      if (pageError) {
        setError(pageError.message);
        break;
      }
      fetched.push(...(page ?? []));
      if (!page || page.length < PAGE) break;
    }
    setRecords(fetched);

    const [
      { data: ingData, error: ingError },
      { data: prodData, error: prodError },
    ] = await Promise.all([
      client.from("ingredients").select("id, name, unit, cost_per_unit").order("name"),
      client.from("products").select("id, name, selling_price").order("name"),
    ]);
    if (ingError) toast.error("Could not load ingredients", { description: friendlyDbError(ingError, 'Something went wrong. Please try again.') });
    else setIngredients(ingData ?? []);
    if (prodError) toast.error("Could not load products", { description: friendlyDbError(prodError, 'Something went wrong. Please try again.') });
    else setProducts(prodData ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData, refreshKey]);

  const predictions = tomorrow ? buildPredictions(records, ingredients, products) : [];

  // sorted: predicted (highest RM first)
  const withData = predictions
    .filter((p) => p.predictedRM !== null)
    .sort((a, b) => (b.predictedRM ?? 0) - (a.predictedRM ?? 0));

  const totalPredictedRM = withData.reduce((s, p) => s + (p.predictedRM ?? 0), 0);
  const dishCount = withData.filter((p) => p.kind === "product").length;
  const topRisk = withData[0];

  // ---- chart data ----

  // 30-day daily waste cost trend.
  const trendPoints = useMemo(() => {
    const byDate = new Map<string, number>();
    for (const r of records) {
      byDate.set(r.waste_date, (byDate.get(r.waste_date) ?? 0) + Number(r.estimated_cost));
    }
    const days: { label: string; value: number; cost: number }[] = [];
    const today = new Date();
    for (let i = 29; i >= 0; i--) {
      const d = new Date(today.getTime() - i * 86400_000);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const cost = byDate.get(iso) ?? 0;
      days.push({ label: iso.slice(5), value: cost, cost });
    }
    return days;
  }, [records]);

  // 14-day daily waste cost.
  const trend14 = useMemo(() => trendPoints.slice(-14), [trendPoints]);

  // Waste cost grouped by reason (all fetched history).
  const byReason = useMemo(() => {
    const map = new Map<string, { cost: number; count: number }>();
    for (const r of records) {
      const cur = map.get(r.reason) ?? { cost: 0, count: 0 };
      cur.cost += Number(r.estimated_cost);
      cur.count += 1;
      map.set(r.reason, cur);
    }
    return Object.keys(REASON_LABEL)
      .map((reason) => {
        const agg = map.get(reason);
        return {
          label: REASON_LABEL[reason],
          value: agg?.cost ?? 0,
          sub: agg ? `${agg.count} record${agg.count === 1 ? "" : "s"}` : undefined,
        };
      })
      .filter((p) => p.value > 0)
      .sort((a, b) => b.value - a.value);
  }, [records]);

  // Top wasted items (dish or ingredient), by cost.
  const byItem = useMemo(() => {
    const map = new Map<string, { cost: number; qty: number; unit: string }>();
    for (const r of records) {
      const key = r.ingredient?.name ?? r.product?.name ?? "Unknown";
      const cur = map.get(key) ?? { cost: 0, qty: 0, unit: r.unit };
      cur.cost += Number(r.estimated_cost);
      cur.qty += Number(r.quantity);
      map.set(key, cur);
    }
    return Array.from(map.entries())
      .map(([label, { cost, qty, unit }]) => ({
        label,
        value: cost,
        sub: `${formatQty(qty, unit)} ${unit}`,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);
  }, [records]);

  // Tomorrow's predicted waste per item (top 10), for the risk bar chart.
  const riskPoints = withData.slice(0, 10).map((p) => ({
    label: p.name,
    value: p.predictedRM ?? 0,
    sub: p.predictedQty !== null ? `${formatQty(p.predictedQty, p.unit)} ${p.unit}` : undefined,
  }));

  // Same-weekday history: predicted vs the 8 actual weeks for the top items.
  const weekdayHistory = useMemo(() => {
    if (!tomorrow || withData.length === 0) return [];
    const dates = weekdayDates(new Date(tomorrow.dateISO + "T00:00:00Z"));
    const costByKey = new Map<string, Map<string, number>>();
    for (const r of records) {
      const key = r.product_id ? `product:${r.product_id}` : r.ingredient_id ? `ingredient:${r.ingredient_id}` : null;
      if (!key) continue;
      let m = costByKey.get(key);
      if (!m) {
        m = new Map<string, number>();
        costByKey.set(key, m);
      }
      m.set(r.waste_date, (m.get(r.waste_date) ?? 0) + Number(r.estimated_cost));
    }
    return withData.slice(0, 6).map((p) => {
      const m = costByKey.get(p.key);
      const weeklies = dates
        .slice()
        .reverse()
        .map((d) => m?.get(d) ?? 0);
      return { name: p.name, predicted: p.predictedRM ?? 0, weeklies };
    });
  }, [records, withData, tomorrow]);

  // History chart: one series per top item across the 8 same-weekday dates.
  const historySeries = useMemo(() => {
    if (weekdayHistory.length === 0) return null;
    const labels = weekdayDates(new Date((tomorrow?.dateISO ?? "") + "T00:00:00Z"))
      .slice()
      .reverse()
      .map((d) => d.slice(5));
    const series = weekdayHistory.map((h) => ({
      label: h.name,
      points: h.weeklies.map((v, i) => ({ label: labels[i], value: v, cost: v })),
    }));
    return { labels, series };
  }, [weekdayHistory, tomorrow]);

  const trendTotal = trendPoints.reduce((s, p) => s + p.value, 0);
  const trend14Total = trend14.reduce((s, p) => s + p.value, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Waste Prediction"
        description={
          tomorrow
            ? `Expected waste for tomorrow (${tomorrow.dateISO}, ${WEEKDAYS[tomorrow.weekday]}), based on the same weekday over the past 8 weeks.`
            : "Expected waste for tomorrow, based on the same weekday over the past weeks."
        }
      >
        <Button variant="outline" onClick={() => setRefreshKey((k) => k + 1)}>
          Refresh
        </Button>
      </PageHeader>

      {error && (
        <Alert variant="destructive">
          <AlertTriangleIcon />
          <AlertTitle>{t('alert.loadFailedWaste')}</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {loading ? (
        <RecipeEditorSkeleton />
      ) : records.length === 0 ? (
        <EmptyState
          icon={SproutIcon}
          title="No waste history yet"
          description="Record some waste first — predictions need at least 4 weeks of history."
        />
      ) : (
        <>
          {/* KPI row */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Predicted waste (tomorrow)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold tabular-nums">
                  {withData.length > 0 ? rm(totalPredictedRM) : "—"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {withData.length > 0
                    ? `${WEEKDAYS[tomorrow?.weekday ?? 0]} average · ${dishCount} dishes + ${withData.length - dishCount} ingredients`
                    : "Needs ≥ 4 weeks of history"}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Biggest risk
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="truncate text-2xl font-semibold">
                  {topRisk ? topRisk.name : "—"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {topRisk?.predictedRM != null
                    ? `${rm(topRisk.predictedRM)} expected (${formatQty(topRisk.predictedQty ?? 0, topRisk.unit)} ${topRisk.unit}${topRisk.kind === "product" ? "s" : ""})`
                    : "No data"}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  14-day waste (actual)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold tabular-nums">{rm(trend14Total)}</p>
                <p className="mt-1 text-xs text-muted-foreground">Recorded in the last 14 days</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  30-day waste (actual)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold tabular-nums">{rm(trendTotal)}</p>
                <p className="mt-1 text-xs text-muted-foreground">Recorded in the last 30 days</p>
              </CardContent>
            </Card>
          </div>

          {withData.length === 0 ? (
            <EmptyState
              icon={SproutIcon}
              title="Not enough history yet"
              description="At least 4 weeks of waste records are needed for a same-weekday average."
            />
          ) : (
            <>
              {/* Charts row 1: daily trend + tomorrow's risk */}
              <div className="grid gap-4 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                  <CardHeader>
                    <CardTitle>Daily waste cost</CardTitle>
                    <CardDescription>Last 14 days · {rm(trend14Total)} total</CardDescription>
                  </CardHeader>
                  <CardContent>
                    {trend14Total > 0 ? (
                      <WasteTrendChart points={trend14} height={220} />
                    ) : (
                      <p className="py-8 text-center text-sm text-muted-foreground">
                        No waste in the last 14 days.
                      </p>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Tomorrow&apos;s risk</CardTitle>
                    <CardDescription>Predicted waste value · top 10</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <WasteBarChart
                      points={riskPoints}
                      valueLabel=""
                      formatValue={(v) => rm(v)}
                      height={riskPoints.length * 32 + 40}
                    />
                  </CardContent>
                </Card>
              </div>

              {/* Charts row 2: waste by reason + top wasted items */}
              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle>Waste by reason</CardTitle>
                    <CardDescription>Estimated cost, last 30 days</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <WasteBarChart
                      points={byReason}
                      valueLabel=""
                      formatValue={(v) => rm(v)}
                      height={byReason.length * 36 + 40}
                    />
                    {byReason.length === 0 && (
                      <p className="py-8 text-center text-sm text-muted-foreground">No data.</p>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Top wasted items</CardTitle>
                    <CardDescription>By estimated cost · top 10 · dishes &amp; ingredients</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <WasteBarChart
                      points={byItem}
                      valueLabel=""
                      formatValue={(v) => rm(v)}
                      height={byItem.length * 32 + 40}
                    />
                    {byItem.length === 0 && (
                      <p className="py-8 text-center text-sm text-muted-foreground">No data.</p>
                    )}
                  </CardContent>
                </Card>
              </div>

              {/* Charts row 3: same-weekday history per top item (30-day trend
                  per item as area charts, like the Analytics forecast grid) */}
              {historySeries && historySeries.series.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Same-weekday history — top 6</CardTitle>
                    <CardDescription>
                      The past 8 {WEEKDAYS[tomorrow?.weekday ?? 0]}s per item; the prediction
                      averages these.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                      {historySeries.series.map((s) => (
                        <div key={s.label} className="rounded-lg border bg-muted/20 p-4">
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-medium">{s.label}</span>
                            <span className="shrink-0 text-xs font-medium tabular-nums text-red-600">
                              {rm(
                                s.points.reduce((acc, p) => acc + p.value, 0) /
                                  Math.max(s.points.filter((p) => p.value > 0).length, 1)
                              )}
                            </span>
                          </div>
                          <WasteTrendChart points={s.points} height={140} />
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
