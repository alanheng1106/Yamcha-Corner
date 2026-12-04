"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpenIcon } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/page-header";
import { toast } from "sonner";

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

export default function RecipesPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
    const [
      { data: prodData, error: prodError },
      { data: ingData, error: ingError },
    ] = await Promise.all([
      createClient().from("products").select("id, name, selling_price, unit_cost").order("name"),
      createClient().from("ingredients").select("id, name, unit, cost_per_unit").order("name"),
    ]);

    if (prodError) setError(prodError.message);
    else setProducts(prodData ?? []);
    if (ingError) setError(ingError.message);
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

  const margin =
    selectedProduct && selectedProduct.selling_price > 0
      ? ((selectedProduct.selling_price - draftCost) / selectedProduct.selling_price) * 100
      : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Recipes"
        description="Ingredients and quantity per serving. Product unit cost updates automatically from the recipe."
      />

      {error && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
          Could not load data: {error}
        </div>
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
        <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
          {/* product list */}
          <div className="rounded-md border">
            <div className="border-b px-4 py-3 text-sm font-medium">Products</div>
            <div className="p-2">
              {products.map((product) => (
                <button
                  key={product.id}
                  onClick={() => handleSelectProduct(product.id)}
                  className={
                    product.id === selectedProductId
                      ? "w-full rounded-md bg-muted px-3 py-2 text-left text-sm font-medium"
                      : "w-full rounded-md px-3 py-2 text-left text-sm text-muted-foreground transition-colors hover:bg-muted/60"
                  }
                >
                  {product.name}
                </button>
              ))}
            </div>
          </div>

          {/* recipe editor */}
          <div className="space-y-4">
            {!selectedProduct ? (
              <div className="rounded-md border border-dashed p-12 text-center text-muted-foreground">
                Select a product to edit its recipe.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">{selectedProduct.name}</h2>
                    <p className="text-sm text-muted-foreground">
                      Selling price RM {Number(selectedProduct.selling_price).toFixed(2)}
                    </p>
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
                </div>

                <div className="rounded-md border">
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
                        RM {draftCost.toFixed(2)}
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
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
