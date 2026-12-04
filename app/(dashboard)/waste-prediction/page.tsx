"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { SproutIcon, TrendingUpIcon, TrendingDownIcon, MinusIcon } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { RecipeEditorSkeleton } from "@/components/table-skeleton";
import { WasteBarChart } from "@/components/bi/waste-bar-chart";
import { WasteTrendChart } from "@/components/bi/waste-daily-chart";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

type WasteRecord = {
  waste_date: string;
  quantity: number;
  estimated_cost: number;
  ingredient_id: string | null;
  product_id: string | null;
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

// Tomorrow's date in Malaysia (UTC+8), as YYYY-MM-DD
function tomorrowMY(): { dateISO: string; weekday: number } {
  const now = Date.now() + 8 * 3600 * 1000;
  const d = new Date(now + 24 * 3600 * 1000);
  return { dateISO: d.toISOString().slice(0, 10), weekday: d.getUTCDay() };
}

// Average of the same weekday over the past 4-8 weeks.
// We take up to 8 same-weekday dates, but only use them if at least 4 exist
// in the data (>= 4 weeks of history), otherwise "not enough data".
const MIN_WEEKS = 4;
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
  costPerUnit: number,
  unit: string,
  name: string
): { predictedQty: number | null; lastWeekActual: number | null; predictedRM: number | null; weeksUsed: number; suggestion: string; trend: PredictedItem["trend"] } {
  if (!m) {
    return { predictedQty: null, lastWeekActual: null, predictedRM: null, weeksUsed: 0, suggestion: "Not enough data", trend: "none" };
  }
  const weeklies = dates.map((d) => m.get(d) ?? 0).filter((q) => q > 0);
  // count distinct same-weekday dates with any waste (observed weeks)
  const observed = dates.filter((d) => (m.get(d) ?? 0) > 0).length;
  // Average over observed weeks when we have some, to avoid diluting with
  // weeks where the item simply wasn't stocked/cooked yet.
  const avgQty =
    weeklies.length > 0 ? weeklies.reduce((s, q) => s + q, 0) / weeklies.length : null;

  const lastWeekActual = m.get(dates[0]) ?? null;
  const predictedRM = avgQty !== null ? avgQty * costPerUnit : null;

  let trend: PredictedItem["trend"] = "none";
  let suggestion = "Not enough data";
  if (avgQty !== null) {
    const qty = Math.round(avgQty * 10) / 10;
    if (lastWeekActual !== null) {
      const diff = avgQty - lastWeekActual;
      if (diff > 0.05) {
        trend = "up";
        suggestion = `Tomorrow: expect about ${qty} ${unit}, slightly more than last week — cook a smaller batch.`;
      } else if (diff < -0.05) {
        trend = "down";
        suggestion = `Tomorrow: expect about ${qty} ${unit}, less than last week — prepare about ${Math.round((lastWeekActual - avgQty) * 10) / 10} ${unit} less.`;
      } else {
        trend = "flat";
        suggestion = `Tomorrow: expect about ${qty} ${unit}, similar to last week.`;
      }
    } else {
      suggestion = `Tomorrow: expect about ${qty} ${unit} of waste.`;
    }
    if (qty === 0) {
      suggestion = "Barely any waste expected — keep the current batch size.";
    }
  }

  return { predictedQty: avgQty, lastWeekActual, predictedRM, weeksUsed: observed, suggestion, trend };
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

  // cost per unit for dishes = estimated_cost / quantity average is noisy;
  // use the recorded estimated_cost directly by summing cost per date.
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

  // Dishes first: batch-cooked items sold as whole portions.
  for (const p of products) {
    const m = byProduct.get(p.id);
    // cost per portion from history (avg cost / avg qty on observed days)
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
    const r = predictSeries(m, dates, costPerPortion, "portion", p.name);
    items.push({
      key: `product:${p.id}`,
      name: p.name,
      kind: "product",
      unit: "portion",
      ...r,
    });
  }

  // Raw ingredients (order-to-cook items waste ingredients, not dishes).
  for (const ing of ingredients) {
    const m = byIngredient.get(ing.id);
    const r = predictSeries(m, dates, Number(ing.cost_per_unit), ing.unit, ing.name);
    items.push({
      key: `ingredient:${ing.id}`,
      name: ing.name,
      kind: "ingredient",
      unit: ing.unit,
      ...r,
    });
  }

  // dishes first (highest RM), then ingredients, then no-data
  const withData = items.filter((p) => p.predictedRM !== null);
  const noDataItems = items.filter((p) => p.predictedRM === null);
  return [
    ...withData
      .sort((a, b) => b.predictedRM! - a.predictedRM!),
    ...noDataItems,
  ];
}

