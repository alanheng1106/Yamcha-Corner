"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangleIcon, BookOpenIcon } from 'lucide-react'
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { RecipeEditorSkeleton } from "@/components/table-skeleton";
import { Input } from "@/components/ui/input";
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
  selling_price: number;
  unit_cost: number;
};

type Ingredient = {
  id: string;
  name: string;
  unit: string;
  cost_per_unit: number;
};

type RecipeDraft = {
  ingredient_id: string;
  qty: string;
};

const rm = (v: number) => `RM ${v.toFixed(2)}`;

// Dish photos (public/products/*.jpg) sourced from Wikimedia Commons via
// scripts/fetch-food-photos.mjs; direct slug covers every seeded dish,
// keyword fallbacks keep future products from rendering broken images.
const KNOWN_IMAGES = [
  "/products/aglio-olio.jpg", "/products/ayam-goreng.jpg", "/products/beef-burger.jpg",
  "/products/bihun-goreng.jpg", "/products/chapati.jpg", "/products/chicken-burger.jpg",
  "/products/chicken-chop.jpg", "/products/double-cheese-burger.jpg",
  "/products/fish-and-chips.jpg", "/products/french-fries.jpg",
  "/products/fried-chicken-bucket-8pc.jpg", "/products/hotdog.jpg",
  "/products/ice-cream-sundae.jpg", "/products/iced-lemon-tea.jpg", "/products/kopi-o.jpg",
  "/products/kuey-teow-goreng.jpg", "/products/maggi-goreng.jpg",
  "/products/mee-goreng-mamak.jpg", "/products/milo-ais.jpg", "/products/murtabak.jpg",
  "/products/nasi-ayam-penyet.jpg", "/products/nasi-goreng-kampung.jpg",
  "/products/nasi-goreng.jpg", "/products/nasi-kandar-plate.jpg", "/products/nasi-lemak.jpg",
  "/products/roti-canai.jpg", "/products/roti-telur.jpg", "/products/roti-tisu.jpg",
  "/products/soda.jpg", "/products/spaghetti-bolognese.jpg", "/products/teh-o-ais.jpg",
  "/products/teh-tarik.jpg", "/products/thosai.jpg",
];

const IMAGE_FALLBACKS: { keyword: RegExp; src: string }[] = [
  { keyword: /burger/i, src: "/products/beef-burger.jpg" },
  { keyword: /nasi|rice/i, src: "/products/nasi-goreng.jpg" },
  { keyword: /goreng|mee|noodle|maggi|kuey|bihun/i, src: "/products/mee-goreng-mamak.jpg" },
  { keyword: /roti|canai|tisu|telur/i, src: "/products/roti-canai.jpg" },
  { keyword: /teh|kopi|milo|tea|soda|lemon|drink/i, src: "/products/teh-tarik.jpg" },
  { keyword: /ice cream|sundae/i, src: "/products/ice-cream-sundae.jpg" },
  { keyword: /chicken|ayam/i, src: "/products/ayam-goreng.jpg" },
  { keyword: /fish|chop|spaghetti|pasta|olio|bolognese/i, src: "/products/chicken-chop.jpg" },
];

function dishImageFor(name: string): string {
  const slug = `/products/${name
    .toLowerCase()
    .replace(/ \(/g, "-")
    .replace(/\)/g, "")
    .replace(/ /g, "-")
    .replace(/[^a-z0-9-]/g, "")}.jpg`;
  if (KNOWN_IMAGES.includes(slug)) return slug;
  const fb = IMAGE_FALLBACKS.find((f) => f.keyword.test(name));
  return fb?.src ?? "/products/nasi-goreng.jpg";
}

