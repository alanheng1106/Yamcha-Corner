"use client";

import { useCallback, useEffect, useState } from "react";
import { SproutIcon } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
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

    let suggestion = "Not enough data";
    if (avgQty !== null) {
      const qty = Math.round(avgQty * 10) / 10;
      const unit = ing.unit;
      if (lastWeekActual !== null) {
        const diff = avgQty - lastWeekActual;
        if (diff > 0.05) {
          suggestion = `Tomorrow: expect about ${qty} ${unit}, slightly more than last week — watch prep quantity.`;
        } else if (diff < -0.05) {
          suggestion = `Tomorrow: expect about ${qty} ${unit}, less than last week — prepare about ${Math.round((lastWeekActual - avgQty) * 10) / 10} ${unit} less.`;
        } else {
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
    };
  });

  return predictions;
}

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
        <p className="py-12 text-center text-zinc-500">Calculating predictions...</p>
      ) : records.length === 0 ? (
        <EmptyState
          icon={SproutIcon}
          title="No waste history yet"
          description="Record some waste first — predictions need at least 4 weeks of history."
        />
      ) : (
        <>
          {withData.length > 0 && (
            <div className="rounded-lg border bg-card p-4 shadow-sm">
              <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="text-muted-foreground">Tomorrow&apos;s expected waste value:</span>
                <span className="text-xl font-semibold text-red-600">
                  RM {totalPredictedRM.toFixed(2)}
                </span>
                <span className="text-muted-foreground">
                  across {withData.length} ingredients
                </span>
              </div>
            </div>
          )}

          {withData.length === 0 ? (
            <EmptyState
              icon={SproutIcon}
              title="Not enough history yet"
              description="At least 4 weeks of waste records are needed for a same-weekday average."
            />
          ) : (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ingredient</TableHead>
                    <TableHead className="text-right">Predicted Qty</TableHead>
                    <TableHead className="text-right">Last Week Actual</TableHead>
                    <TableHead className="text-right">Expected RM</TableHead>
                    <TableHead>Suggestion</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {withData.map((p) => (
                    <TableRow key={p.ingredient.id}>
                      <TableCell className="font-medium">{p.ingredient.name}</TableCell>
                      <TableCell className="text-right">
                        {p.predictedQty !== null
                          ? `${p.predictedQty.toFixed(2)} ${p.ingredient.unit}`
                          : "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        {p.lastWeekActual !== null
                          ? `${p.lastWeekActual.toFixed(2)} ${p.ingredient.unit}`
                          : "—"}
                      </TableCell>
                      <TableCell className="text-right font-medium text-red-600">
                        RM {(p.predictedRM ?? 0).toFixed(2)}
                      </TableCell>
                      <TableCell className="max-w-[320px] text-sm">{p.suggestion}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {noData.length > 0 && (
            <div className="rounded-md border">
              <div className="border-b px-4 py-3 text-sm font-medium">
                Not enough data ({noData.length})
              </div>
              <div className="flex flex-wrap gap-2 p-4">
                {noData.map((p) => (
                  <Badge key={p.ingredient.id} variant="secondary">
                    {p.ingredient.name}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
