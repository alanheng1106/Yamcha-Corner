"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { SproutIcon, TrendingUpIcon, TrendingDownIcon, MinusIcon, CalendarClockIcon, WalletIcon } from "lucide-react";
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
};

type Ingredient = {
  id: string;
  name: string;
  unit: string;
  cost_per_unit: number;
};

type Prediction = {
  ingredient: Ingredient;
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

function buildPredictions(
  records: WasteRecord[],
  ingredients: Ingredient[]
): Prediction[] {
  const { dateISO } = tomorrowMY();
  const target = new Date(dateISO + "T00:00:00Z");
  const dates = weekdayDates(target);

  // per ingredient: waste rows keyed by date
  const byIngredient = new Map<string, Map<string, number>>();
  for (const r of records) {
    if (!r.ingredient_id) continue;
    let m = byIngredient.get(r.ingredient_id);
    if (!m) {
      m = new Map<string, number>();
      byIngredient.set(r.ingredient_id, m);
    }
    m.set(r.waste_date, (m.get(r.waste_date) ?? 0) + Number(r.quantity));
  }

  const lastWeekDate = dates[0]; // exactly 7 days ago

  const predictions: Prediction[] = ingredients.map((ing) => {
    const m = byIngredient.get(ing.id);
    if (!m) {
      return {
        ingredient: ing,
        predictedQty: null,
        lastWeekActual: null,
        predictedRM: null,
        weeksUsed: 0,
        suggestion: "Not enough data",
        trend: "none" as const,
      };
    }
    const weeklies = dates.map((d) => m.get(d) ?? 0).filter((q) => q > 0);
    // count distinct same-weekday dates with any waste (observed weeks)
    const observed = dates.filter((d) => (m.get(d) ?? 0) > 0).length;
    // Include zero weeks in the average only when the ingredient is tracked:
    // average over observed weeks when we have some, to avoid diluting
    // with weeks where the ingredient simply wasn't stocked yet.
    const avgQty =
      weeklies.length > 0 ? weeklies.reduce((s, q) => s + q, 0) / weeklies.length : null;

    const lastWeekActual = m.get(lastWeekDate) ?? null;
    const predictedRM = avgQty !== null ? avgQty * Number(ing.cost_per_unit) : null;

    let trend: Prediction["trend"] = "none";
    let suggestion = "Not enough data";
    if (avgQty !== null) {
      const qty = Math.round(avgQty * 10) / 10;
      const unit = ing.unit;
      if (lastWeekActual !== null) {
        const diff = avgQty - lastWeekActual;
        if (diff > 0.05) {
          trend = "up";
          suggestion = `Tomorrow: expect about ${qty} ${unit}, slightly more than last week — watch prep quantity.`;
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
    }

    return {
      ingredient: ing,
      predictedQty: avgQty,
      lastWeekActual,
      predictedRM,
      weeksUsed: observed,
      suggestion,
      trend,
    };
  });

  return predictions;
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
    const client = createClient();
    const [{ data: recData, error: recError }, { data: ingData, error: ingError }] =
      await Promise.all([
        client
          .from("food_waste_records")
          .select("waste_date, quantity, estimated_cost, ingredient_id")
          .order("waste_date", { ascending: false })
          .limit(5000),
        client.from("ingredients").select("id, name, unit, cost_per_unit").order("name"),
      ]);

    if (recError) setError(recError.message);
    else setRecords(recData ?? []);
    if (ingError) toast.error("Could not load ingredients", { description: ingError.message });
    else setIngredients(ingData ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData, refreshKey]);

  const predictions = tomorrow ? buildPredictions(records, ingredients) : [];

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

  // Top 10 predicted RM by ingredient, for the risk bar chart.
  const riskPoints = withData.slice(0, 10).map((p) => ({
    label: p.ingredient.name,
    value: p.predictedRM ?? 0,
    sub:
      p.predictedQty !== null
        ? `${formatQty(p.predictedQty, p.ingredient.unit)} ${p.ingredient.unit}`
        : undefined,
  }));

  // Same-weekday history for the top-6 riskiest ingredients (grouped bar data).
  const weekdayHistory = useMemo(() => {
    if (!tomorrow || withData.length === 0) return [];
    const target = new Date(tomorrow.dateISO + "T00:00:00Z");
    const dates = weekdayDates(target);
    const byIngredient = new Map<string, Map<string, number>>();
    for (const r of records) {
      if (!r.ingredient_id) continue;
      let m = byIngredient.get(r.ingredient_id);
      if (!m) {
        m = new Map<string, number>();
        byIngredient.set(r.ingredient_id, m);
      }
      m.set(r.waste_date, (m.get(r.waste_date) ?? 0) + Number(r.quantity));
    }
    return withData.slice(0, 6).map((p) => {
      const m = byIngredient.get(p.ingredient.id);
      const weeklies = dates
        .slice()
        .reverse()
        .map((d) => (m?.get(d) ?? 0) * Number(p.ingredient.cost_per_unit));
      return {
        name: p.ingredient.name,
        predicted: p.predictedRM ?? 0,
        weeklies, // oldest first, 8 entries
      };
    });
  }, [records, withData, tomorrow]);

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
          {/* KPI row */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Predicted waste (tomorrow)
                </CardTitle>
                <CalendarClockIcon className="size-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <p className="text-3xl font-semibold tabular-nums text-red-600">
                  {withData.length > 0 ? rm(totalPredictedRM) : "—"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {withData.length > 0
                    ? `${WEEKDAYS[tomorrow?.weekday ?? 0]} same-weekday average · ${withData.length} ingredients`
                    : "Needs ≥ 4 weeks of history"}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Biggest risk
                </CardTitle>
                <WalletIcon className="size-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <p className="text-3xl font-semibold tabular-nums">
                  {topRisk ? topRisk.ingredient.name : "—"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {topRisk?.predictedRM != null
                    ? `${rm(topRisk.predictedRM)} expected (${formatQty(topRisk.predictedQty ?? 0, topRisk.ingredient.unit)} ${topRisk.ingredient.unit})`
                    : "No data"}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  30-day waste
                </CardTitle>
                <TrendingDownIcon className="size-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <p className="text-3xl font-semibold tabular-nums">{rm(trendTotal)}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Actual recorded waste, last 30 days
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Rising vs falling
                </CardTitle>
                <TrendingUpIcon className="size-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <p className="text-3xl font-semibold tabular-nums">
                  {withData.filter((p) => p.trend === "up").length} /{" "}
                  <span className="text-green-600 dark:text-green-400">
                    {withData.filter((p) => p.trend === "down").length}
                  </span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  ingredients trending up / down vs last week
                </p>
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
                    <CardDescription>Predicted waste value by ingredient · top 10</CardDescription>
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

              {/* Same-weekday history per top ingredient */}
              {weekdayHistory.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Same-weekday history — top 6</CardTitle>
                    <CardDescription>
                      What this weekday actually cost in each of the past {MAX_WEEKS} weeks
                      (oldest to newest). The prediction averages these.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="overflow-hidden rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Ingredient</TableHead>
                            {Array.from({ length: MAX_WEEKS }, (_, i) => (
                              <TableHead key={i} className="text-right">
                                W-{MAX_WEEKS - i}
                              </TableHead>
                            ))}
                            <TableHead className="text-right">Predicted</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {weekdayHistory.map((h) => (
                            <TableRow key={h.name}>
                              <TableCell className="font-medium">{h.name}</TableCell>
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
                  <CardTitle>Predictions by ingredient</CardTitle>
                  <CardDescription>
                    Same-weekday average vs last week, with a prep suggestion
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="overflow-hidden rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Ingredient</TableHead>
                          <TableHead className="text-right">Predicted Qty</TableHead>
                          <TableHead className="text-right">Last Week Actual</TableHead>
                          <TableHead>Trend</TableHead>
                          <TableHead className="text-right">Expected RM</TableHead>
                          <TableHead>Suggestion</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {withData.map((p) => {
                          const trend = TREND_META[p.trend];
                          const TrendIcon = trend.icon;
                          return (
                            <TableRow key={p.ingredient.id}>
                              <TableCell className="font-medium">
                                <div className="flex items-center gap-2">
                                  {p.ingredient.name}
                                  <Badge variant="outline" className="text-xs font-normal">
                                    {p.weeksUsed}w
                                  </Badge>
                                </div>
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {p.predictedQty !== null
                                  ? `${formatQty(p.predictedQty, p.ingredient.unit)} ${p.ingredient.unit}`
                                  : "—"}
                              </TableCell>
                              <TableCell className="text-right tabular-nums text-muted-foreground">
                                {p.lastWeekActual !== null
                                  ? `${formatQty(p.lastWeekActual, p.ingredient.unit)} ${p.ingredient.unit}`
                                  : "—"}
                              </TableCell>
                              <TableCell>
                                <span
                                  className={`inline-flex items-center gap-1 text-xs font-medium ${trend.className}`}
                                >
                                  <TrendIcon className="size-3.5" />
                                  {trend.label}
                                </span>
                              </TableCell>
                              <TableCell className="text-right font-medium tabular-nums text-red-600">
                                {rm(p.predictedRM ?? 0)}
                              </TableCell>
                              <TableCell className="max-w-[320px] text-sm text-muted-foreground">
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
                        <Badge key={p.ingredient.id} variant="secondary">
                          {p.ingredient.name}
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
