"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Trash2Icon, TrendingDownIcon } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Ingredient, WasteReason } from "@/types/inventory";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { TableSkeleton } from "@/components/table-skeleton";
import { SortableTableHead, sortRows } from "@/components/sortable-table-head";
import { DatePicker } from "@/components/date-picker";
import { DataTablePagination } from "@/components/data-table-pagination";
import { WasteBarChart } from "@/components/bi/waste-bar-chart";
import { WasteTrendChart } from "@/components/bi/waste-daily-chart";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";

type WasteRecord = {
  id: string;
  ingredient_id: string | null;
  product_id: string | null;
  waste_date: string;
  quantity: number;
  unit: string;
  estimated_cost: number;
  reason: WasteReason;
  data_source: string;
  created_at: string;
  ingredient: { name: string; unit: string } | null;
  product: { name: string } | null;
};

type Product = {
  id: string;
  name: string;
};

type ReasonOption = { value: WasteReason; label: string };

// Units that count whole items (pc/pack/tin/tray/...): quantities are
// integers. Divisible units (kg/g/L/ml) may carry decimals.
const PIECE_UNITS = new Set(["pc", "pack", "can", "tin", "box", "bottle", "sack", "tray", "bag"]);

function isPieceUnit(unit: string | null | undefined): boolean {
  return !!unit && PIECE_UNITS.has(unit.trim().toLowerCase());
}

// Format a quantity for display: whole number for piece units, 2dp for
// weight/volume units, trimming trailing zeros.
function formatQty(qty: number, unit: string | null | undefined): string {
  if (isPieceUnit(unit)) return String(Math.round(qty));
  const rounded = Math.round(qty * 100) / 100;
  return rounded.toFixed(2).replace(/\.?0+$/, "");
}

const REASONS: ReasonOption[] = [
  { value: "overproduction", label: "Overproduction" },
  { value: "expired", label: "Expired" },
  { value: "spoiled", label: "Spoiled" },
  { value: "preparation", label: "Preparation error" },
  { value: "other", label: "Other" },
];

const REASON_LABEL: Record<string, string> = {
  overproduction: "Overproduction",
  expired: "Expired",
  spoiled: "Spoiled",
  preparation: "Preparation",
  other: "Other",
};

const REASON_BADGE: Record<string, string> = {
  overproduction: "bg-amber-100 text-amber-800",
  expired: "bg-red-100 text-red-800",
  spoiled: "bg-orange-100 text-orange-800",
  preparation: "bg-blue-100 text-blue-800",
  other: "bg-zinc-100 text-zinc-800",
};

// Debounce for the auto-log: typing pauses shorter than this don't submit.
const AUTO_LOG_DELAY_MS = 800;

function todayISO(): string {
  const now = new Date();
  const tz = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - tz).toISOString().slice(0, 10);
}

