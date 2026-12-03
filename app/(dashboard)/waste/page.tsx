"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Trash2Icon } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Ingredient, WasteReason } from "@/types/inventory";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { TableSkeleton } from "@/components/table-skeleton";
import { SortableTableHead, sortRows } from "@/components/sortable-table-head";
import { DatePicker } from "@/components/date-picker";
import { DataTablePagination } from "@/components/data-table-pagination";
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
  waste_date: string;
  quantity: number;
  unit: string;
  estimated_cost: number;
  reason: WasteReason;
  data_source: string;
  created_at: string;
  ingredient: { name: string; unit: string } | null;
};

type ReasonOption = { value: WasteReason; label: string };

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

function todayISO(): string {
  const now = new Date();
  const tz = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - tz).toISOString().slice(0, 10);
}

export default function WastePage() {
  const [records, setRecords] = useState<WasteRecord[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // quick-log form state
  const [ingredientId, setIngredientId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState<WasteReason>("overproduction");
  const [wasteDate, setWasteDate] = useState(todayISO());
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState("");
  const [reasonFilter, setReasonFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  const fetchData = useCallback(async () => {
    setError(null);
    const client = createClient();
    const [{ data: recData, error: recError }, { data: ingData, error: ingError }] =
      await Promise.all([
        client
          .from("food_waste_records")
          .select(
            "id, ingredient_id, waste_date, quantity, unit, estimated_cost, reason, data_source, created_at, ingredient:ingredients(name, unit)"
          )
          .order("waste_date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(200),
        client.from("ingredients").select("*").order("name"),
      ]);

    if (recError) setError(recError.message);
    else setRecords(recData ?? []);
    if (ingError) toast.error("Could not load ingredients", { description: ingError.message });
    else setIngredients(ingData ?? []);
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (reasonFilter !== "all" && r.reason !== reasonFilter) return false;
      if (!q) return true;
      const name = r.ingredient?.name ?? "";
      return name.toLowerCase().includes(q);
    });
  }, [records, search, reasonFilter]);

  const sorted = useMemo(() => {
    const withName = filtered.map((r) => ({
      ...r,
      ingredient_name: r.ingredient?.name ?? "Unknown",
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

  async function handleLog() {
    const qty = Number(quantity);
    if (!ingredientId) {
      toast.error("Please choose an ingredient.");
      return;
    }
    if (!quantity || Number.isNaN(qty) || qty <= 0) {
      toast.error("Quantity must be a number greater than 0.");
      return;
    }
    if (!wasteDate) {
      toast.error("Please pick a date.");
      return;
    }

    setSaving(true);
    try {
      const client = createClient();
      const { data: branch } = await client.from("branches").select("id").limit(1).maybeSingle();
      if (!branch) {
        toast.error("No branch found. Run the seed script first.");
        return;
      }
      const { error: rpcError } = await client.rpc("record_waste", {
        p_ingredient_id: ingredientId,
        p_branch_id: branch.id,
        p_quantity: qty,
        p_reason: reason,
        p_waste_date: wasteDate,
      });
      if (rpcError) {
        toast.error("Could not log waste", { description: rpcError.message });
        return;
      }
      toast.success(
        `Waste logged: ${selectedIngredient?.name} ${qty} ${selectedIngredient?.unit ?? ""}${liveCost ? ` (RM ${liveCost.toFixed(2)})` : ""}`
      );
      setIngredientId("");
      setQuantity("");
      setReason("overproduction");
      setWasteDate(todayISO());
      fetchData();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Food Waste"
        description="Log waste in seconds and track how much money is thrown away."
      />

      {/* Quick log card: one row, defaults filled, RM value live */}
      <div className="rounded-lg border bg-card p-4 shadow-sm">
        <div className="mb-3 text-sm font-medium">Quick Log</div>
        <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-5">
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="waste-ingredient">Ingredient</Label>
            <Select value={ingredientId || undefined} onValueChange={(v) => setIngredientId(v ?? "")}>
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
            <Label htmlFor="waste-qty">Quantity ({selectedIngredient?.unit ?? "unit"})</Label>
            <Input
              id="waste-qty"
              type="number"
              min="0"
              step="0.01"
              placeholder="e.g. 0.5"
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
              Waste value: RM {liveCost.toFixed(2)}
            </span>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Could not load waste records: {error}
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
            {filtered.length} records · Total <span className="font-medium text-red-600">RM {totalRM.toFixed(2)}</span>
          </span>
        )}
      </div>

      {loading ? (
        <TableSkeleton columns={6} />
      ) : records.length === 0 ? (
        <EmptyState
          icon={Trash2Icon}
          title="No waste recorded yet"
          description="Use the quick log form above to record your first waste entry."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Trash2Icon}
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
                  <SortableTableHead column="ingredient_name" label="Ingredient" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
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
                    <TableCell className="font-medium">{r.ingredient?.name ?? "Unknown"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {Number(r.quantity).toFixed(2)} {r.unit}
                    </TableCell>
                    <TableCell>
                      <Badge className={REASON_BADGE[r.reason] ?? "bg-zinc-100 text-zinc-800"}>
                        {REASON_LABEL[r.reason] ?? r.reason}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-destructive">
                      RM {Number(r.estimated_cost).toFixed(2)}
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
