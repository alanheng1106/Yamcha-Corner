"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangleIcon, PackageIcon } from 'lucide-react'
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { TableSkeleton } from "@/components/table-skeleton";
import { SortableTableHead, sortRows } from "@/components/sortable-table-head";
import { DataTableToolbar } from "@/components/data-table-toolbar";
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

type Product = {
  id: string;
  name: string;
  category: string | null;
  selling_price: number;
  unit_cost: number;
  is_active: boolean;
  recipe_count: number;
};

type FormState = {
  name: string;
  category: string;
  selling_price: string;
};

const EMPTY_FORM: FormState = { name: "", category: "", selling_price: "" };

const COMMON_CATEGORIES = ["Main Dish", "Drinks", "Snack", "Dessert"];

export default function ProductsPage() {
  const { t } = useLanguage()
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const fetchData = useCallback(async () => {
    setError(null);
    const { data, error: fetchError } = await createClient()
      .from("products")
      .select("id, name, category, selling_price, unit_cost, is_active, product_ingredients(count)")
      .order("name");

    if (fetchError) setError(fetchError.message);
    else {
      setProducts(
        (data ?? []).map((p) => {
          const pi = p.product_ingredients as unknown as { count: number }[] | undefined;
          return {
            id: p.id as string,
            name: p.name as string,
            category: (p.category ?? null) as string | null,
            selling_price: p.selling_price as number,
            unit_cost: p.unit_cost as number,
            is_active: p.is_active as boolean,
            recipe_count: pi?.[0]?.count ?? 0,
          };
        })
      );
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.category ?? "").toLowerCase().includes(q)
    );
  }, [products, search]);

  const sorted = useMemo(() => {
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

  function openEdit(product: Product) {
    setEditing(product);
    setForm({
      name: product.name,
      category: product.category ?? "",
      selling_price: String(product.selling_price),
    });
    setDialogOpen(true);
  }

  function validate(): string | null {
    if (!form.name.trim()) return "Name is required.";
    const price = Number(form.selling_price);
    if (!form.selling_price || Number.isNaN(price) || price <= 0)
      return "Selling price must be a number greater than 0.";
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
      category: form.category.trim() || null,
      selling_price: Number(form.selling_price),
    };

    const { error: saveError } = editing
      ? await createClient().from("products").update(payload).eq("id", editing.id)
      : await createClient().from("products").insert(payload);

    if (saveError) {
      toast.error("Could not save product", { description: friendlyDbError(saveError, "Check the values and try again.") });
      setSaving(false);
      return;
    }

    toast.success(editing ? "Product updated" : "Product added");
    setDialogOpen(false);
    setSaving(false);
    fetchData();
  }

  async function handleDelete(product: Product) {
    if (product.recipe_count > 0) {
      toast.error(
        `"${product.name}" still has a recipe. Delete the recipe first (on the Recipes page).`
      );
      return;
    }
    setDeleteTarget(product);
  }

  async function confirmDelete() {
    const product = deleteTarget;
    if (!product) return;
    setDeletePending(true);

    const { error: deleteError } = await createClient()
      .from("products")
      .delete()
      .eq("id", product.id);
    setDeletePending(false);
    setDeleteTarget(null);
    if (deleteError) {
      toast.error("Could not delete product", { description: friendlyDbError(deleteError, "Try again in a moment.") });
      return;
    }
    toast.success("Product deleted");
    fetchData();
  }

  async function handleToggleActive(product: Product) {
    const { error: toggleError } = await createClient()
      .from("products")
      .update({ is_active: !product.is_active })
      .eq("id", product.id);
    if (toggleError) {
      toast.error("Could not update product", { description: friendlyDbError(toggleError, "Try again in a moment.") });
      return;
    }
    toast.success(product.is_active ? "Product deactivated" : "Product activated");
    fetchData();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Products"
        description="Menu items with selling price. Unit cost is calculated from the recipe (Recipes page)."
      >
        <Button onClick={openAdd}>Add Product</Button>
      </PageHeader>

      <DataTableToolbar
        searchValue={search}
        onSearchChange={setSearch}
        placeholder="Search products..."
      />

      {error && (
        <Alert variant="destructive">
          <AlertTriangleIcon />
          <AlertTitle>{t('alert.loadFailedProducts')}</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {loading ? (
        <TableSkeleton columns={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={PackageIcon}
          title={search ? "No products found" : "No products yet"}
          description={
            search
              ? "Try a different search term."
              : "Add your first menu item to get started."
          }
          action={
            !search && (
              <Button variant="outline" onClick={openAdd}>
                Add your first product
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
                  <SortableTableHead column="category" label="Category" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTableHead column="selling_price" label="Selling Price (RM)" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} align="right" />
                  <SortableTableHead column="unit_cost" label="Unit Cost (RM)" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} align="right" />
                  <SortableTableHead column="margin" label="Margin (RM)" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} align="right" />
                  <SortableTableHead column="is_active" label="Status" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {paged.map((product) => {
                  const margin = product.selling_price - product.unit_cost;
                  return (
                    <TableRow key={product.id}>
                      <TableCell className="font-medium">{product.name}</TableCell>
                      <TableCell>{product.category ?? "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {Number(product.selling_price).toFixed(2)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {Number(product.unit_cost).toFixed(2)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {margin.toFixed(2)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={product.is_active ? "default" : "secondary"}>
                          {product.is_active ? "Active" : "Inactive"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <RowActions
                          label={product.name}
                          actions={[
                            { label: "Edit", onSelect: () => openEdit(product) },
                            {
                              label: product.is_active ? "Deactivate" : "Activate",
                              onSelect: () => handleToggleActive(product),
                            },
                            {
                              label: "Delete",
                              onSelect: () => handleDelete(product),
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
            totalRows={sorted.length}
            rowsLabel="products"
            rowsPerPage={ROWS_PER_PAGE}
            onPageChange={setPage}
          />
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Product" : "Add Product"}</DialogTitle>
            <DialogDescription>
              The recipe (ingredients per serving) is set on the Recipes page —
              unit cost updates automatically once a recipe exists.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input
                id="name"
                placeholder="e.g. Nasi Lemak"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="category">Category</Label>
                <Input
                  id="category"
                  placeholder="e.g. Main Dish"
                  list="common-categories"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                />
                <datalist id="common-categories">
                  {COMMON_CATEGORIES.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
              <div className="space-y-2">
                <Label htmlFor="price">Selling price (RM)</Label>
                <Input
                  id="price"
                  type="number"
                  min="0"
                  step="0.10"
                  placeholder="e.g. 6.50"
                  value={form.selling_price}
                  onChange={(e) => setForm({ ...form, selling_price: e.target.value })}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? "Saving..." : editing ? "Save Changes" : "Add Product"}
            </Button>
          </DialogFooter>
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
              This permanently removes the product. This action cannot be undone.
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
