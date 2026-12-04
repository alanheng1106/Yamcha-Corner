"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BoxesIcon } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Ingredient } from "@/types/inventory";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { TableSkeleton } from "@/components/table-skeleton";
import { SortableTableHead, sortRows } from "@/components/sortable-table-head";
import { DataTablePagination } from "@/components/data-table-pagination";
import { RowActions } from "@/components/row-actions";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

type Product = {
  id: string;
  name: string;
  unit_cost: number;
};

type InventoryRow = {
  id: string;
  ingredient_id: string;
  quantity: number;
  reorder_level: number;
  updated_at: string;
  ingredient: Ingredient | null;
};

type MovementRow = {
  id: string;
  movement_type: string;
  quantity: number;
  balance_after: number;
  reference_note: string | null;
  created_at: string;
  ingredient: { name: string } | null;
};

type StockAction = "stock_in" | "stock_out" | "adjustment";

const MOVEMENT_LABELS: Record<string, { label: string; className: string }> = {
  stock_in: { label: "Stock In", className: "bg-emerald-100 text-emerald-800" },
  stock_out: { label: "Stock Out", className: "bg-amber-100 text-amber-800" },
  adjustment: { label: "Adjustment", className: "bg-blue-100 text-blue-800" },
  waste: { label: "Waste", className: "bg-red-100 text-red-800" },
  sale: { label: "Sale", className: "bg-purple-100 text-purple-800" },
};

