"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CarrotIcon } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Ingredient, Supplier } from "@/types/inventory";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { TableSkeleton } from "@/components/table-skeleton";
import { SortableTableHead, sortRows } from "@/components/sortable-table-head";
import { DatePicker } from "@/components/date-picker";
import { DataTableToolbar } from "@/components/data-table-toolbar";
import { DataTablePagination } from "@/components/data-table-pagination";
import { RowActions } from "@/components/row-actions";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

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
const COMMON_UNITS = ["kg", "g", "L", "ml", "pc", "box", "pack", "bottle", "tin", "sack"];

export default function IngredientsPage() {
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Ingredient | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const fetchData = useCallback(async () => {
    setError(null);
    const [{ data: ingData, error: ingError }, { data: supData, error: supError }] =
      await Promise.all([
        createClient().from("ingredients").select("*").order("name"),
        createClient().from("suppliers").select("id, name").order("name"),
      ]);

    if (ingError) setError(ingError.message);
    else setIngredients(ingData ?? []);
    if (supError) toast.error("Could not load suppliers", { description: supError.message });
    else setSuppliers(supData ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ingredients;
    return ingredients.filter((i) => i.name.toLowerCase().includes(q));
  }, [ingredients, search]);

  const sorted = useMemo(() => {
    // enrich with supplier name so the Supplier column can sort
    const withSupplier = filtered.map((i) => ({
      ...i,
      supplier_name: suppliers.find((s) => s.id === i.supplier_id)?.name ?? "—",
    }));
    if (!sortColumn) return withSupplier;
    return sortRows(withSupplier, sortColumn, sortDirection);
  }, [filtered, sortColumn, sortDirection, suppliers]);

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

  function validate(): string | null {
    if (!form.name.trim()) return "Name is required.";
    if (!form.unit.trim()) return "Unit is required (e.g. kg, pc).";
    const cost = Number(form.cost_per_unit);
    if (!form.cost_per_unit || Number.isNaN(cost) || cost < 0)
      return "Cost per unit must be a number of 0 or more.";
    return null;
  }

  async function handleSave() {
    const validationError = validate();
    if (validationError) {
      toast.error(validationError);
      return;
    }

    setSaving(true);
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
      toast.error("Could not save ingredient", { description: saveError.message });
      setSaving(false);
      return;
    }

    // New ingredients start with an inventory row (quantity 0) at the main branch,
    // so stock operations work right away.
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
    setSaving(false);
    fetchData();
  }

  async function handleDelete(ingredient: Ingredient) {
    if (!confirm(`Delete "${ingredient.name}"? This also removes its inventory and recipe links.`)) {
      return;
    }
    const { error: deleteError } = await createClient()
      .from("ingredients")
      .delete()
      .eq("id", ingredient.id);
    if (deleteError) {
      toast.error("Could not delete ingredient", { description: deleteError.message });
      return;
    }
    toast.success("Ingredient deleted");
    fetchData();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ingredients"
        description="Manage raw ingredients, costs, and expiry dates."
      >
        <Button onClick={openAdd}>Add Ingredient</Button>
      </PageHeader>

      <DataTableToolbar
        searchValue={search}
        onSearchChange={setSearch}
        placeholder="Search ingredients..."
      />

      {error && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
          Could not load ingredients: {error}
        </div>
      )}

      {loading ? (
        <TableSkeleton columns={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={CarrotIcon}
          title={search ? "No ingredients found" : "No ingredients yet"}
          description={
            search
              ? "Try a different search term."
              : "Add your first raw ingredient to get started."
          }
          action={
            !search && (
              <Button variant="outline" onClick={openAdd}>
                Add your first ingredient
              </Button>
            )
          }
        />
      ) : (
        <div className="space-y-2">
          <div className="overflow-hidden rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <SortableTableHead column="name" label="Name" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTableHead column="unit" label="Unit" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTableHead column="cost_per_unit" label="Cost / Unit (RM)" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} align="right" />
                  <SortableTableHead column="supplier_name" label="Supplier" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTableHead column="expiry_date" label="Expiry" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {paged.map((ingredient) => (
                  <TableRow key={ingredient.id}>
                    <TableCell className="font-medium">{ingredient.name}</TableCell>
                    <TableCell>{ingredient.unit}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {Number(ingredient.cost_per_unit).toFixed(2)}
                    </TableCell>
                    <TableCell>
                      {suppliers.find((s) => s.id === ingredient.supplier_id)?.name ?? "—"}
                    </TableCell>
                    <TableCell>
                      <ExpiryCell date={ingredient.expiry_date} />
                    </TableCell>
                    <TableCell>
                      <RowActions
                        label={ingredient.name}
                        actions={[
                          { label: "Edit", onSelect: () => openEdit(ingredient) },
                          {
                            label: "Delete",
                            onSelect: () => handleDelete(ingredient),
                            destructive: true,
                          },
                        ]}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <DataTablePagination
            page={safePage}
            pageCount={pageCount}
            totalRows={sorted.length}
            rowsLabel="ingredients"
            rowsPerPage={ROWS_PER_PAGE}
            onPageChange={setPage}
          />
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Ingredient" : "Add Ingredient"}</DialogTitle>
            <DialogDescription>
              Ingredient costs are used to calculate product costs and waste value.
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
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? "Saving..." : editing ? "Save Changes" : "Add Ingredient"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ExpiryCell({ date }: { date: string | null }) {
  if (!date) return <span className="text-zinc-400">—</span>;
  const expiry = new Date(date + "T00:00:00");
  const daysLeft = Math.ceil((expiry.getTime() - Date.now()) / 86400000);
  if (daysLeft < 0) return <Badge variant="destructive">Expired</Badge>;
  if (daysLeft <= 7) return <Badge className="bg-amber-100 text-amber-800">{daysLeft}d left</Badge>;
  return <span>{date}</span>;
}