const rm = (v: number) =>
  `RM ${v.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function WastePage() {
  const [records, setRecords] = useState<WasteRecord[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // quick-log form state
  const [ingredientId, setIngredientId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState<WasteReason>("overproduction");
  const [wasteDate, setWasteDate] = useState(todayISO());
  const [saving, setSaving] = useState(false);
  const [loggedAt, setLoggedAt] = useState<string | null>(null);
  const branchIdRef = useRef<string | null>(null);

  const [search, setSearch] = useState("");
  const [reasonFilter, setReasonFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  const fetchData = useCallback(async () => {
    setError(null);
    const client = createClient();
    const [
      { data: recData, error: recError },
      { data: ingData, error: ingError },
      { data: prodData, error: prodError },
    ] = await Promise.all([
      client
        .from("food_waste_records")
        .select(
          "id, ingredient_id, product_id, waste_date, quantity, unit, estimated_cost, reason, data_source, created_at, ingredient:ingredients(name, unit), product:products(name)"
        )
        .order("waste_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(200),
      client.from("ingredients").select("*").order("name"),
      client.from("products").select("id, name").order("name"),
    ]);

    if (recError) setError(recError.message);
    else setRecords(recData ?? []);
    if (ingError) toast.error("Could not load ingredients", { description: ingError.message });
    else setIngredients(ingData ?? []);
    if (prodError) toast.error("Could not load products", { description: prodError.message });
    else setProducts(prodData ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const selectedIngredient = useMemo(
    () => ingredients.find((i) => i.id === ingredientId) ?? null,
    [ingredients, ingredientId]
  );

  // live RM value preview: quantity x current ingredient cost
  const liveCost = useMemo(() => {
    const qty = Number(quantity);
    if (!selectedIngredient || !quantity || Number.isNaN(qty) || qty <= 0) return null;
    return qty * Number(selectedIngredient.cost_per_unit);
  }, [quantity, selectedIngredient]);

  async function submitWaste(qty: number): Promise<boolean> {
    const client = createClient();
    // branch is fixed per install; cache it so auto-log doesn't re-query
    if (!branchIdRef.current) {
      const { data: branch } = await client
        .from("branches")
        .select("id")
        .limit(1)
        .maybeSingle();
      if (!branch) {
        toast.error("No branch found. Run the seed script first.");
        return false;
      }
      branchIdRef.current = branch.id;
    }
    const { error: rpcError } = await client.rpc("record_waste", {
      p_ingredient_id: ingredientId,
      p_branch_id: branchIdRef.current,
      p_quantity: qty,
      p_reason: reason,
      p_waste_date: wasteDate,
    });
    if (rpcError) {
      toast.error("Could not log waste", { description: rpcError.message });
      return false;
    }
    return true;
  }

  // Auto-log: once the form is fully filled it submits itself in the
  // background (AJAX via Supabase RPC) after a short debounce, so records
  // appear in the table and charts without pressing "Log Waste".
  const autoLogTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoLogSeq = useRef(0);

  useEffect(() => {
    if (autoLogTimer.current) clearTimeout(autoLogTimer.current);

    const qty = Number(quantity);
    const pieceInvalid =
      isPieceUnit(selectedIngredient?.unit) && !Number.isInteger(qty);
    const ready =
      ingredientId &&
      quantity &&
      !Number.isNaN(qty) &&
      qty > 0 &&
      !pieceInvalid &&
      wasteDate &&
      !saving;
    if (!ready) return;

    autoLogTimer.current = setTimeout(async () => {
      const mySeq = ++autoLogSeq.current;
      setSaving(true);
      try {
        const ok = await submitWaste(qty);
        if (ok && mySeq === autoLogSeq.current) {
          toast.success(
            `Waste logged: ${selectedIngredient?.name} ${qty} ${selectedIngredient?.unit ?? ""}${liveCost ? ` (${rm(liveCost)})` : ""}`
          );
          setLoggedAt(new Date().toLocaleTimeString());
          setQuantity("");
          setReason("overproduction");
          setWasteDate(todayISO());
          fetchData();
        }
      } finally {
        if (mySeq === autoLogSeq.current) setSaving(false);
      }
    }, AUTO_LOG_DELAY_MS);

    return () => {
      if (autoLogTimer.current) clearTimeout(autoLogTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ingredientId, quantity, reason, wasteDate, selectedIngredient]);

  // Multi-tab / other-device live sync: Supabase Postgres Changes over
  // websockets refreshes the table and charts the moment any waste row is
  // written, no refresh needed.
  useEffect(() => {
    const client = createClient();
    const channel = client
      .channel("waste-records-live")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "food_waste_records" },
        (payload) => {
          const row = payload.new as {
            id: string;
            branch_id: string;
            ingredient_id: string | null;
            product_id: string | null;
            waste_date: string;
            quantity: number;
            unit: string;
            estimated_cost: number;
            reason: WasteReason;
            data_source: string;
            created_at: string;
          };
          const ingredient = ingredients.find((i) => i.id === row.ingredient_id) ?? null;
          const product = products.find((p) => p.id === row.product_id) ?? null;
          setRecords((prev) =>
            prev.some((r) => r.id === row.id)
              ? prev
              : [
                  {
                    ...row,
                    ingredient: ingredient ? { name: ingredient.name, unit: ingredient.unit } : null,
                    product: product ? { name: product.name } : null,
                  },
                  ...prev,
                ]
          );
        }
      )
      .subscribe();
    return () => {
      client.removeChannel(channel);
    };
  }, [ingredients, products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (reasonFilter !== "all" && r.reason !== reasonFilter) return false;
      if (!q) return true;
      const name = r.ingredient?.name ?? r.product?.name ?? "";
      return name.toLowerCase().includes(q);
    });
  }, [records, search, reasonFilter]);

  const sorted = useMemo(() => {
    const withName = filtered.map((r) => ({
      ...r,
      ingredient_name: r.ingredient?.name ?? r.product?.name ?? "Unknown",
    }));
    if (!sortColumn) return withName;
    return sortRows(withName, sortColumn, sortDirection);
  }, [filtered, sortColumn, sortDirection]);

  function handleSort(column: string) {
    if (sortColumn === column) {
      setSortDirection((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortColumn(column);
      setSortDirection("asc");
    }
  }

  const ROWS_PER_PAGE = 10;
  const pageCount = Math.ceil(sorted.length / ROWS_PER_PAGE);
  const safePage = Math.min(page, Math.max(pageCount, 1));
  const paged = sorted.slice(
    (safePage - 1) * ROWS_PER_PAGE,
    safePage * ROWS_PER_PAGE
  );

  const totalRM = useMemo(
    () => filtered.reduce((sum, r) => sum + Number(r.estimated_cost), 0),
    [filtered]
  );

  // ---- chart data (last 14 days, follows the reason filter) ----

  const trendPoints = useMemo(() => {
    const days: { label: string; value: number; cost: number }[] = [];
    const byDate = new Map<string, { qty: number; cost: number }>();
    for (const r of filtered) {
      const cur = byDate.get(r.waste_date) ?? { qty: 0, cost: 0 };
      cur.qty += Number(r.quantity);
      cur.cost += Number(r.estimated_cost);
      byDate.set(r.waste_date, cur);
    }
    const today = new Date();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(today.getTime() - i * 86400_000);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const day = byDate.get(iso) ?? { qty: 0, cost: 0 };
      days.push({ label: iso.slice(5), value: day.cost, cost: day.cost });
    }
    return days;
  }, [filtered]);

  const byIngredient = useMemo(() => {
    const map = new Map<string, { cost: number; qty: number; unit: string }>();
    for (const r of filtered) {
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
  }, [filtered]);

  const byReason = useMemo(() => {
    const map = new Map<string, { cost: number; count: number }>();
    for (const r of filtered) {
      const cur = map.get(r.reason) ?? { cost: 0, count: 0 };
      cur.cost += Number(r.estimated_cost);
      cur.count += 1;
      map.set(r.reason, cur);
    }
    return REASONS.map((r) => {
      const agg = map.get(r.value);
      return {
        label: r.label,
        value: agg?.cost ?? 0,
        sub: agg ? `${agg.count} record${agg.count === 1 ? "" : "s"}` : undefined,
      };
    })
      .filter((p) => p.value > 0)
      .sort((a, b) => b.value - a.value);
  }, [filtered]);

  // Shared validation: positive number, and whole items for piece units.
  function validateQty(qty: number): string | null {
    if (!quantity || Number.isNaN(qty) || qty <= 0)
      return "Quantity must be a number greater than 0.";
    if (isPieceUnit(selectedIngredient?.unit) && !Number.isInteger(qty))
      return `${selectedIngredient?.name} is counted per piece (${selectedIngredient?.unit}) — enter a whole number.`;
    return null;
  }

  async function handleLog() {
    const qty = Number(quantity);
    if (!ingredientId) {
      toast.error("Please choose an ingredient.");
      return;
    }
    const validationError = validateQty(qty);
    if (validationError) {
      toast.error(validationError);
      return;
    }
    if (!wasteDate) {
      toast.error("Please pick a date.");
      return;
    }

    // the debounced auto-log may already be mid-flight for the same values
    if (autoLogTimer.current) clearTimeout(autoLogTimer.current);
    autoLogSeq.current++;

    setSaving(true);
    try {
      const ok = await submitWaste(qty);
      if (ok) {
        toast.success(
          `Waste logged: ${selectedIngredient?.name} ${qty} ${selectedIngredient?.unit ?? ""}${liveCost ? ` (${rm(liveCost)})` : ""}`
        );
        setLoggedAt(new Date().toLocaleTimeString());
        setIngredientId("");
        setQuantity("");
        setReason("overproduction");
        setWasteDate(todayISO());
        fetchData();
      }
    } finally {
      setSaving(false);
    }
  }

  const trendTotal = trendPoints.reduce((s, p) => s + p.value, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Food Waste"
        description="Log waste in seconds and track how much money is thrown away."
      />

      {/* Quick log card: auto-logs in the background once filled; the button
          stays as an explicit, immediately-submitting alternative. */}
      <div className="rounded-lg border bg-card p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-medium">Quick Log</div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {loggedAt && <span>last logged {loggedAt}</span>}
            {saving && <span className="animate-pulse">logging…</span>}
          </div>
        </div>
        <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-5">
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="waste-ingredient">Ingredient</Label>
            <Select
              value={ingredientId}
              onValueChange={(v) => setIngredientId(v ?? "")}
              items={ingredients.map((i) => ({
                value: i.id,
                label: `${i.name} (${i.unit})`,
              }))}
            >
              <SelectTrigger className="w-full" id="waste-ingredient">
                <SelectValue placeholder="Search / select ingredient" />
              </SelectTrigger>
              <SelectContent>
                {ingredients.map((i) => (
                  <SelectItem key={i.id} value={i.id}>
                    {i.name} ({i.unit})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="waste-qty">
              Quantity ({selectedIngredient?.unit ?? "unit"})
              {isPieceUnit(selectedIngredient?.unit) ? " — whole number" : ""}
            </Label>
            <Input
              id="waste-qty"
              type="number"
              min="0"
              step={isPieceUnit(selectedIngredient?.unit) ? "1" : "0.01"}
              placeholder={isPieceUnit(selectedIngredient?.unit) ? "e.g. 2" : "e.g. 0.5"}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Date</Label>
            <DatePicker
              value={wasteDate}
              onChange={(v) => setWasteDate(v ?? todayISO())}
              aria-label="Waste date"
            />
          </div>
          <div className="flex items-end gap-2">
            <Button onClick={handleLog} disabled={saving} className="flex-1">
              {saving ? "Saving..." : "Log Waste"}
            </Button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">Reason:</span>
          {REASONS.map((r) => (
            <Button
              key={r.value}
              type="button"
              variant={reason === r.value ? "default" : "outline"}
              size="sm"
              onClick={() => setReason(r.value)}
            >
              {r.label}
            </Button>
          ))}
          {liveCost !== null && (
            <span className="ml-auto text-sm font-medium text-red-600">
              Waste value: {rm(liveCost)}
            </span>
          )}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Auto-log is on — records are saved in the background about a second after
          the form is filled, no button needed. Everything below updates instantly.
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Could not load waste records: {error}
        </div>
      )}

      {/* Charts, styled like the Analytics page */}
      {!loading && records.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Daily waste cost</CardTitle>
              <CardDescription>
                Last 14 days · {rm(trendTotal)} total
                {reasonFilter !== "all"
                  ? ` · ${REASON_LABEL[reasonFilter] ?? reasonFilter} only`
                  : ""}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {trendTotal > 0 ? (
                <WasteTrendChart points={trendPoints} height={220} />
              ) : (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No waste in the last 14 days.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Waste by reason</CardTitle>
              <CardDescription>Estimated cost, all history in filter</CardDescription>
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

          <Card className="lg:col-span-3">
            <CardHeader>
              <CardTitle>Top wasted ingredients</CardTitle>
              <CardDescription>
                By estimated cost · top 10
                {reasonFilter !== "all"
                  ? ` · ${REASON_LABEL[reasonFilter] ?? reasonFilter} only`
                  : ""}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <WasteBarChart
                points={byIngredient}
                valueLabel=""
                formatValue={(v) => rm(v)}
                height={byIngredient.length * 32 + 40}
              />
              {byIngredient.length === 0 && (
                <p className="py-8 text-center text-sm text-muted-foreground">No data.</p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Filters + total */}
      <div className="flex flex-wrap items-center gap-3">
        <Input
          placeholder="Search waste history..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />
        <Select value={reasonFilter} onValueChange={(v) => setReasonFilter(v ?? "all")}>
          <SelectTrigger className="w-[180px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All reasons</SelectItem>
            {REASONS.map((r) => (
              <SelectItem key={r.value} value={r.value}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {filtered.length > 0 && (
          <span className="ml-auto text-sm text-muted-foreground">
            {filtered.length} records · Total <span className="font-medium text-red-600">{rm(totalRM)}</span>
          </span>
        )}
      </div>

      {loading ? (
        <TableSkeleton columns={6} />
      ) : records.length === 0 ? (
        <EmptyState
          icon={Trash2Icon}
          title="No waste recorded yet"
          description="Fill the quick log form above — it saves itself, no button needed."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={TrendingDownIcon}
          title="No matching records"
          description="Try a different search term or reason filter."
        />
      ) : (
        <div className="space-y-2">
          <div className="overflow-hidden rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <SortableTableHead column="waste_date" label="Date" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTableHead column="ingredient_name" label="Item" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTableHead column="quantity" label="Quantity" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} align="right" />
                  <SortableTableHead column="reason" label="Reason" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTableHead column="estimated_cost" label="RM Value" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} align="right" />
                  <TableHead>Source</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paged.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap">{r.waste_date}</TableCell>
                    <TableCell className="font-medium">
                      <span className="inline-flex items-center gap-1.5">
                        {r.ingredient?.name ?? r.product?.name ?? "Unknown"}
                        {r.product && (
                          <Badge variant="outline" className="text-xs font-normal">dish</Badge>
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatQty(Number(r.quantity), r.unit)} {r.unit}
                    </TableCell>
                    <TableCell>
                      <Badge className={REASON_BADGE[r.reason] ?? "bg-zinc-100 text-zinc-800"}>
                        {REASON_LABEL[r.reason] ?? r.reason}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-destructive">
                      {rm(Number(r.estimated_cost))}
                    </TableCell>
                    <TableCell>
                      <Badge variant={r.data_source === "real" ? "outline" : "secondary"}>
                        {r.data_source}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <DataTablePagination
            page={safePage}
            pageCount={pageCount}
            rowsPerPage={ROWS_PER_PAGE}
            totalRows={sorted.length}
            rowsLabel="records"
            onPageChange={setPage}
          />
        </div>
      )}
    </div>
  );
}