export default function InventoryPage() {
  const [rows, setRows] = useState<InventoryRow[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  const [action, setAction] = useState<StockAction | null>(null);
  const [selected, setSelected] = useState<InventoryRow | null>(null);
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const [historyOpen, setHistoryOpen] = useState(false);

  const [saleOpen, setSaleOpen] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [saleProduct, setSaleProduct] = useState<string>("");
  const [saleQty, setSaleQty] = useState("1");
  const [saleSaving, setSaleSaving] = useState(false);

  const fetchData = useCallback(async () => {
    setError(null);
    const client = createClient();
    const [{ data: invData, error: invError }, { data: movData, error: movError }] =
      await Promise.all([
        client
          .from("inventory")
          .select(
            "id, ingredient_id, quantity, reorder_level, updated_at, ingredient:ingredients(*)"
          )
          .order("updated_at", { ascending: false }),
        client
          .from("stock_movements")
          .select(
            "id, movement_type, quantity, balance_after, reference_note, created_at, ingredient:ingredients(name)"
          )
          .order("created_at", { ascending: false })
          .limit(100),
      ]);

    if (invError) setError(invError.message);
    else setRows(invData ?? []);
    if (movError) toast.error("Could not load movements", { description: movError.message });
    else setMovements(movData ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const sortedRows = useMemo(() => {
    const withName = rows.map((r) => ({
      ...r,
      ingredient_name: r.ingredient?.name ?? "Unknown ingredient",
      unit: r.ingredient?.unit ?? "—",
    }));
    if (!sortColumn) return withName;
    return sortRows(withName, sortColumn, sortDirection);
  }, [rows, sortColumn, sortDirection]);

  function handleSort(column: string) {
    if (sortColumn === column) {
      setSortDirection((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortColumn(column);
      setSortDirection("asc");
    }
  }

  const ROWS_PER_PAGE = 10;
  const pageCount = Math.ceil(sortedRows.length / ROWS_PER_PAGE);
  const safePage = Math.min(page, Math.max(pageCount, 1));
  const pagedRows = sortedRows.slice(
    (safePage - 1) * ROWS_PER_PAGE,
    safePage * ROWS_PER_PAGE
  );

  function openAction(act: StockAction, row: InventoryRow) {
    setAction(act);
    setSelected(row);
    setQty("");
    setNote("");
  }

  function validateQty(): string | null {
    const value = Number(qty);
    if (!qty || Number.isNaN(value) || value < 0) return "Quantity must be a number of 0 or more.";
    if (action !== "adjustment" && value <= 0) return "Quantity must be greater than 0.";
    if (!Number.isInteger(value)) return "Quantity must be a whole number.";
    return null;
  }

  async function handleSave() {
    if (!action || !selected) return;
    const validationError = validateQty();
    if (validationError) {
      toast.error(validationError);
      return;
    }

    setSaving(true);
    try {
      const client = createClient();
      const branchId = await getBranchId(client);
      const noteValue = note.trim() || undefined;
      const { error: rpcError } =
        action === "stock_in"
          ? await client.rpc("add_stock", {
              p_ingredient_id: selected.ingredient_id,
              p_branch_id: branchId,
              p_quantity: Number(qty),
              p_note: noteValue,
            })
          : action === "stock_out"
            ? await client.rpc("remove_stock", {
                p_ingredient_id: selected.ingredient_id,
                p_branch_id: branchId,
                p_quantity: Number(qty),
                p_note: noteValue,
              })
            : await client.rpc("adjust_stock", {
                p_ingredient_id: selected.ingredient_id,
                p_branch_id: branchId,
                p_new_quantity: Number(qty),
                p_note: noteValue,
              });

      if (rpcError) {
        toast.error("Could not save stock change", { description: rpcError.message });
        return;
      }

      toast.success(
        action === "stock_in"
          ? "Stock added"
          : action === "stock_out"
            ? "Stock removed"
            : "Stock adjusted"
      );
      setAction(null);
      setSelected(null);
      fetchData();
    } finally {
      setSaving(false);
    }
  }

  async function getBranchId(client: ReturnType<typeof createClient>): Promise<string> {
    const { data } = await client.from("branches").select("id").limit(1).maybeSingle();
    if (!data) throw new Error("No branch found. Run the seed script first.");
    return data.id;
  }

  async function openSale() {
    setSaleProduct("");
    setSaleQty("1");
    setSaleOpen(true);
    const { data, error } = await createClient()
      .from("products")
      .select("id, name, unit_cost")
      .eq("is_active", true)
      .order("name");
    if (error) toast.error("Could not load products", { description: error.message });
    else setProducts(data ?? []);
  }

  async function handleSale() {
    const qty = Number(saleQty);
    if (!saleProduct) {
      toast.error("Please choose a product.");
      return;
    }
    if (!saleQty || Number.isNaN(qty) || qty <= 0 || !Number.isInteger(qty)) {
      toast.error("Sale quantity must be a whole number greater than 0.");
      return;
    }

    setSaleSaving(true);
    try {
      const client = createClient();
      const branchId = await getBranchId(client);
      // TEMPORARY demo-only form. After merging, Person 4's sales_items should
      // trigger the same record_sale logic (via POST /api/bi/sales or a trigger)
      // instead of this manual form.
      const { data, error: rpcError } = await client.rpc("record_sale", {
        p_product_id: saleProduct,
        p_branch_id: branchId,
        p_quantity: qty,
      });
      if (rpcError) {
        toast.error("Could not record sale", { description: rpcError.message });
        return;
      }
      toast.success(`Sale recorded${data?.total_cost ? ` (ingredient cost: RM ${Number(data.total_cost).toFixed(2)})` : ""}`);
      setSaleOpen(false);
      fetchData();
    } finally {
      setSaleSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description="Current stock levels, stock in / out / adjustments, and movement history."
      >
        <Button onClick={openSale}>Record Sale</Button>
        <Button variant="outline" onClick={() => setHistoryOpen(true)}>
          Movement History
        </Button>
      </PageHeader>

      {error && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
          Could not load inventory: {error}
        </div>
      )}

      {loading ? (
        <TableSkeleton columns={6} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={BoxesIcon}
          title="No inventory yet"
          description="Add ingredients first, then receive stock to see them here."
        />
      ) : (
        <div className="space-y-2">
          <div className="overflow-hidden rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <SortableTableHead column="ingredient_name" label="Ingredient" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTableHead column="unit" label="Unit" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTableHead column="quantity" label="Quantity" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} align="right" />
                  <SortableTableHead column="reorder_level" label="Reorder Level" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} align="right" />
                  <TableHead>Status</TableHead>
                  <SortableTableHead column="updated_at" label="Updated" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagedRows.map((row) => {
                  const lowStock =
                    Number(row.reorder_level) > 0 &&
                    Number(row.quantity) <= Number(row.reorder_level);
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="font-medium">
                        {row.ingredient?.name ?? "Unknown ingredient"}
                      </TableCell>
                      <TableCell>{row.ingredient?.unit ?? "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {Math.round(Number(row.quantity))}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {Math.round(Number(row.reorder_level))}
                      </TableCell>
                      <TableCell>
                        <Badge variant={lowStock ? "destructive" : "secondary"}>
                          {lowStock ? "Low Stock" : "OK"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {new Date(row.updated_at).toLocaleString("en-MY", {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </TableCell>
                      <TableCell>
                        <RowActions
                          label={row.ingredient?.name ?? "Ingredient"}
                          actions={[
                            { label: "Stock In", onSelect: () => openAction("stock_in", row) },
                            { label: "Stock Out", onSelect: () => openAction("stock_out", row) },
                            { label: "Adjust", onSelect: () => openAction("adjustment", row) },
                          ]}
                        />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <DataTablePagination
            page={safePage}
            pageCount={pageCount}
            rowsPerPage={ROWS_PER_PAGE}
            totalRows={sortedRows.length}
            rowsLabel="ingredients"
            onPageChange={setPage}
          />
        </div>
      )}

      <Dialog open={action !== null} onOpenChange={(open) => !open && setAction(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {action === "stock_in" && "Stock In"}
              {action === "stock_out" && "Stock Out"}
              {action === "adjustment" && "Adjust Stock"}
            </DialogTitle>
            <DialogDescription>
              {selected?.ingredient?.name}
              {action === "adjustment"
                ? " — set the counted quantity; the difference is recorded as a movement."
                : ` — current quantity: ${Math.round(Number(selected?.quantity ?? 0))} ${selected?.ingredient?.unit ?? ""}`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="qty">
                {action === "adjustment"
                  ? "New counted quantity"
                  : `Quantity (${selected?.ingredient?.unit ?? ""})`}
              </Label>
              <Input
                id="qty"
                type="number"
                min="0"
                step="1"
                placeholder={action === "adjustment" ? "e.g. 12" : "e.g. 5"}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="note">Note (optional)</Label>
              <Input
                id="note"
                placeholder={
                  action === "stock_in"
                    ? "e.g. Delivery from supplier"
                    : action === "stock_out"
                      ? "e.g. Transferred to another outlet"
                      : "e.g. Physical stock count"
                }
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAction(null)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? "Saving..." : "Confirm"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={saleOpen} onOpenChange={setSaleOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Record Sale (Demo)</DialogTitle>
            <DialogDescription>
              Stock is deducted automatically from each recipe ingredient. This is a
              temporary demo form; the real sales flow comes from Person 4&apos;s module
              after merging.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Product</Label>
              <Select
                value={saleProduct}
                onValueChange={(v) => setSaleProduct(v ?? "")}
                items={products.map((p) => ({
                  value: p.id,
                  label: `${p.name} (cost RM ${Number(p.unit_cost).toFixed(2)})`,
                }))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={products.length === 0 ? "Loading products..." : "Select product"} />
                </SelectTrigger>
                <SelectContent>
                  {products.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name} (cost RM {Number(p.unit_cost).toFixed(2)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="saleQty">Quantity sold</Label>
              <Input
                id="saleQty"
                type="number"
                min="1"
                step="1"
                placeholder="e.g. 1"
                value={saleQty}
                onChange={(e) => setSaleQty(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSaleOpen(false)} disabled={saleSaving}>
              Cancel
            </Button>
            <Button onClick={handleSale} disabled={saleSaving}>
              {saleSaving ? "Recording..." : "Record Sale"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Movement History</DialogTitle>
            <DialogDescription>
              Last 100 stock movements. Every stock change is written here automatically and
              can never make stock go below 0.
            </DialogDescription>
          </DialogHeader>
          {movements.length === 0 ? (
            <p className="py-8 text-center text-zinc-500">No movements yet.</p>
          ) : (
            <div className="max-h-[60vh] overflow-y-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Ingredient</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Balance After</TableHead>
                    <TableHead>Note</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {movements.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell className="whitespace-nowrap">
                        {new Date(m.created_at).toLocaleString("en-MY", {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </TableCell>
                      <TableCell>{m.ingredient?.name ?? "Unknown"}</TableCell>
                      <TableCell>
                        <Badge className={MOVEMENT_LABELS[m.movement_type]?.className}>
                          {MOVEMENT_LABELS[m.movement_type]?.label ?? m.movement_type}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {Math.round(Number(m.quantity))}
                      </TableCell>
                      <TableCell className="text-right">
                        {Math.round(Number(m.balance_after))}
                      </TableCell>
                      <TableCell className="max-w-[180px] truncate">
                        {m.reference_note ?? "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