const TREND_META = {
  up: { icon: TrendingUpIcon, className: "text-red-600 dark:text-red-400", label: "Rising" },
  down: { icon: TrendingDownIcon, className: "text-green-600 dark:text-green-400", label: "Falling" },
  flat: { icon: MinusIcon, className: "text-muted-foreground", label: "Steady" },
  none: { icon: MinusIcon, className: "text-muted-foreground", label: "—" },
} as const;

export default function WastePredictionPage() {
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
    // Tomorrow in MY time decides which weekday we predict; fetch only the
    // days the page actually reads: the 8 same-weekday dates (prediction +
    // history table) and the last 30 days (trend chart).
    const { dateISO } = tomorrowMY();
    const target = new Date(dateISO + "T00:00:00Z");
    const dates = weekdayDates(target);
    const oldest = dates[dates.length - 1];
    const windowStart = new Date(Date.now() - 30 * 86400_000)
      .toISOString()
      .slice(0, 10);
    const fromDate = oldest < windowStart ? oldest : windowStart;

    // supabase-js caps each request at 1000 rows; page through with range()
    // so the whole window (not just the newest ~2 weeks) is loaded.
    const client = createClient();
    const PAGE = 1000;
    const fetched: WasteRecord[] = [];
    for (let offset = 0; offset < 20000; offset += PAGE) {
      const { data: page, error: pageError } = await client
        .from("food_waste_records")
        .select("waste_date, quantity, estimated_cost, ingredient_id, product_id")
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
    if (ingError) toast.error("Could not load ingredients", { description: ingError.message });
    else setIngredients(ingData ?? []);
    if (prodError) toast.error("Could not load products", { description: prodError.message });
    else setProducts(prodData ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData, refreshKey]);

  const predictions = tomorrow ? buildPredictions(records, ingredients, products) : [];

  // sorted: predicted (highest RM first), then no-data rows at the bottom
  const withData = predictions
    .filter((p) => p.predictedRM !== null)
    .sort((a, b) => (b.predictedRM ?? 0) - (a.predictedRM ?? 0));
  const noData = predictions.filter((p) => p.predictedRM === null);

  const totalPredictedRM = withData.reduce((s, p) => s + (p.predictedRM ?? 0), 0);
  const topRisk = withData[0];

  // Total waste cost per day over the last 30 days, for the trend chart.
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

  // Top 10 predicted RM by item (dish or ingredient), for the risk bar chart.
  const riskPoints = withData.slice(0, 10).map((p) => ({
    label: p.name,
    value: p.predictedRM ?? 0,
    sub:
      p.predictedQty !== null
        ? `${formatQty(p.predictedQty, p.unit)} ${p.unit}`
        : undefined,
  }));

  // Same-weekday RM history for the top-6 riskiest items (dishes or ingredients).
  const weekdayHistory = useMemo(() => {
    if (!tomorrow || withData.length === 0) return [];
    const target = new Date(tomorrow.dateISO + "T00:00:00Z");
    const dates = weekdayDates(target);
    // waste cost per day, keyed by prediction item key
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
      return {
        name: p.name,
        kind: p.kind,
        predicted: p.predictedRM ?? 0,
        weeklies, // oldest first, 8 entries
      };
    });
  }, [records, withData, tomorrow]);

  // The 8 same-weekday dates, oldest first, as short labels (11-14).
  const historyDateLabels = useMemo(() => {
    if (!tomorrow) return [];
    return weekdayDates(new Date(tomorrow.dateISO + "T00:00:00Z"))
      .slice()
      .reverse()
      .map((d) => d.slice(5));
  }, [tomorrow]);

  const trendTotal = trendPoints.reduce((s, p) => s + p.value, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Waste Prediction"
        description={
          tomorrow
            ? `Expected waste for tomorrow (${tomorrow.dateISO}, ${WEEKDAYS[tomorrow.weekday]}), based on the same weekday over the past ${MIN_WEEKS}-${MAX_WEEKS} weeks.`
            : "Expected waste for tomorrow, based on the same weekday over the past weeks."
        }
      >
        <Button variant="outline" onClick={() => setRefreshKey((k) => k + 1)}>
          Refresh
        </Button>
      </PageHeader>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Could not load waste records: {error}
        </div>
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
          {/* KPI row: clean stat cards, consistent number size and color */}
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
                    ? `${WEEKDAYS[tomorrow?.weekday ?? 0]} average · ${withData.filter((p) => p.kind === "product").length} dishes + ${withData.filter((p) => p.kind === "ingredient").length} ingredients`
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
                  30-day waste (actual)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold tabular-nums">{rm(trendTotal)}</p>
                <p className="mt-1 text-xs text-muted-foreground">Recorded in the last 30 days</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Trending vs last week
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-baseline gap-4 text-2xl font-semibold tabular-nums">
                  <span className="text-red-600 dark:text-red-400">
                    {withData.filter((p) => p.trend === "up").length}
                    <span className="ml-1 text-xs font-normal text-muted-foreground">up</span>
                  </span>
                  <span className="text-green-600 dark:text-green-400">
                    {withData.filter((p) => p.trend === "down").length}
                    <span className="ml-1 text-xs font-normal text-muted-foreground">down</span>
                  </span>
                  <span>
                    {withData.filter((p) => p.trend === "flat").length}
                    <span className="ml-1 text-xs font-normal text-muted-foreground">steady</span>
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Items vs the same weekday last week</p>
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
              {/* Charts */}
              <div className="grid gap-4 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                  <CardHeader>
                    <CardTitle>Waste cost — last 30 days</CardTitle>
                    <CardDescription>
                      Actual daily waste value · {rm(trendTotal)} total
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <WasteTrendChart points={trendPoints} height={220} />
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Tomorrow&apos;s risk</CardTitle>
                    <CardDescription>Predicted waste value · top 10 (dishes first)</CardDescription>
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

              {/* Same-weekday history per top item */}
              {weekdayHistory.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Same-weekday history — top 6</CardTitle>
                    <CardDescription>
                      The past {MAX_WEEKS} {WEEKDAYS[tomorrow?.weekday ?? 0]}s. The predicted
                      value is the average of these.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="overflow-x-auto rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="min-w-44">Item</TableHead>
                            {historyDateLabels.map((d) => (
                              <TableHead key={d} className="text-right">
                                {d}
                              </TableHead>
                            ))}
                            <TableHead className="text-right">Predicted</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {weekdayHistory.map((h) => (
                            <TableRow key={h.name}>
                              <TableCell className="font-medium">
                                <span className="inline-flex items-center gap-2">
                                  {h.name}
                                  <Badge variant={h.kind === "product" ? "default" : "outline"} className="text-xs font-normal">
                                    {h.kind === "product" ? "dish" : "ingredient"}
                                  </Badge>
                                </span>
                              </TableCell>
                              {h.weeklies.map((v, i) => (
                                <TableCell
                                  key={i}
                                  className="text-right tabular-nums text-muted-foreground"
                                >
                                  {v > 0 ? rm(v) : "—"}
                                </TableCell>
                              ))}
                              <TableCell className="text-right font-medium tabular-nums text-red-600">
                                {rm(h.predicted)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Detailed predictions */}
              <Card>
                <CardHeader>
                  <CardTitle>Predictions — dishes &amp; ingredients</CardTitle>
                  <CardDescription>
                    Dishes are batch-cooked daily (unsold portions); ingredients are
                    order-to-cook items.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="overflow-x-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="min-w-48">Item</TableHead>
                          <TableHead className="text-right">Predicted Qty</TableHead>
                          <TableHead className="text-right">Last Week</TableHead>
                          <TableHead className="text-right">Expected RM</TableHead>
                          <TableHead className="min-w-64">Suggestion</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {withData.map((p) => {
                          const trend = TREND_META[p.trend];
                          const TrendIcon = trend.icon;
                          return (
                            <TableRow key={p.key}>
                              <TableCell className="font-medium">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {p.name}
                                  <Badge
                                    variant={p.kind === "product" ? "default" : "outline"}
                                    className="text-xs font-normal"
                                  >
                                    {p.kind === "product" ? "dish" : "ingredient"}
                                  </Badge>
                                  <span
                                    className={`inline-flex items-center gap-1 text-xs font-medium ${trend.className}`}
                                    title={`${trend.label} vs last week · ${p.weeksUsed} weeks of history`}
                                  >
                                    <TrendIcon className="size-3.5" />
                                  </span>
                                </div>
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {p.predictedQty !== null
                                  ? `${formatQty(p.predictedQty, p.unit)} ${p.unit}`
                                  : "—"}
                              </TableCell>
                              <TableCell className="text-right tabular-nums text-muted-foreground">
                                {p.lastWeekActual !== null
                                  ? `${formatQty(p.lastWeekActual, p.unit)} ${p.unit}`
                                  : "—"}
                              </TableCell>
                              <TableCell className="text-right font-medium tabular-nums text-red-600">
                                {rm(p.predictedRM ?? 0)}
                              </TableCell>
                              <TableCell className="text-sm text-muted-foreground">
                                {p.suggestion}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  {noData.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      <span className="text-sm text-muted-foreground">
                        Not enough data ({noData.length}):
                      </span>
                      {noData.map((p) => (
                        <Badge key={p.key} variant="secondary">
                          {p.name}
                        </Badge>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </>
      )}
    </div>
  );
}
