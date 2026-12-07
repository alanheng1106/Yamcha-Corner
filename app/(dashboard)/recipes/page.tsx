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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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

// One row per product in the overview table, with its recipe summary.
type RecipeRow = Product & {
  ingredientCount: number;
  // ingredient names + quantities, for the expanded summary line
  lines: { name: string; qty: number; unit: string }[];
};

type RecipeDraft = {
  ingredient_id: string;
  qty: string;
};

const rm = (v: number) => `RM ${v.toFixed(2)}`;

export default function RecipesPage() {
  const { t } = useLanguage()
  const [products, setProducts] = useState<Product[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [recipes, setRecipes] = useState<RecipeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");

  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [draft, setDraft] = useState<RecipeDraft[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? null,
    [products, selectedProductId]
  );

  const fetchData = useCallback(async () => {
    setError(null);
    const client = createClient();
    const [
      { data: prodData, error: prodError },
      { data: ingData, error: ingError },
      { data: recData, error: recError },
    ] = await Promise.all([
      createClient().from("products").select("id, name, selling_price, unit_cost").order("name"),
      createClient().from("ingredients").select("id, name, unit, cost_per_unit").order("name"),
      createClient()
        .from("product_ingredients")
        .select(
          "product_id, qty_per_unit, ingredient:ingredients(name, unit)"
        )
        .limit(2000),
    ]);

    if (prodError) setError(prodError.message);
    else setProducts(prodData ?? []);
    if (ingError) toast.error("Could not load ingredients", { description: ingError.message });
    else setIngredients(ingData ?? []);

    if (!recError) {
      // group recipe lines per product for the overview table
      const byProduct = new Map<string, RecipeRow["lines"]>();
      for (const r of (recData ?? []) as {
        product_id: string;
        qty_per_unit: number;
        ingredient: { name: string; unit: string } | null;
      }[]) {
        const list = byProduct.get(r.product_id) ?? [];
        if (r.ingredient) {
          list.push({
            name: r.ingredient.name,
            qty: Number(r.qty_per_unit),
            unit: r.ingredient.unit,
          });
        }
        byProduct.set(r.product_id, list);
      }
      setRecipes(
        (prodData ?? []).map((p) => {
          const lines = byProduct.get(p.id) ?? [];
          return { ...p, ingredientCount: lines.length, lines };
        })
      );
    }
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
      toast.error("Could not load recipe", { description: fetchError.message });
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

  function handleSelectProduct(productId: string) {
    if (dirty && !confirm("You have unsaved changes. Discard them?")) return;
    setSelectedProductId(productId);
    fetchRecipe(productId);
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
    if (validationError) {
      toast.error(validationError);
      return;
    }

    setSaving(true);
    const supabase = createClient();
    const rows = draft.map((r) => ({
      product_id: selectedProductId!,
      ingredient_id: r.ingredient_id,
      qty_per_unit: Number(r.qty),
    }));

    // Replace the whole recipe: delete old rows, insert new ones.
    // The DB trigger recalculates products.unit_cost automatically.
    const { error: deleteError } = await supabase
      .from("product_ingredients")
      .delete()
      .eq("product_id", selectedProductId!);
    if (deleteError) {
      toast.error("Could not save recipe", { description: deleteError.message });
      setSaving(false);
      return;
    }
    const { error: insertError } = await supabase.from("product_ingredients").insert(rows);
    if (insertError) {
      toast.error("Could not save recipe", { description: insertError.message });
      setSaving(false);
      return;
    }

    toast.success("Recipe saved — product unit cost updated automatically");
    setDirty(false);
    setSaving(false);
    await fetchData();
  }

  const filteredRecipes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return recipes;
    return recipes.filter((r) => r.name.toLowerCase().includes(q));
  }, [recipes, search]);

  const margin =
    selectedProduct && selectedProduct.selling_price > 0
      ? ((selectedProduct.selling_price - draftCost) / selectedProduct.selling_price) * 100
      : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Recipes"
        description="All recipes in one table. Click a product to edit its ingredients."
      >
        <Input
          placeholder="Search products..."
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
        <>
          {/* recipe overview table: one row per product */}
          <div className="overflow-hidden rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Recipe</TableHead>
                  <TableHead className="text-right">Unit Cost (RM)</TableHead>
                  <TableHead className="text-right">Selling Price (RM)</TableHead>
                  <TableHead className="text-right">Margin (RM)</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRecipes.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                      No products match the search.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredRecipes.map((r) => {
                    const margin = Number(r.selling_price) - Number(r.unit_cost);
                    return (
                      <TableRow
                        key={r.id}
                        className={r.id === selectedProductId ? "bg-muted/50" : "cursor-pointer"}
                        onClick={() => handleSelectProduct(r.id)}
                      >
                        <TableCell className="font-medium">{r.name}</TableCell>
                        <TableCell className="max-w-md">
                          {r.ingredientCount === 0 ? (
                            <Badge variant="secondary">no recipe</Badge>
                          ) : (
                            <span className="text-sm text-muted-foreground">
                              {r.lines
                                .map((l) => `${l.name} ${l.qty} ${l.unit}`)
                                .join(" · ")}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {Number(r.unit_cost) > 0 ? Number(r.unit_cost).toFixed(2) : "—"}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {Number(r.selling_price).toFixed(2)}
                        </TableCell>
                        <TableCell className="text-right font-medium tabular-nums">
                          {Number(r.selling_price) > 0 ? margin.toFixed(2) : "—"}
                        </TableCell>
                        <TableCell className="text-right">
                          {r.id === selectedProductId ? (
                            <Badge>Edit below</Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">Edit</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {/* recipe editor for the selected product */}
          {!selectedProduct ? (
            <div className="rounded-md border border-dashed p-10 text-center text-muted-foreground">
              Click a product in the table above to edit its recipe.
            </div>
          ) : (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle>{selectedProduct.name}</CardTitle>
                  <CardDescription>
                    Ingredients per serving · selling price {rm(Number(selectedProduct.selling_price))}
                  </CardDescription>
                </div>
                <div className="flex items-center gap-3">
                  {dirty && <Badge variant="secondary">Unsaved changes</Badge>}
                  <Button variant="outline" onClick={addRow}>
                    Add Ingredient
                  </Button>
                  <Button onClick={handleSave} disabled={saving || !dirty}>
                    {saving ? "Saving..." : "Save Recipe"}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="overflow-hidden rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Ingredient</TableHead>
                        <TableHead className="w-36">Qty / Serving</TableHead>
                        <TableHead className="w-20">Unit</TableHead>
                        <TableHead className="w-32 text-right">Cost (RM)</TableHead>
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

                <div className="grid gap-4 sm:grid-cols-2">
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        Recipe cost (live)
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="text-2xl font-semibold tabular-nums">
                        {rm(draftCost)}
                      </p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        Gross margin (live)
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="text-2xl font-semibold tabular-nums">
                        {margin !== null ? `${margin.toFixed(0)}%` : "—"}
                      </p>
                    </CardContent>
                  </Card>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
