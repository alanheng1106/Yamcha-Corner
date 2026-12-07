"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangleIcon, BoxesIcon } from 'lucide-react'
import { createClient } from "@/lib/supabase/client";
import type { Supplier } from "@/types/inventory";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { TableSkeleton } from "@/components/table-skeleton";
import { SortableTableHead, sortRows } from "@/components/sortable-table-head";
import { DataTableToolbar } from "@/components/data-table-toolbar";
import { DataTablePagination } from "@/components/data-table-pagination";
import { DatePicker } from "@/components/date-picker";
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
import { friendlyDbError } from "@/lib/friendly-errors";
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useLanguage } from '@/components/i18n/language-provider'

type Ingredient = {
  id: string;
  name: string;
  unit: string;
  supplier_id: string | null;
  cost_per_unit: number;
  expiry_date: string | null;
};

type InventoryRow = {
  id: string;
  ingredient_id: string;
  quantity: number;
  reorder_level: number;
  updated_at: string;
};

// One row per ingredient: master data joined with its inventory position.
type CombinedRow = Ingredient & {
  inventory_id: string | null;
  quantity: number;
  reorder_level: number;
  updated_at: string | null;
  supplier_name: string;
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

type FormState = {
  name: string;
  unit: string;
  supplier_id: string;
  cost_per_unit: string;
  expiry_date: string;
};

const EMPTY_FORM: FormState = {
  name: "",
  unit: "",
  supplier_id: "none",
  cost_per_unit: "",
  expiry_date: "",
};

// Common Malaysian kitchen stock units: kg/g for bulk dry goods, L/ml for
// liquids, and piece-based units (pc/box/pack/bottle/tin/sack) for the rest.
const COMMON_UNITS = ["kg", "g", "L", "ml", "pc", "box", "pack", "bottle", "tin", "sack", "tray"];

const MOVEMENT_LABELS: Record<string, { label: string; className: string }> = {
  stock_in: { label: "Stock In", className: "bg-emerald-100 text-emerald-800" },
  stock_out: { label: "Stock Out", className: "bg-amber-100 text-amber-800" },
  adjustment: { label: "Adjustment", className: "bg-blue-100 text-blue-800" },
  waste: { label: "Waste", className: "bg-red-100 text-red-800" },
  sale: { label: "Sale", className: "bg-purple-100 text-purple-800" },
};

function ExpiryCell({ date }: { date: string | null }) {
  if (!date) return <span className="text-zinc-400">—</span>;
  const expiry = new Date(date + "T00:00:00");
  const daysLeft = Math.ceil((expiry.getTime() - Date.now()) / 86400000);
  if (daysLeft < 0) return <Badge variant="destructive">Expired</Badge>;
  if (daysLeft <= 7) return <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">{daysLeft}d left</Badge>;
  return <span>{date}</span>;
}

export default function InventoryPage() {
  const { t } = useLanguage()
  const [rows, setRows] = useState<CombinedRow[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const q = new URLSearchParams(window.location.search).get("search");
      if (q) setSearch(q);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const [page, setPage] = useState(1);
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  // stock action dialog (stock in / out / adjust)
  const [action, setAction] = useState<StockAction | null>(null);
  const [selected, setSelected] = useState<CombinedRow | null>(null);
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  // ingredient add/edit dialog
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Ingredient | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [ingSaving, setIngSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Ingredient | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const [historyOpen, setHistoryOpen] = useState(false);

  const fetchData = useCallback(async () => {
    setError(null);
    const client = createClient();
    const [
      { data: invData, error: invError },
      { data: movData, error: movError },
      { data: supData, error: supError },
    ] = await Promise.all([
      client.from("ingredients").select("*").order("name"),
      client
        .from("stock_movements")
        .select(
          "id, movement_type, quantity, balance_after, reference_note, created_at, ingredient:ingredients(name)"
        )
        .order("created_at", { ascending: false })
        .limit(100),
      client.from("suppliers").select("id, name").order("name"),
    ]);

    if (invError) setError(invError.message);
    else {
      // join with inventory in one query: Supabase nested select keeps
      // the ingredient -> inventory relation without a second round trip
      const { data: invRows, error: invJoinError } = await client
        .from("ingredients")
        .select(
          "id, name, unit, supplier_id, cost_per_unit, expiry_date, inventory(id, ingredient_id, quantity, reorder_level, updated_at)"
        )
        .order("name");
      if (invJoinError) {
        setError(invJoinError.message);
      } else {
        const combined: CombinedRow[] = (invRows ?? []).map((r) => {
          const inv = (r.inventory ?? [])[0] as
            | { id: string; ingredient_id: string; quantity: number; reorder_level: number; updated_at: string }
            | undefined;
          return {
            id: r.id,
            name: r.name,
            unit: r.unit,
            supplier_id: r.supplier_id,
            cost_per_unit: Number(r.cost_per_unit),
            expiry_date: r.expiry_date,
            inventory_id: inv?.id ?? null,
            quantity: Number(inv?.quantity ?? 0),
            reorder_level: Number(inv?.reorder_level ?? 0),
            updated_at: inv?.updated_at ?? null,
            supplier_name: "—",
          };
        });
        // second pass for supplier names (suppliers fetched in parallel)
        const supMap = new Map((supData ?? []).map((s) => [s.id, s.name]));
        for (const row of combined) {
          row.supplier_name = row.supplier_id ? (supMap.get(row.supplier_id) ?? "—") : "—";
        }
        setRows(combined);
      }
    }
    if (movError) toast.error("Could not load movements", { description: friendlyDbError(movError, 'Something went wrong. Please try again.') });
    else setMovements(movData ?? []);
    if (supError) toast.error("Could not load suppliers", { description: friendlyDbError(supError, 'Something went wrong. Please try again.') });
    else setSuppliers(supData ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.name.toLowerCase().includes(q));
  }, [rows, search]);

  const sortedRows = useMemo(() => {
    if (!sortColumn) return filtered;
    return sortRows(filtered, sortColumn, sortDirection);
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
  const pageCount = Math.ceil(sortedRows.length / ROWS_PER_PAGE);
  const safePage = Math.min(page, Math.max(pageCount, 1));
  const pagedRows = sortedRows.slice(
    (safePage - 1) * ROWS_PER_PAGE,
    safePage * ROWS_PER_PAGE
  );

  function openAction(act: StockAction, row: CombinedRow) {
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

  async function getBranchId(client: ReturnType<typeof createClient>): Promise<string> {
    const { data } = await client.from("branches").select("id").limit(1).maybeSingle();
    if (!data) throw new Error("No branch found. Run the seed script first.");
    return data.id;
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
              p_ingredient_id: selected.id,
              p_branch_id: branchId,
              p_quantity: Number(qty),
              p_note: noteValue,
            })
          : action === "stock_out"
            ? await client.rpc("remove_stock", {
                p_ingredient_id: selected.id,
                p_branch_id: branchId,
                p_quantity: Number(qty),
                p_note: noteValue,
              })
            : await client.rpc("adjust_stock", {
                p_ingredient_id: selected.id,
                p_branch_id: branchId,
                p_new_quantity: Number(qty),
                p_note: noteValue,
              });

      if (rpcError) {
        toast.error("Could not save stock change", { description: friendlyDbError(rpcError, 'Something went wrong. Please try again.') });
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

  // ---- ingredient master data CRUD (merged from the old Ingredients page) ----

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setDialogOpen(true);
  }

  function openEdit(ingredient: Ingredient) {
    setEditing(ingredient);
    setForm({
      name: ingredient.name,
      unit: ingredient.unit,
      supplier_id: ingredient.supplier_id ?? "none",
      cost_per_unit: String(ingredient.cost_per_unit),
      expiry_date: ingredient.expiry_date ?? "",
    });
    setDialogOpen(true);
  }

  function validateForm(): string | null {
    if (!form.name.trim()) return "Name is required.";
    if (!form.unit.trim()) return "Unit is required (e.g. kg, pc).";
    const cost = Number(form.cost_per_unit);
    if (!form.cost_per_unit || Number.isNaN(cost) || cost < 0)
      return "Cost per unit must be a number of 0 or more.";
    return null;
  }

  async function handleSaveIngredient() {
    const validationError = validateForm();
    if (validationError) {
      toast.error(validationError);
      return;
    }

    setIngSaving(true);
    const payload = {
      name: form.name.trim(),
      unit: form.unit.trim(),
      supplier_id: form.supplier_id === "none" ? null : form.supplier_id,
      cost_per_unit: Number(form.cost_per_unit),
      expiry_date: form.expiry_date || null,
    };

    const { error: saveError } = editing
      ? await createClient().from("ingredients").update(payload).eq("id", editing.id)
      : await createClient().from("ingredients").insert(payload);

    if (saveError) {
      toast.error("Could not save ingredient", { description: friendlyDbError(saveError, "Check the values and try again.") });
      setIngSaving(false);
      return;
    }

    // New ingredients start with an inventory row (quantity 0) at the main
    // branch, so stock operations work right away.
    if (!editing) {
      const { data: branch } = await createClient()
        .from("branches")
        .select("id")
        .limit(1)
        .single();
      const { data: created } = await createClient()
        .from("ingredients")
        .select("id")
        .eq("name", payload.name)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (branch && created) {
        await createClient().rpc("create_inventory_row", {
          p_ingredient_id: created.id,
          p_branch_id: branch.id,
          p_quantity: 0,
          p_reorder_level: 0,
        });
      }
    }

    toast.success(editing ? "Ingredient updated" : "Ingredient added");
    setDialogOpen(false);
    setIngSaving(false);
    fetchData();
  }

  function handleDelete(ingredient: Ingredient) {
    setDeleteTarget(ingredient);
  }

  async function confirmDelete() {
    const ingredient = deleteTarget;
    if (!ingredient) return;
    setDeletePending(true);
    const { error: deleteError } = await createClient()
      .from("ingredients")
      .delete()
      .eq("id", ingredient.id);
    setDeletePending(false);
    setDeleteTarget(null);
    if (deleteError) {
      toast.error("Could not delete ingredient", { description: friendlyDbError(deleteError, "Try again in a moment.") });
      return;
    }
    toast.success("Ingredient deleted");
    fetchData();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description="One view per ingredient: stock level, cost, supplier and expiry, with stock in / out / adjust and movement history."
      >
        <Button onClick={openAdd}>Add Ingredient</Button>
        <Button variant="outline" onClick={() => setHistoryOpen(true)}>
          Movement History
        </Button>
      </PageHeader>

      <DataTableToolbar
        searchValue={search}
        onSearchChange={setSearch}
        placeholder="Search ingredients..."
      />

      {error && (
        <Alert variant="destructive">
          <AlertTriangleIcon />
          <AlertTitle>{t('alert.loadFailedInventory')}</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {loading ? (
        <TableSkeleton columns={8} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={BoxesIcon}
          title="No ingredients yet"
          description="Add your first ingredient — its stock row is created automatically."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={BoxesIcon}
          title="No ingredients found"
          description="Try a different search term."
        />
      ) : (
        <div className="space-y-2">
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <SortableTableHead column="name" label="Ingredient" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTableHead column="unit" label="Unit" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTableHead column="quantity" label="Stock Qty" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} align="right" />
                  <SortableTableHead column="reorder_level" label="Reorder Level" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} align="right" />
                  <TableHead>Status</TableHead>
                  <SortableTableHead column="cost_per_unit" label="Cost / Unit (RM)" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} align="right" />
                  <SortableTableHead column="supplier_name" label="Supplier" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTableHead column="expiry_date" label="Expiry" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagedRows.map((row) => {
                  const lowStock = row.reorder_level > 0 && row.quantity <= row.reorder_level;
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="font-medium">{row.name}</TableCell>
                      <TableCell>{row.unit}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {Math.round(row.quantity)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {Math.round(row.reorder_level)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={lowStock ? "destructive" : "secondary"}>
                          {lowStock ? "Low Stock" : "OK"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.cost_per_unit.toFixed(2)}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{row.supplier_name}</TableCell>
                      <TableCell>
                        <ExpiryCell date={row.expiry_date} />
                      </TableCell>
                      <TableCell>
                        <RowActions
                          label={row.name}
                          actions={[
                            { label: "Stock In", onSelect: () => openAction("stock_in", row) },
                            { label: "Stock Out", onSelect: () => openAction("stock_out", row) },
                            { label: "Adjust", onSelect: () => openAction("adjustment", row) },
                            { label: "Edit", onSelect: () => openEdit(row) },
                            {
                              label: "Delete",
                              onSelect: () => handleDelete(row),
                              destructive: true,
                            },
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

      {/* Stock action dialog */}
      <Dialog open={action !== null} onOpenChange={(open) => !open && setAction(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {action === "stock_in" && "Stock In"}
              {action === "stock_out" && "Stock Out"}
              {action === "adjustment" && "Adjust Stock"}
            </DialogTitle>
            <DialogDescription>
              {selected?.name}
              {action === "adjustment"
                ? " — set the counted quantity; the difference is recorded as a movement."
                : ` — current quantity: ${Math.round(Number(selected?.quantity ?? 0))} ${selected?.unit ?? ""}`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="qty">
                {action === "adjustment"
                  ? "New counted quantity"
                  : `Quantity (${selected?.unit ?? ""})`}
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

      {/* Ingredient add/edit dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Ingredient" : "Add Ingredient"}</DialogTitle>
            <DialogDescription>
              Name, unit, cost and supplier. The stock row is created automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input
                id="name"
                placeholder="e.g. Chicken"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="unit">Unit</Label>
                <Input
                  id="unit"
                  placeholder="e.g. kg"
                  list="common-units"
                  value={form.unit}
                  onChange={(e) => setForm({ ...form, unit: e.target.value })}
                />
                <datalist id="common-units">
                  {COMMON_UNITS.map((u) => (
                    <option key={u} value={u} />
                  ))}
                </datalist>
              </div>
              <div className="space-y-2">
                <Label htmlFor="cost">Cost per unit (RM)</Label>
                <Input
                  id="cost"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="e.g. 9.50"
                  value={form.cost_per_unit}
                  onChange={(e) => setForm({ ...form, cost_per_unit: e.target.value })}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Supplier</Label>
                <Select
                  value={form.supplier_id}
                  onValueChange={(value) => setForm({ ...form, supplier_id: value ?? "none" })}
                  items={[
                    { value: "none", label: "No supplier" },
                    ...suppliers.map((s) => ({ value: s.id, label: s.name })),
                  ]}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select supplier" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No supplier</SelectItem>
                    {suppliers.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="expiry">Expiry date (optional)</Label>
                <DatePicker
                  id="expiry"
                  value={form.expiry_date || null}
                  onChange={(v) => setForm({ ...form, expiry_date: v ?? "" })}
                  placeholder="No expiry"
                  aria-label="Expiry date"
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={ingSaving}>
              Cancel
            </Button>
            <Button onClick={handleSaveIngredient} disabled={ingSaving}>
              {ingSaving ? "Saving..." : editing ? "Save Changes" : "Add Ingredient"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Movement history dialog */}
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

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{deleteTarget?.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              This also removes its inventory records and recipe links. This action cannot be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletePending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deletePending}
              onClick={(e) => {
                e.preventDefault();
                confirmDelete();
              }}
            >
              {deletePending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