export default function RecipesPage() {
  const { t } = useLanguage()
  const [products, setProducts] = useState<Product[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");

  // edit dialog state: opens on card click (photo -> detail), all editing inline
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [draft, setDraft] = useState<RecipeDraft[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  const fetchData = useCallback(async () => {
    setError(null);
    const client = createClient();
    const [
      { data: prodData, error: prodError },
      { data: ingData, error: ingError },
    ] = await Promise.all([
      client.from("products").select("id, name, selling_price, unit_cost").order("name"),
      client.from("ingredients").select("id, name, unit, cost_per_unit").order("name"),
    ]);

    if (prodError) setError(prodError.message);
    else setProducts(prodData ?? []);
    if (ingError) toast.error("Could not load ingredients", { description: friendlyDbError(ingError, 'Something went wrong. Please try again.') });
    else setIngredients(ingData ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const fetchRecipe = useCallback(async (productId: string) => {
    const { data, error: fetchError } = await createClient()
      .from("product_ingredients")
      .select("ingredient_id, qty_per_unit")
      .eq("product_id", productId);

    if (fetchError) {
      toast.error("Could not load recipe", { description: friendlyDbError(fetchError, 'Something went wrong. Please try again.') });
      return;
    }
    setDraft(
      (data ?? []).map((r: { ingredient_id: string; qty_per_unit: number }) => ({
        ingredient_id: r.ingredient_id,
        qty: String(r.qty_per_unit),
      }))
    );
    setDirty(false);
  }, []);

  async function openEdit(product: Product) {
    setEditingProduct(product);
    await fetchRecipe(product.id);
  }

  const ingredientById = useMemo(() => {
    const map = new Map<string, Ingredient>();
    ingredients.forEach((i) => map.set(i.id, i));
    return map;
  }, [ingredients]);

  // live recipe cost while editing
  const draftCost = useMemo(() => {
    let total = 0;
    for (const row of draft) {
      const ing = ingredientById.get(row.ingredient_id);
      const qty = Number(row.qty);
      if (ing && !Number.isNaN(qty)) total += qty * ing.cost_per_unit;
    }
    return total;
  }, [draft, ingredientById]);

  function addRow() {
    setDraft([...draft, { ingredient_id: "", qty: "" }]);
    setDirty(true);
  }

  function updateRow(index: number, patch: Partial<RecipeDraft>) {
    const next = [...draft];
    next[index] = { ...next[index], ...patch };
    setDraft(next);
    setDirty(true);
  }

  function removeRow(index: number) {
    setDraft(draft.filter((_, i) => i !== index));
    setDirty(true);
  }

  function validate(): string | null {
    if (draft.length === 0) return "Add at least one ingredient.";
    for (const row of draft) {
      if (!row.ingredient_id) return "Every row needs an ingredient selected.";
      const qty = Number(row.qty);
      if (!row.qty || Number.isNaN(qty) || qty <= 0)
        return "Every quantity must be a number greater than 0.";
    }
    const ids = draft.map((r) => r.ingredient_id);
    if (new Set(ids).size !== ids.length) return "Each ingredient can only appear once.";
    return null;
  }

  async function handleSave() {
    const validationError = validate();
    if (!editingProduct || validationError) {
      if (validationError) toast.error(validationError);
      return;
    }

    setSaving(true);
    const supabase = createClient();
    const rows = draft.map((r) => ({
      product_id: editingProduct.id,
      ingredient_id: r.ingredient_id,
      qty_per_unit: Number(r.qty),
    }));

    // Replace the whole recipe: delete old rows, insert new ones.
    // The DB trigger recalculates products.unit_cost automatically.
    const { error: deleteError } = await supabase
      .from("product_ingredients")
      .delete()
      .eq("product_id", editingProduct.id);
    if (deleteError) {
      toast.error("Could not save recipe", { description: friendlyDbError(deleteError, 'Something went wrong. Please try again.') });
      setSaving(false);
      return;
    }
    const { error: insertError } = await supabase.from("product_ingredients").insert(rows);
    if (insertError) {
      toast.error("Could not save recipe", { description: friendlyDbError(insertError, 'Something went wrong. Please try again.') });
      setSaving(false);
      return;
    }

    toast.success("Recipe saved — product unit cost updated automatically");
    setDirty(false);
    setSaving(false);
    setEditingProduct(null);
    await fetchData();
  }

  function closeDialog() {
    if (dirty) {
      setDiscardOpen(true);
      return;
    }
    setEditingProduct(null);
  }

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) => p.name.toLowerCase().includes(q));
  }, [products, search]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Recipes"
        description="Click a dish to view and edit its recipe."
      >
        <Input
          placeholder="Search dishes..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />
      </PageHeader>

      {error && (
        <Alert variant="destructive">
          <AlertTriangleIcon />
          <AlertTitle>{t('alert.loadFailed')}</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {loading ? (
        <RecipeEditorSkeleton />
      ) : products.length === 0 ? (
        <EmptyState
          icon={BookOpenIcon}
          title="No products yet"
          description="Create products on the Products page first."
        />
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {filteredProducts.map((p) => {
            const margin = Number(p.selling_price) - Number(p.unit_cost);
            return (
              <button
                key={p.id}
                onClick={() => openEdit(p)}
                className="group overflow-hidden rounded-lg border bg-card text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="relative aspect-square overflow-hidden bg-muted">
                  {/* eslint-disable-next-line @next/next/no-img-element -- local static PNG, no sizing metadata */}
                  <img
                    src={dishImageFor(p.name)}
                    alt={p.name}
                    className="size-full object-cover transition-transform group-hover:scale-105"
                    loading="lazy"
                  />
                </div>
                <div className="space-y-1 p-3">
                  <p className="truncate text-sm font-medium">{p.name}</p>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm tabular-nums text-muted-foreground">
                      {rm(Number(p.selling_price))}
                    </span>
                    <span className="text-xs font-medium tabular-nums text-muted-foreground">
                      margin {margin.toFixed(2)}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Edit dialog: opens on card click, editing inline (no below-table editor) */}
      <Dialog
        open={editingProduct !== null}
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3">
              {editingProduct && (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element -- local static PNG */}
                  <img
                    src={dishImageFor(editingProduct.name)}
                    alt=""
                    className="size-12 shrink-0 rounded-md object-cover ring-1 ring-foreground/10"
                  />
                  <span className="truncate">{editingProduct.name}</span>
                </>
              )}
            </DialogTitle>
            <DialogDescription>
              {editingProduct &&
                `Selling price ${rm(Number(editingProduct.selling_price))} · ingredients per serving · unit cost updates automatically`}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[50vh] overflow-y-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ingredient</TableHead>
                  <TableHead className="w-32">Qty / Serving</TableHead>
                  <TableHead className="w-16">Unit</TableHead>
                  <TableHead className="w-28 text-right">Cost (RM)</TableHead>
                  <TableHead className="w-16"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {draft.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                      No ingredients yet. Click &quot;Add Ingredient&quot; to start.
                    </TableCell>
                  </TableRow>
                ) : (
                  draft.map((row, index) => {
                    const ing = ingredientById.get(row.ingredient_id);
                    const qty = Number(row.qty);
                    const rowCost =
                      ing && !Number.isNaN(qty) ? qty * ing.cost_per_unit : 0;
                    return (
                      <TableRow key={index}>
                        <TableCell>
                          <Select
                            value={row.ingredient_id || undefined}
                            onValueChange={(value) =>
                              updateRow(index, { ingredient_id: value ?? "" })
                            }
                            items={ingredients.map((i) => ({
                              value: i.id,
                              label: i.name,
                            }))}
                          >
                            <SelectTrigger className="w-full min-w-44">
                              <SelectValue placeholder="Select ingredient" />
                            </SelectTrigger>
                            <SelectContent>
                              {ingredients.map((i) => (
                                <SelectItem key={i.id} value={i.id}>
                                  {i.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="e.g. 0.25"
                            value={row.qty}
                            onChange={(e) => updateRow(index, { qty: e.target.value })}
                          />
                        </TableCell>
                        <TableCell>{ing?.unit ?? "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {rowCost > 0 ? rowCost.toFixed(2) : "—"}
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="outline"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            onClick={() => removeRow(index)}
                          >
                            Remove
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          <DialogFooter className="sm:justify-between">
            <div className="flex items-center gap-3">
              <Button variant="outline" size="sm" onClick={addRow}>
                Add Ingredient
              </Button>
              <span className="text-sm text-muted-foreground">
                Cost:{" "}
                <span className="font-medium tabular-nums text-foreground">
                  {rm(draftCost)}
                </span>
              </span>
              {dirty && <Badge variant="secondary">Unsaved</Badge>}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={closeDialog} disabled={saving}>
                Cancel
              </Button>
              <Button onClick={handleSave} disabled={saving || !dirty}>
                {saving ? "Saving..." : "Save Recipe"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard unsaved changes?</AlertDialogTitle>
            <AlertDialogDescription>
              You have unsaved changes to this recipe. Closing now will lose them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setDiscardOpen(false);
                setEditingProduct(null);
              }}
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
