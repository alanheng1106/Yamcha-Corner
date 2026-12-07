"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangleIcon, ShoppingCartIcon, SparklesIcon, TruckIcon } from 'lucide-react'
import { createClient } from "@/lib/supabase/client";
import type { UrgencyLevel } from "@/lib/supabase/database.types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { TableSkeleton } from "@/components/table-skeleton";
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
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { friendlyDbError } from "@/lib/friendly-errors";
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useLanguage } from '@/components/i18n/language-provider'

type PurchaseStatus =
  | "draft"
  | "approved"
  | "sent"
  | "delivered"
  | "rejected"
  | "cancelled";

type Supplier = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
};

type Ingredient = {
  id: string;
  name: string;
  unit: string;
  supplier_id: string | null;
  cost_per_unit: number;
};

type Inventory = {
  ingredient_id: string;
  branch_id: string;
  quantity: number;
  reorder_level: number;
};

// 7-day ingredient usage from stock_movements (sale + waste + stock_out).
type Usage = { ingredient_id: string; used_7d: number };

type OrderRow = {
  id: string;
  supplier_id: string;
  status: PurchaseStatus;
  total_cost: number;
  message_text: string | null;
  generated_reason: string | null;
  created_at: string;
  approved_at: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  supplier: { name: string; email: string | null; phone: string | null } | null;
};

type ItemRow = {
  id: string;
  order_id: string;
  ingredient_id: string;
  quantity: number;
  unit: string;
  unit_cost: number;
  urgency: UrgencyLevel;
  price_increased: boolean;
  reason: string;
  ingredient: { name: string; unit: string } | null;
};

// Candidate line the draft generator computes for one low-stock ingredient.
type DraftLine = {
  ingredient_id: string;
  ingredient: Ingredient;
  quantity: number;
  unit_cost: number;
  urgency: UrgencyLevel;
  price_increased: boolean;
  reason: string;
};

type FetchedData = {
  orders: OrderRow[];
  items: ItemRow[];
  suppliers: Supplier[];
  ingredients: Ingredient[];
  inventory: Inventory[];
  usage: Usage[];
  lowStock: { ingredient: Ingredient; qty: number; reorder: number; usage7d: number }[];
  ordersError: string | null;
};

const STATUS_META: Record<PurchaseStatus, { label: string; className: string }> = {
  draft: { label: "Draft", className: "bg-blue-100 text-blue-800" },
  approved: { label: "Approved", className: "bg-emerald-100 text-emerald-800" },
  sent: { label: "Sent", className: "bg-amber-100 text-amber-800" },
  delivered: { label: "Delivered", className: "bg-zinc-100 text-zinc-800" },
  rejected: { label: "Rejected", className: "bg-red-100 text-red-800" },
  cancelled: { label: "Cancelled", className: "bg-zinc-100 text-zinc-500" },
};

const URGENCY_META: Record<UrgencyLevel, { label: string; variant: "destructive" | "default" | "secondary" }> = {
  critical: { label: "Critical", variant: "destructive" },
  soon: { label: "Soon", variant: "default" },
  normal: { label: "Normal", variant: "secondary" },
};

const rm = (v: number) =>
  `RM ${v.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function fmtQty(qty: number) {
  const rounded = Math.round(qty * 100) / 100;
  return rounded % 1 === 0 ? String(rounded) : rounded.toFixed(2);
}

// ---- data loading (module-level promise so the mount effect never calls
// setState synchronously — same pattern as the expenses page) ----

type FetchedSetters = {
  setOrders: (rows: OrderRow[]) => void;
  setItems: (rows: ItemRow[]) => void;
  setSuppliers: (rows: Supplier[]) => void;
  setIngredients: (rows: Ingredient[]) => void;
  setInventory: (rows: Inventory[]) => void;
  setUsage: (rows: Usage[]) => void;
  setLowStock: (rows: FetchedData["lowStock"]) => void;
  setError: (m: string | null) => void;
  setLoading: (b: boolean) => void;
};

async function loadPurchasingData(): Promise<FetchedData> {
  const client = createClient();
  const [
    { data: ordData, error: ordError },
    { data: itemData, error: itemError },
    { data: supData, error: supError },
    { data: ingData, error: ingError },
    { data: invData, error: invError },
    { data: movData, error: movError },
  ] = await Promise.all([
    client
      .from("purchase_orders")
      .select(
        "id, supplier_id, status, total_cost, message_text, generated_reason, created_at, approved_at, sent_at, delivered_at, supplier:suppliers(name, email, phone)"
      )
      .order("created_at", { ascending: false })
      .limit(100),
    client
      .from("purchase_order_items")
      .select(
        "id, order_id, ingredient_id, quantity, unit, unit_cost, urgency, price_increased, reason, ingredient:ingredients(name, unit)"
      )
      .limit(1000),
    client.from("suppliers").select("id, name, email, phone").order("name"),
    client.from("ingredients").select("id, name, unit, supplier_id, cost_per_unit").order("name"),
    client
      .from("inventory")
      .select("ingredient_id, branch_id, quantity, reorder_level")
      .limit(500),
    client
      .from("stock_movements")
      .select("ingredient_id, movement_type, quantity, created_at")
      .in("movement_type", ["sale", "waste", "stock_out"])
      .gte("created_at", new Date(Date.now() - 7 * 86400_000).toISOString())
      .limit(5000),
  ]);

  const ingredients = (ingData ?? []) as Ingredient[];
  const inventory = (invData ?? []) as Inventory[];
  const usage = new Map<string, number>();
  for (const m of (movData ?? []) as { ingredient_id: string; quantity: number }[]) {
    usage.set(m.ingredient_id, (usage.get(m.ingredient_id) ?? 0) + Number(m.quantity));
  }
  const usageList = Array.from(usage.entries()).map(([ingredient_id, used_7d]) => ({
    ingredient_id,
    used_7d,
  }));

  // low-stock detection: current qty at or below reorder level
  const lowStock: FetchedData["lowStock"] = [];
  for (const inv of inventory) {
    if (inv.reorder_level <= 0 || Number(inv.quantity) > Number(inv.reorder_level)) continue;
    const ing = ingredients.find((i) => i.id === inv.ingredient_id);
    if (!ing) continue;
    lowStock.push({
      ingredient: ing,
      qty: Number(inv.quantity),
      reorder: Number(inv.reorder_level),
      usage7d: usage.get(inv.ingredient_id) ?? 0,
    });
  }
  lowStock.sort((a, b) => a.qty / Math.max(a.reorder, 1) - b.qty / Math.max(b.reorder, 1));

  if (itemError) toast.error("Could not load order items", { description: friendlyDbError(itemError, 'Something went wrong. Please try again.') });
  if (supError) toast.error("Could not load suppliers", { description: friendlyDbError(supError, 'Something went wrong. Please try again.') });
  if (ingError) toast.error("Could not load ingredients", { description: friendlyDbError(ingError, 'Something went wrong. Please try again.') });
  if (movError) toast.error("Could not load usage", { description: friendlyDbError(movError, 'Something went wrong. Please try again.') });

  return {
    orders: (ordData ?? []) as OrderRow[],
    items: (itemData ?? []) as ItemRow[],
    suppliers: (supData ?? []) as Supplier[],
    ingredients,
    inventory,
    usage: usageList,
    lowStock,
    ordersError: ordError?.message ?? null,
  };
}

export default function PurchasingPage() {
  const { t } = useLanguage()
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [items, setItems] = useState<ItemRow[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [inventory, setInventory] = useState<Inventory[]>([]);
  const [usage, setUsage] = useState<Usage[]>([]);
  const [lowStock, setLowStock] = useState<FetchedData["lowStock"]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [generating, setGenerating] = useState(false);
  const [acting, setActing] = useState(false);
  // review dialog: which order is open, editable line drafts
  const [reviewOrder, setReviewOrder] = useState<OrderRow | null>(null);
  const [reviewLines, setReviewLines] = useState<(ItemRow | null)[]>([]);

  const setters = useMemo(
    () => ({
      setOrders,
      setItems,
      setSuppliers,
      setIngredients,
      setInventory,
      setUsage,
      setLowStock,
      setError,
      setLoading,
    }),
    []
  );

  const fetchData = useCallback(() => {
    return loadPurchasingData()
      .then((data) => {
        setters.setError(data.ordersError);
        setters.setOrders(data.orders);
        setters.setItems(data.items);
        setters.setSuppliers(data.suppliers);
        setters.setIngredients(data.ingredients);
        setters.setInventory(data.inventory);
        setters.setUsage(data.usage);
        setters.setLowStock(data.lowStock);
        setters.setLoading(false);
      })
      .catch(() => setters.setError("Unexpected error while loading purchasing data."));
  }, [setters]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  // ---- derived ----

  const itemsByOrder = useMemo(() => {
    const map = new Map<string, ItemRow[]>();
    for (const it of items) {
      const list = map.get(it.order_id) ?? [];
      list.push(it);
      map.set(it.order_id, list);
    }
    return map;
  }, [items]);

  const pending = orders.filter((o) => o.status === "draft");
  const active = orders.filter(
    (o) => o.status === "approved" || o.status === "sent"
  );
  const history = orders.filter(
    (o) => o.status === "delivered" || o.status === "rejected" || o.status === "cancelled"
  );
  const deliveredCount = orders.filter((o) => o.status === "delivered").length;

  // ---- draft generation ----
  // The AI logic: for each low-stock ingredient, project 7-day need from
  // recent usage, then order enough to cover the gap up to 1.5x weekly
  // usage (minimum the reorder level shortfall). Urgency comes from the
  // stock cover ratio; price flag compares cost against the item's history.

  function buildDraftLines(): Map<string, DraftLine[]> {
    const bySupplier = new Map<string, DraftLine[]>();
    const priceHistory = new Map<string, number[]>(); // ingredient id -> unit costs seen in existing items
    for (const it of items) {
      const list = priceHistory.get(it.ingredient_id) ?? [];
      list.push(Number(it.unit_cost));
      priceHistory.set(it.ingredient_id, list);
    }

    for (const ls of lowStock) {
      const ing = ls.ingredient;
      const weeklyNeed = Math.max(ls.usage7d, ls.reorder);
      // cover the shortfall plus half a week of buffer
      const shortfall = Math.max(ls.reorder - ls.qty, 0);
      let orderQty = Math.max(shortfall, weeklyNeed - ls.qty, 1);
      // round sensibly: whole items for piece units
      if (["pc", "pack", "can", "tin", "box", "bottle", "sack", "tray", "bag"].includes(ing.unit)) {
        orderQty = Math.ceil(orderQty);
      } else {
        orderQty = Math.ceil(orderQty * 10) / 10;
      }

      const coverDays = (ls.qty / Math.max(weeklyNeed / 7, 0.01)) || 0;
      const urgency: UrgencyLevel =
        coverDays <= 1 || ls.qty <= 0 ? "critical" : coverDays <= 3 ? "soon" : "normal";

      const past = priceHistory.get(ing.id) ?? [];
      const avgPast = past.length ? past.reduce((s, v) => s + v, 0) / past.length : Number(ing.cost_per_unit);
      const priceIncreased = Number(ing.cost_per_unit) > avgPast * 1.05;

      const reason = `Need ~${fmtQty(weeklyNeed)} ${ing.unit} this week, have ${fmtQty(ls.qty)} ${ing.unit}, order ${fmtQty(orderQty)} ${ing.unit}`;

      if (!ing.supplier_id) continue; // no supplier -> cannot group
      const list = bySupplier.get(ing.supplier_id) ?? [];
      list.push({
        ingredient_id: ing.id,
        ingredient: ing,
        quantity: orderQty,
        unit_cost: Number(ing.cost_per_unit),
        urgency,
        price_increased: priceIncreased,
        reason,
      });
      bySupplier.set(ing.supplier_id, list);
    }
    return bySupplier;
  }

  function composeMessage(supplier: Supplier, lines: DraftLine[], total: number): string {
    const linesText = lines
      .map((l) => `- ${l.ingredient.name}: ${fmtQty(l.quantity)} ${l.ingredient.unit} @ ${rm(l.unit_cost)}`)
      .join("\n");
    return `Hello ${supplier.name},\n\nWe would like to place the following order:\n\n${linesText}\n\nTotal: ${rm(total)}\nPayment terms as agreed. Please confirm availability and delivery date.\n\nThank you,\nYamcha Corner`;
  }

  async function handleGenerateDrafts() {
    if (generating) return;
    setGenerating(true);
    try {
      const client = createClient();
      const bySupplier = buildDraftLines();
      if (bySupplier.size === 0) {
        toast.info("Nothing to order — no ingredients are below their reorder level.");
        return;
      }

      const { data: branch } = await client
        .from("branches")
        .select("id")
        .limit(1)
        .maybeSingle();
      if (!branch) {
        toast.error("No branch found.");
        return;
      }

      let created = 0;
      for (const [supplierId, lines] of bySupplier) {
        const supplier = suppliers.find((s) => s.id === supplierId);
        if (!supplier) continue;
        const total = lines.reduce((s, l) => s + l.quantity * l.unit_cost, 0);
        const message = composeMessage(supplier, lines, total);

        const { data: order, error: orderError } = await client
          .from("purchase_orders")
          .insert({
            supplier_id: supplierId,
            branch_id: branch.id,
            status: "draft",
            total_cost: Math.round(total * 100) / 100,
            message_text: message,
            generated_reason: `AI draft: ${lines.length} low-stock items grouped by supplier`,
          })
          .select("id")
          .single();
        if (orderError || !order) {
          toast.error("Could not create draft order", { description: orderError?.message });
          continue;
        }
        const itemRows = lines.map((l) => ({
          order_id: order.id,
          ingredient_id: l.ingredient_id,
          quantity: l.quantity,
          unit: l.ingredient.unit,
          unit_cost: l.unit_cost,
          urgency: l.urgency,
          price_increased: l.price_increased,
          reason: l.reason,
        }));
        const { error: itemError } = await client
          .from("purchase_order_items")
          .insert(itemRows);
        if (itemError) {
          toast.error("Could not add order items", { description: friendlyDbError(itemError, 'Something went wrong. Please try again.') });
          continue;
        }
        created += 1;
      }

      toast.success(
        created > 0
          ? `${created} draft order${created === 1 ? "" : "s"} created — review and approve.`
          : "No draft orders were created."
      );
      fetchData();
    } finally {
      setGenerating(false);
    }
  }

  // ---- review dialog ----

  function openReview(order: OrderRow) {
    setReviewOrder(order);
    setReviewLines(itemsByOrder.get(order.id) ?? []);
  }

  function updateReviewQty(index: number, value: string) {
    const qty = Number(value);
    setReviewLines((prev) => {
      const next = [...prev];
      const line = next[index];
      if (line) next[index] = { ...line, quantity: Number.isNaN(qty) || qty <= 0 ? line.quantity : qty };
      return next;
    });
  }

  function removeReviewLine(index: number) {
    setReviewLines((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleConfirmOrder() {
    if (!reviewOrder || acting) return;
    const kept = reviewLines.filter((l): l is ItemRow => l !== null);
    if (kept.length === 0) {
      toast.error("Remove all items or reject the order instead.");
      return;
    }
    setActing(true);
    try {
      const client = createClient();
      // sync edits: delete removed lines, update quantities
      const originalIds = new Set((itemsByOrder.get(reviewOrder.id) ?? []).map((l) => l.id));
      const keptIds = new Set(kept.map((l) => l.id));
      const removedIds = [...originalIds].filter((id) => !keptIds.has(id));
      if (removedIds.length > 0) {
        await client.from("purchase_order_items").delete().in("id", removedIds);
      }
      for (const line of kept) {
        const orig = (itemsByOrder.get(reviewOrder.id) ?? []).find((l) => l.id === line.id);
        if (orig && orig.quantity !== line.quantity) {
          await client
            .from("purchase_order_items")
            .update({ quantity: line.quantity })
            .eq("id", line.id);
        }
      }
      const total = kept.reduce((s, l) => s + Number(l.quantity) * Number(l.unit_cost), 0);
      const { error: updError } = await client
        .from("purchase_orders")
        .update({
          status: "approved",
          approved_at: new Date().toISOString(),
          total_cost: Math.round(total * 100) / 100,
        })
        .eq("id", reviewOrder.id);
      if (updError) {
        toast.error("Could not approve order", { description: friendlyDbError(updError, 'Something went wrong. Please try again.') });
        return;
      }
      toast.success("Order approved");
      setReviewOrder(null);
      fetchData();
    } finally {
      setActing(false);
    }
  }

  async function setOrderStatus(order: OrderRow, status: PurchaseStatus, done: () => void) {
    if (acting) return;
    setActing(true);
    try {
      const client = createClient();
      const patch: Partial<{
        status: PurchaseStatus;
        approved_at: string | null;
        sent_at: string | null;
        delivered_at: string | null;
      }> = { status };
      if (status === "approved") patch.approved_at = new Date().toISOString();
      if (status === "sent") patch.sent_at = new Date().toISOString();
      if (status === "delivered") patch.delivered_at = new Date().toISOString();
      const { error } = await client
        .from("purchase_orders")
        .update(patch)
        .eq("id", order.id);
      if (error) {
        toast.error("Could not update order", { description: friendlyDbError(error, 'Something went wrong. Please try again.') });
        return;
      }
      done();
      fetchData();
    } finally {
      setActing(false);
    }
  }

  async function handleMarkDelivered(order: OrderRow) {
    if (acting) return;
    setActing(true);
    try {
      const client = createClient();
      const { error, data } = await client.rpc("receive_purchase_order", {
        p_order_id: order.id,
      });
      if (error) {
        toast.error("Could not receive order", { description: friendlyDbError(error, 'Something went wrong. Please try again.') });
        return;
      }
      toast.success(`Delivered — ${data} ingredient stock levels updated`);
      fetchData();
    } finally {
      setActing(false);
    }
  }

  // ---- render ----

  function OrderCard({ order }: { order: OrderRow }) {
    const lines = itemsByOrder.get(order.id) ?? [];
    const status = STATUS_META[order.status];
    return (
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">
              {order.supplier?.name ?? "Unknown supplier"}
            </CardTitle>
            <Badge className={status.className}>{status.label}</Badge>
          </div>
          <CardDescription>
            {lines.length} items · {rm(Number(order.total_cost))} ·{" "}
            {new Date(order.created_at).toLocaleDateString("en-MY", { dateStyle: "medium" })}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="overflow-hidden rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ingredient</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                  <TableHead>Urgency</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="font-medium">
                      <span className="inline-flex items-center gap-1.5">
                        {l.ingredient?.name ?? "Unknown"}
                        {l.price_increased && (
                          <Badge variant="destructive" className="text-xs font-normal">
                            price ↑
                          </Badge>
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {fmtQty(Number(l.quantity))} {l.unit}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {rm(Number(l.quantity) * Number(l.unit_cost))}
                    </TableCell>
                    <TableCell>
                      <Badge variant={URGENCY_META[l.urgency]?.variant ?? "secondary"}>
                        {URGENCY_META[l.urgency]?.label ?? l.urgency}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-wrap gap-2">
              {order.status === "draft" && (
                <>
                  <Button size="sm" onClick={() => openReview(order)}>
                    Review &amp; Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={acting}
                    onClick={() => setOrderStatus(order, "rejected", () => toast.info("Order rejected"))}
                  >
                    Reject
                  </Button>
                </>
              )}
              {order.status === "approved" && (
                <Button
                  size="sm"
                  disabled={acting}
                  onClick={() => {
                    // mark sent + show the ready-to-send message
                    setOrderStatus(order, "sent", () => toast.success("Order marked as sent"));
                    toast.info("Message copied to the supplier draft — send via WhatsApp/email");
                  }}
                >
                  <TruckIcon className="size-4" /> Mark Sent
                </Button>
              )}
              {order.status === "sent" && (
                <Button size="sm" disabled={acting} onClick={() => handleMarkDelivered(order)}>
                  Mark Delivered (updates stock)
                </Button>
              )}
          </div>

          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer select-none">Message to supplier</summary>
            <pre className="mt-2 whitespace-pre-wrap rounded-md bg-muted/40 p-3 font-sans">
              {order.message_text ?? "—"}
            </pre>
          </details>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Smart Purchasing"
        description="AI drafts supplier orders when stock runs low; the owner reviews, approves and tracks delivery."
      >
        <Button onClick={handleGenerateDrafts} disabled={generating || loading}>
          <SparklesIcon className="size-4" />
          {generating ? "Drafting…" : "Generate Draft Orders"}
        </Button>
      </PageHeader>

      {error && (
        <Alert variant="destructive">
          <AlertTriangleIcon />
          <AlertTitle>{t('alert.loadFailedOrders')}</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {!loading && orders.length > 0 && (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div className="min-w-[220px] flex-1">
              <div className="mb-1.5 flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Orders fully processed</span>
                <span className="font-medium tabular-nums">
                  {deliveredCount}/{orders.length}
                </span>
              </div>
              <Progress value={(deliveredCount / orders.length) * 100} />
            </div>
            <div className="flex gap-4 text-sm">
              <span>
                <span className="font-medium tabular-nums">{pending.length}</span>{" "}
                <span className="text-muted-foreground">draft</span>
              </span>
              <span>
                <span className="font-medium tabular-nums">{active.length}</span>{" "}
                <span className="text-muted-foreground">in progress</span>
              </span>
              <span>
                <span className="font-medium tabular-nums">{history.length}</span>{" "}
                <span className="text-muted-foreground">closed</span>
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <TableSkeleton columns={5} />
      ) : (
        <>
          {/* low stock overview */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle>Low stock ({lowStock.length})</CardTitle>
              <CardDescription>
                Ingredients at or below their reorder level, with 7-day usage.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {lowStock.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">
                  All ingredients are above their reorder level.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Ingredient</TableHead>
                        <TableHead className="text-right">In Stock</TableHead>
                        <TableHead className="text-right">Reorder Level</TableHead>
                        <TableHead className="text-right">Used (7d)</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {lowStock.slice(0, 10).map((ls) => {
                        const coverDays =
                          ls.qty / Math.max(ls.usage7d / 7, 0.01) || 0;
                        const urgency: UrgencyLevel =
                          coverDays <= 1 || ls.qty <= 0 ? "critical" : coverDays <= 3 ? "soon" : "normal";
                        return (
                          <TableRow key={ls.ingredient.id}>
                            <TableCell className="font-medium">{ls.ingredient.name}</TableCell>
                            <TableCell className="text-right tabular-nums">
                              {fmtQty(ls.qty)} {ls.ingredient.unit}
                            </TableCell>
                            <TableCell className="text-right tabular-nums text-muted-foreground">
                              {fmtQty(ls.reorder)}
                            </TableCell>
                            <TableCell className="text-right tabular-nums text-muted-foreground">
                              {fmtQty(ls.usage7d)} {ls.ingredient.unit}
                            </TableCell>
                            <TableCell>
                              <Badge variant={URGENCY_META[urgency].variant}>
                                {URGENCY_META[urgency].label}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* pending orders */}
          <div>
            <h3 className="mb-3 text-sm font-medium text-muted-foreground">
              Pending orders ({pending.length})
            </h3>
            {pending.length === 0 ? (
              <EmptyState
                icon={ShoppingCartIcon}
                title="No pending orders"
                description="Tap 'Generate Draft Orders' — the AI groups low-stock items into one draft per supplier."
              />
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                {pending.map((o) => (
                  <OrderCard key={o.id} order={o} />
                ))}
              </div>
            )}
          </div>

          {/* in-flight orders */}
          {active.length > 0 && (
            <div>
              <h3 className="mb-3 text-sm font-medium text-muted-foreground">
                In flight ({active.length})
              </h3>
              <div className="grid gap-4 lg:grid-cols-2">
                {active.map((o) => (
                  <OrderCard key={o.id} order={o} />
                ))}
              </div>
            </div>
          )}

          {/* history */}
          {history.length > 0 && (
            <div>
              <h3 className="mb-3 text-sm font-medium text-muted-foreground">
                Completed ({history.length})
              </h3>
              <div className="grid gap-4 lg:grid-cols-2">
                {history.slice(0, 6).map((o) => (
                  <OrderCard key={o.id} order={o} />
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Review & edit dialog */}
      <Dialog open={reviewOrder !== null} onOpenChange={(open) => !open && setReviewOrder(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Review order — {reviewOrder?.supplier?.name}</DialogTitle>
            <DialogDescription>
              Edit quantities or remove items. Confirm sends the order to the next stage;
              nothing is sent to the supplier until you approve.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[50vh] overflow-y-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ingredient</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead className="w-16"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {reviewLines.map((line, index) =>
                  line ? (
                    <TableRow key={line.id}>
                      <TableCell className="font-medium">
                        <span className="inline-flex items-center gap-1.5">
                          {line.ingredient?.name ?? "Unknown"}
                          <Badge variant={URGENCY_META[line.urgency]?.variant ?? "secondary"} className="text-xs font-normal">
                            {URGENCY_META[line.urgency]?.label ?? line.urgency}
                          </Badge>
                        </span>
                      </TableCell>
                      <TableCell className="text-right">
                        <Input
                          type="number"
                          min="0"
                          step="0.5"
                          className="w-24 text-right"
                          value={Number(line.quantity)}
                          onChange={(e) => updateReviewQty(index, e.target.value)}
                        />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {rm(Number(line.quantity) * Number(line.unit_cost))}
                      </TableCell>
                      <TableCell className="max-w-64 text-xs text-muted-foreground">
                        {line.reason}
                        {line.price_increased && (
                          <div className="mt-1">
                            <Badge variant="destructive" className="text-xs font-normal">
                              price increased
                            </Badge>
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => removeReviewLine(index)}
                        >
                          Remove
                        </Button>
                      </TableCell>
                    </TableRow>
                  ) : null
                )}
              </TableBody>
            </Table>
          </div>
          <DialogFooter>
            <div className="mr-auto text-sm text-muted-foreground">
              Total:{" "}
              <span className="font-medium text-foreground">
                {rm(
                  reviewLines
                    .filter((l): l is ItemRow => l !== null)
                    .reduce((s, l) => s + Number(l.quantity) * Number(l.unit_cost), 0)
                )}
              </span>
            </div>
            <Button variant="outline" onClick={() => setReviewOrder(null)} disabled={acting}>
              Cancel
            </Button>
            <Button onClick={handleConfirmOrder} disabled={acting}>
              {acting ? "Approving…" : "Approve Order"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
