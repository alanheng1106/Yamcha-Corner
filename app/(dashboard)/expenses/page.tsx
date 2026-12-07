"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangleIcon,
  BanknoteIcon,
  CarrotIcon,
  CircleDollarSignIcon,
  HashIcon,
  HomeIcon,
  MegaphoneIcon,
  PackageIcon,
  PlugZapIcon,
  PlusIcon,
  RefreshCwIcon,
  RepeatIcon,
  TrendingDownIcon,
  TrendingUpIcon,
  TruckIcon,
  WalletIcon,
} from 'lucide-react'
import { createClient } from "@/lib/supabase/client";
import type { Database } from "@/lib/supabase/database.types";
import { Cell, Pie, PieChart as RechartsPieChart } from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { DailyAreaChart } from "@/components/bi/daily-area-chart";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { TableSkeleton } from "@/components/table-skeleton";
import { SortableTableHead, sortRows } from "@/components/sortable-table-head";
import { DatePicker } from "@/components/date-picker";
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
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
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
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useLanguage } from '@/components/i18n/language-provider'

type ExpenseRow = {
  id: string;
  category: Database["public"]["Tables"]["expenses"]["Row"]["category"];
  amount: number;
  expense_date: string;
  description: string | null;
  data_source: string;
  recurring_id: string | null;
};

type RecurringRow = {
  id: string;
  category: Database["public"]["Tables"]["recurring_expenses"]["Row"]["category"];
  amount: number;
  description: string | null;
  day_of_month: number;
  is_active: boolean;
  last_generated_month: string | null;
};

type RecurringDialog = { mode: "create" } | { mode: "edit"; row: RecurringRow };

type SupabaseClient = ReturnType<typeof createClient>;

// 'ingredients' is intentionally excluded from the selectable options:
// ingredient cost is already counted as COGS in the profit calculation,
// so offering it here would double-count. Rows with that category are
// still displayed fine.
const CATEGORY_OPTIONS = [
  { value: "rent", label: "Rent" },
  { value: "salary", label: "Salary" },
  { value: "utilities", label: "Utilities" },
  { value: "marketing", label: "Marketing" },
  { value: "other", label: "Other" },
] as const;

type SelectableCategory = (typeof CATEGORY_OPTIONS)[number]["value"];

const CATEGORY_LABEL: Record<string, string> = {
  rent: "Rent",
  salary: "Salary",
  utilities: "Utilities",
  ingredients: "Ingredients",
  marketing: "Marketing",
  other: "Other",
};

const CATEGORY_BADGE: Record<string, string> = {
  rent: "bg-purple-100 text-purple-800",
  salary: "bg-blue-100 text-blue-800",
  utilities: "bg-amber-100 text-amber-800",
  ingredients: "bg-orange-100 text-orange-800",
  marketing: "bg-pink-100 text-pink-800",
  other: "bg-zinc-100 text-zinc-800",
};

// Chart colors per category (tailwind palette hexes; recharts needs
// concrete colors, not var() classes like the bar version used).
const CATEGORY_COLORS: Record<string, string> = {
  rent: "#a855f7",
  salary: "#3b82f6",
  utilities: "#f59e0b",
  ingredients: "#f97316",
  marketing: "#ec4899",
  other: "#71717a",
};

// One icon per category, shown in badges, the pie legend, and the
// ingredient supplier rows.
const CATEGORY_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  rent: HomeIcon,
  salary: BanknoteIcon,
  utilities: PlugZapIcon,
  ingredients: CarrotIcon,
  marketing: MegaphoneIcon,
  other: PackageIcon,
};

function CategoryIcon({ category, className }: { category: string; className?: string }) {
  const Icon = CATEGORY_ICONS[category] ?? PackageIcon;
  return <Icon className={className} />;
}

// "Ingredient purchase from X Sdn Bhd" -> "X Sdn Bhd"
function supplierFromDescription(description: string | null): string {
  if (!description) return "Unknown supplier";
  // stop at the ":" before the item detail, e.g.
  // "Ingredient purchase from X Sdn Bhd: Mutton (6.7 kg)" -> "X Sdn Bhd"
  const match = description.match(/from\s+([^:]+?)(?::|$)/);
  return match ? match[1].trim() : description;
}

// "Ingredient purchase from X Sdn Bhd: Mutton (6.7 kg)" ->
// { ingredient: "Mutton", quantity: 6.7, unit: "kg" }; unparseable
// descriptions fall back to the whole text as the ingredient
function purchaseDetailFromDescription(description: string | null): {
  ingredient: string;
  quantity: number | null;
  unit: string;
} {
  if (!description) return { ingredient: "Unknown item", quantity: null, unit: "" };
  const match = description.match(/:\s*(.+?)\s*\((\d+(?:\.\d+)?)\s+([a-zA-Z]+)\)\s*$/);
  if (!match) {
    const bare = description.match(/:\s*(.+)$/);
    return bare
      ? { ingredient: bare[1].trim(), quantity: null, unit: "" }
      : { ingredient: description, quantity: null, unit: "" };
  }
  return { ingredient: match[1], quantity: Number(match[2]), unit: match[3] };
}

// Supplier logos (public/suppliers/*.png); keyword match on the supplier
// name falls back to the generic truck icon when no logo matches.
const SUPPLIER_LOGOS: { keyword: RegExp; src: string }[] = [
  { keyword: /fresh farm|poultry/i, src: "/suppliers/farm-fresh.png" },
  { keyword: /spice|flour/i, src: "/suppliers/flour-spice.png" },
  { keyword: /cold storage|beef|fish/i, src: "/suppliers/cold-storage.png" },
  { keyword: /green valley|veg/i, src: "/suppliers/green-valley.png" },
  { keyword: /fast food|pack/i, src: "/suppliers/fast-food-pack.png" },
  { keyword: /mamak|beverage/i, src: "/suppliers/mamak-beverages.png" },
];

function SupplierLogo({ supplier }: { supplier: string }) {
  const logo = SUPPLIER_LOGOS.find((l) => l.keyword.test(supplier));
  if (!logo) {
    return (
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300">
        <TruckIcon className="size-4" />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static local PNG, Image would need width/height for every logo
    <img
      src={logo.src}
      alt={`${supplier} logo`}
      className="size-9 shrink-0 rounded-md bg-white object-contain ring-1 ring-foreground/10"
    />
  );
}

function monthStart(year: number, monthIndex: number): string {
  return [year, String(monthIndex + 1).padStart(2, "0"), "01"].join("-");
}

function addMonthsISO(iso: string, months: number): string {
  const d = new Date(
    Number(iso.slice(0, 4)),
    Number(iso.slice(5, 7)) - 1 + months,
    1
  );
  return monthStart(d.getFullYear(), d.getMonth());
}

function formatRM(amount: number): string {
  return `RM ${amount.toFixed(2)}`;
}

type FetchedData = {
  role: "owner" | "staff" | "judge" | null;
  expenses: ExpenseRow[];
  recurring: RecurringRow[];
  expensesError: string | null;
  profileError: string | null;
  recurringError: { code: string; message: string } | null;
};

type FetchedSetters = {
  setRole: (role: "owner" | "staff" | "judge") => void;
  setRecords: (rows: ExpenseRow[]) => void;
  setRecurring: (rows: RecurringRow[]) => void;
  setError: (message: string | null) => void;
  setLoading: (loading: boolean) => void;
};

// Module-level so the set-state-in-effect lint rule cannot trace setState
// calls synchronously from the mount effect (all writes happen post-await
// inside the .then continuation of this promise).
function applyFetchedData(setters: FetchedSetters, data: FetchedData): void {
  if (data.role) setters.setRole(data.role);
  setters.setError(data.expensesError ?? data.profileError);
  setters.setRecords(data.expenses);
  // 42P01 = migration not applied yet (table missing); show the rest of
  // the page without the recurring section instead of erroring out.
  if (data.recurringError && data.recurringError.code !== "42P01")
    toast.error("Could not load recurring templates", {
      description: data.recurringError.message,
    });
  else if (!data.recurringError) setters.setRecurring(data.recurring);
  setters.setLoading(false);
}

async function loadExpensesData(): Promise<FetchedData> {
  const client = createClient();
  const [
    {
      data: { user },
    },
    { data: expData, error: expError },
    { data: recData, error: recError },
  ] = await Promise.all([
    client.auth.getUser(),
    client
      .from("expenses")
      .select("id, category, amount, expense_date, description, data_source, recurring_id")
      .order("expense_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500),
    client.from("recurring_expenses").select("*").order("created_at"),
  ]);

  let role: "owner" | "staff" | "judge" | null = null;
  let profileError: string | null = null;
  if (user) {
    const { data: profile, error: profErr } = await client
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    if (profErr) profileError = profErr.message;
    else role = profile?.role ?? "staff";
  }

  return {
    role,
    expenses: (expData ?? []) as ExpenseRow[],
    recurring: (recData ?? []) as RecurringRow[],
    expensesError: expError?.message ?? null,
    profileError,
    recurringError: recError ? { code: recError.code, message: recError.message } : null,
  };
}

export default function ExpensesPage() {
  const { t } = useLanguage()
  const [role, setRole] = useState<"owner" | "staff" | "judge" | null>(null);
  const [records, setRecords] = useState<ExpenseRow[]>([]);
  const [recurring, setRecurring] = useState<RecurringRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // filters (default: current calendar month)
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [fromDate, setFromDate] = useState<string>(() =>
    monthStart(new Date().getFullYear(), new Date().getMonth())
  );
  const [toDate, setToDate] = useState<string | null>(null);

  const [page, setPage] = useState(1);
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  // add / edit expense dialog
  const [expenseDialog, setExpenseDialog] = useState<ExpenseRow | "new" | null>(null);
  const [formCategory, setFormCategory] = useState<SelectableCategory>("rent");
  const [formAmount, setFormAmount] = useState("");
  const [formDate, setFormDate] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [saving, setSaving] = useState(false);

  // recurring template dialog
  const [recurringDialog, setRecurringDialog] = useState<RecurringDialog | null>(null);

  // supplier purchase detail dialog (Ingredient Purchases section)
  const [supplierDetail, setSupplierDetail] = useState<{
    supplier: string;
    amount: number;
    count: number;
    purchases: ExpenseRow[];
    ingredientCount?: number;
  } | null>(null);
  // date range filter inside the supplier purchase dialog; null = no
  // bound. Reset whenever a different supplier opens.
  const [dialogFrom, setDialogFrom] = useState<string | null>(null);
  const [dialogTo, setDialogTo] = useState<string | null>(null);
  const [rCategory, setRCategory] = useState<SelectableCategory>("rent");
  const [rAmount, setRAmount] = useState("");
  const [rDay, setRDay] = useState("1");
  const [rDescription, setRDescription] = useState("");
  const [rSaving, setRSaving] = useState(false);
  const [generating, setGenerating] = useState(false);

  const isOwner = role === "owner";

  const setters = useMemo<FetchedSetters>(
    () => ({
      setRole,
      setRecords,
      setRecurring,
      setError,
      setLoading,
    }),
    []
  );

  const fetchData = useCallback(() => {
    return loadExpensesData()
      .then((data) => applyFetchedData(setters, data))
      .catch(() => setters.setError("Unexpected error while loading expenses."));
  }, [setters]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  // ---- filtering, sorting, pagination ----

  // ingredient purchases have their own supplier-categorised section, so
  // the main table covers operating expenses only
  const filtered = useMemo(() => {
    return records
      .filter((r) => r.category !== "ingredients")
      .filter((r) => {
        if (categoryFilter !== "all" && r.category !== categoryFilter) return false;
        if (fromDate && r.expense_date < fromDate) return false;
        if (toDate && r.expense_date > toDate) return false;
        return true;
      });
  }, [records, categoryFilter, fromDate, toDate]);

  const sorted = useMemo(() => {
    if (!sortColumn) return filtered;
    return sortRows(filtered as unknown as Record<string, unknown>[], sortColumn, sortDirection) as unknown as ExpenseRow[];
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
  const paged = sorted.slice((safePage - 1) * ROWS_PER_PAGE, safePage * ROWS_PER_PAGE);

  // ---- statistics (driven by the active date range filter) ----

  const stats = useMemo(() => {
    // scope stats to the date range filter only (not the category filter),
    // so the category breakdown below reflects a single date range view
    const inRange = records.filter((r) => {
      if (fromDate && r.expense_date < fromDate) return false;
      if (toDate && r.expense_date > toDate) return false;
      return true;
    });

    // ingredient purchases live in their own section (supplier breakdown),
    // so the cards / pie / trend cover operating expenses only
    const operating = inRange.filter((r) => r.category !== "ingredients");
    const ingredientRows = inRange.filter((r) => r.category === "ingredients");

    // previous calendar month (or the month before the custom range's start)
    const rangeStart = fromDate ?? monthStart(new Date().getFullYear(), new Date().getMonth());
    const prevFrom = addMonthsISO(rangeStart, -1);
    const prevTo = toDate ? fromDate ?? addMonthsISO(rangeStart, -1) : null;
    const prevRecords = records.filter((r) => {
      if (r.expense_date < prevFrom) return false;
      if (prevTo && r.expense_date > prevTo) return false;
      if (!prevTo) {
        // month-bucketed when no explicit end: same calendar month as prevFrom
        const next = addMonthsISO(prevFrom, 1);
        if (r.expense_date >= next) return false;
      }
      return r.category !== "ingredients";
    });

    const total = operating.reduce((sum, r) => sum + Number(r.amount), 0);
    const ingredientTotal = ingredientRows.reduce((sum, r) => sum + Number(r.amount), 0);
    const prevTotal = prevRecords.reduce((sum, r) => sum + Number(r.amount), 0);
    const change =
      prevTotal === 0 ? null : ((total - prevTotal) / prevTotal) * 100;

    const byCategory = new Map<string, number>();
    for (const r of operating) {
      byCategory.set(r.category, (byCategory.get(r.category) ?? 0) + Number(r.amount));
    }
    const breakdown = [...byCategory.entries()]
      .map(([category, amount]) => ({
        category,
        amount,
        share: total > 0 ? (amount / total) * 100 : 0,
      }))
      .sort((a, b) => b.amount - a.amount);
    const topCategory = breakdown[0] ?? null;

    // ingredient purchases grouped by supplier (description carries the
    // supplier name: "Ingredient purchase from X Sdn Bhd"); keep each
    // purchase row for the supplier detail dialog, plus per-tile quantity
    // summaries parsed from the descriptions
    const bySupplier = new Map<
      string,
      {
        amount: number;
        count: number;
        purchases: ExpenseRow[];
        // unit -> total quantity bought in that unit (kg, L, pc...)
        distinctIngredients: Set<string>;
      }
    >();
    for (const r of ingredientRows) {
      const supplier = supplierFromDescription(r.description);
      const entry =
        bySupplier.get(supplier) ?? {
          amount: 0,
          count: 0,
          purchases: [],
          distinctIngredients: new Set<string>(),
        };
      entry.amount += Number(r.amount);
      entry.count += 1;
      entry.purchases.push(r);
      entry.distinctIngredients.add(
        purchaseDetailFromDescription(r.description).ingredient
      );
      bySupplier.set(supplier, entry);
    }
    const suppliers = [...bySupplier.entries()]
      .map(([supplier, v]) => ({
        supplier,
        amount: v.amount,
        count: v.count,
        purchases: v.purchases,
        ingredientCount: v.distinctIngredients.size,
      }))
      .sort((a, b) => b.amount - a.amount);

    // daily bars for a rolling 30-day window ending today: the chart next
    // to the pie always shows the last 30 days, regardless of the filters
    const cutoff = new Date();
    cutoff.setHours(0, 0, 0, 0);
    cutoff.setDate(cutoff.getDate() - 29);
    const cutoffISO = monthStart(cutoff.getFullYear(), cutoff.getMonth()).slice(0, 8) +
      String(cutoff.getDate()).padStart(2, "0");
    const byDay30 = new Map<string, number>();
    for (const r of records) {
      if (r.expense_date < cutoffISO) continue;
      byDay30.set(r.expense_date, (byDay30.get(r.expense_date) ?? 0) + Number(r.amount));
    }
    const dailyBars = [...byDay30.entries()]
      .map(([day, amount]) => ({ label: day.slice(5), value: amount }))
      .sort((a, b) => a.label.localeCompare(b.label));

    return {
      inRange,
      operating,
      ingredientRows,
      ingredientTotal,
      suppliers,
      total,
      change,
      count: operating.length,
      topCategory,
      breakdown,
      dailyBars,
    };
  }, [records, fromDate, toDate]);

  // ---- recurring generation (owner) ----

  async function generateRecurring(branchId: string | undefined, manual = false): Promise<number> {
    const client = createClient();
    const { data, error: rpcError } = await client.rpc("generate_recurring_expenses", {
      p_branch_id: branchId,
    });
    if (rpcError) {
      if (manual) {
        toast.error("Could not generate recurring expenses", { description: rpcError.message });
      }
      return 0;
    }
    const created = Number(data ?? 0);
    if (manual) {
      toast.success(
        created > 0
          ? `Generated ${created} recurring expense${created === 1 ? "" : "s"}`
          : "No pending recurring expenses to generate"
      );
    }
    return created;
  }

  async function getBranchId(client: SupabaseClient): Promise<string> {
    const { data } = await client.from("branches").select("id").limit(1).maybeSingle();
    if (!data) throw new Error("No branch found. Run the seed script first.");
    return data.id;
  }

  // owners auto-generate on page load
  const didAutoGenerate = useRef(false);
  useEffect(() => {
    if (!isOwner || loading || didAutoGenerate.current) return;
    didAutoGenerate.current = true;
    generateRecurring(undefined)
      .then((created) => {
        if (created > 0) {
          toast.success(`Generated ${created} recurring expense${created === 1 ? "" : "s"}`);
          void fetchData();
        }
      })
      .catch(() => {});
  }, [isOwner, loading, fetchData]);

  // ---- expense dialog handlers ----

  function openExpenseDialog(row: ExpenseRow | "new") {
    setExpenseDialog(row);
    if (row === "new") {
      const now = new Date();
      const tz = now.getTimezoneOffset() * 60000;
      setFormCategory("rent");
      setFormAmount("");
      setFormDate(new Date(now.getTime() - tz).toISOString().slice(0, 10));
      setFormDescription("");
    } else {
      setFormCategory(
        (CATEGORY_OPTIONS.find((c) => c.value === row.category)?.value ?? "other") as SelectableCategory
      );
      setFormAmount(String(Number(row.amount)));
      setFormDate(row.expense_date);
      setFormDescription(row.description ?? "");
    }
  }

  async function handleSaveExpense() {
    const amount = Number(formAmount);
    if (!formAmount || Number.isNaN(amount) || amount <= 0) {
      toast.error("Amount must be a number greater than 0.");
      return;
    }
    if (!formDate) {
      toast.error("Please pick a date.");
      return;
    }

    setSaving(true);
    try {
      const client = createClient();
      const branchId = await getBranchId(client);
      const payload = {
        category: formCategory,
        amount,
        expense_date: formDate,
        description: formDescription.trim() || null,
        data_source: "real" as const,
        branch_id: branchId,
      };
      const isNew = expenseDialog === "new";
      const { error: saveError } = isNew
        ? await client.from("expenses").insert(payload)
        : await client
            .from("expenses")
            .update(payload)
            .eq("id", (expenseDialog as ExpenseRow).id);

      if (saveError) {
        toast.error("Could not save expense", { description: saveError.message });
        return;
      }
      toast.success(isNew ? "Expense added" : "Expense updated");
      setExpenseDialog(null);
      void fetchData();
    } catch (err) {
      toast.error("Could not save expense", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteExpense(row: ExpenseRow) {
    setSaving(true);
    try {
      const client = createClient();
      const { error: deleteError } = await client.from("expenses").delete().eq("id", row.id);
      if (deleteError) {
        toast.error("Could not delete expense", { description: deleteError.message });
        return;
      }
      toast.success("Expense deleted");
      void fetchData();
    } finally {
      setSaving(false);
    }
  }

  // ---- recurring dialog handlers ----

  function openRecurringDialog(dialog: RecurringDialog) {
    setRecurringDialog(dialog);
    if (dialog.mode === "edit") {
      setRCategory(
        (CATEGORY_OPTIONS.find((c) => c.value === dialog.row.category)?.value ?? "other") as SelectableCategory
      );
      setRAmount(String(Number(dialog.row.amount)));
      setRDay(String(dialog.row.day_of_month));
      setRDescription(dialog.row.description ?? "");
    } else {
      setRCategory("rent");
      setRAmount("");
      setRDay("1");
      setRDescription("");
    }
  }

  async function handleSaveRecurring() {
    const amount = Number(rAmount);
    if (!rAmount || Number.isNaN(amount) || amount <= 0) {
      toast.error("Amount must be a number greater than 0.");
      return;
    }
    const day = Number(rDay);
    if (!rDay || Number.isNaN(day) || day < 1 || day > 28 || !Number.isInteger(day)) {
      toast.error("Day of month must be a whole number between 1 and 28.");
      return;
    }

    setRSaving(true);
    try {
      const client = createClient();
      const branchId = await getBranchId(client);
      const isCreate = recurringDialog?.mode === "create";
      const { error: saveError } = isCreate
        ? await client.from("recurring_expenses").insert({
            branch_id: branchId,
            category: rCategory,
            amount,
            day_of_month: day,
            description: rDescription.trim() || null,
            is_active: true,
          })
        : await client
            .from("recurring_expenses")
            .update({
              category: rCategory,
              amount,
              day_of_month: day,
              description: rDescription.trim() || null,
            })
            .eq("id", (recurringDialog as { mode: "edit"; row: RecurringRow }).row.id);

      if (saveError) {
        toast.error("Could not save template", { description: saveError.message });
        return;
      }
      toast.success(isCreate ? "Recurring template created" : "Recurring template updated");
      setRecurringDialog(null);
      void fetchData();
    } catch (err) {
      toast.error("Could not save template", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setRSaving(false);
    }
  }

  async function handleToggleRecurring(row: RecurringRow) {
    const client = createClient();
    const { error: updateError } = await client
      .from("recurring_expenses")
      .update({ is_active: !row.is_active })
      .eq("id", row.id);
    if (updateError) {
      toast.error("Could not update template", { description: updateError.message });
      return;
    }
    toast.success(row.is_active ? "Template paused" : "Template resumed");
    void fetchData();
  }

  async function handleDeleteRecurring(row: RecurringRow) {
    const client = createClient();
    const { error: deleteError } = await client
      .from("recurring_expenses")
      .delete()
      .eq("id", row.id);
    if (deleteError) {
      toast.error("Could not delete template", { description: deleteError.message });
      return;
    }
    toast.success("Template deleted");
    void fetchData();
  }

  // ---- render ----

  const changeEl = stats.change === null ? "—" : `${stats.change >= 0 ? "+" : ""}${stats.change.toFixed(1)}%`;
  const changeIcon =
    stats.change === null ? null : stats.change >= 0 ? (
      <TrendingUpIcon className="size-4" />
    ) : (
      <TrendingDownIcon className="size-4" />
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Expenses"
        description="Track operating expenses, ingredient purchases, and monthly recurring costs."
      >
        {isOwner && (
          <Button onClick={() => openExpenseDialog("new")}>
            <PlusIcon data-icon="icon" />
            Add Expense
          </Button>
        )}
      </PageHeader>

      {error && (
        <Alert variant="destructive">
          <AlertTriangleIcon />
          <AlertTitle>{t('alert.loadFailedExpenses')}</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <Select value={categoryFilter} onValueChange={(v) => setCategoryFilter(v ?? "all")}>
          <SelectTrigger className="w-[170px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            <SelectItem value="ingredients">Ingredients (COGS)</SelectItem>
            {CATEGORY_OPTIONS.map((c) => (
              <SelectItem key={c.value} value={c.value}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">From</span>
          <DatePicker
            value={fromDate}
            onChange={(v) => setFromDate(v ?? "")}
            aria-label="From date"
            className="w-[150px]"
          />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">To</span>
          <DatePicker
            value={toDate}
            onChange={(v) => setToDate(v)}
            aria-label="To date"
            className="w-[150px]"
          />
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            const now = new Date();
            setCategoryFilter("all");
            setFromDate(monthStart(now.getFullYear(), now.getMonth()));
            setToDate(null);
          }}
        >
          This month
        </Button>
      </div>

      {/* Statistics cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard title="Total Expenses" icon={CircleDollarSignIcon} loading={loading}>
          {formatRM(stats.total)}
        </StatCard>
        <StatCard title="Change vs previous month" icon={TrendingUpIcon} loading={loading}>
          <span className="inline-flex items-center gap-1">
            {changeIcon}
            {changeEl}
          </span>
        </StatCard>
        <StatCard title="Records" icon={HashIcon} loading={loading}>
          {stats.count}
        </StatCard>
        <StatCard title="Top Category" icon={WalletIcon} loading={loading}>
          {stats.topCategory
            ? `${CATEGORY_LABEL[stats.topCategory.category] ?? stats.topCategory.category} · ${formatRM(stats.topCategory.amount)}`
            : "—"}
        </StatCard>
      </div>

      {/* Category pie chart + daily trend (same date range filter) */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Breakdown by Category</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-52 w-full" />
            ) : stats.breakdown.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No expenses in the selected range.
              </p>
            ) : (
              <PieBreakdown breakdown={stats.breakdown} total={stats.total} />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Daily Expenses (Last 30 Days)</CardTitle>
            <CardDescription>Operating + ingredient purchases, per day</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-52 w-full" />
            ) : stats.dailyBars.length < 2 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Not enough days with expenses in the last 30 days to chart.
              </p>
            ) : (
              <DailyAreaChart
                points={stats.dailyBars}
                valueLabel="Expenses"
                currency
                height={340}
              />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Table */}
      {loading ? (
        <TableSkeleton columns={5} />
      ) : records.length === 0 ? (
        <EmptyState
          icon={WalletIcon}
          title="No expenses yet"
          description={isOwner ? "Add your first expense with the button above." : "Expenses recorded by owners will appear here."}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={WalletIcon}
          title="No matching records"
          description="Try a different category or date range."
        />
      ) : (
        <div className="space-y-2">
          <div className="overflow-hidden rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <SortableTableHead column="expense_date" label="Date" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTableHead column="category" label="Category" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
                  <TableHead>Description</TableHead>
                  <SortableTableHead column="amount" label="Amount (RM)" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} align="right" />
                  {isOwner && <TableHead className="w-12" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {paged.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap">{r.expense_date}</TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1.5">
                        <Badge className={CATEGORY_BADGE[r.category] ?? "bg-zinc-100 text-zinc-800"}>
                          <CategoryIcon category={r.category} className="size-3" />
                          {CATEGORY_LABEL[r.category] ?? r.category}
                        </Badge>
                        {r.recurring_id && (
                          <span
                            className="inline-flex items-center gap-0.5 text-xs text-muted-foreground"
                            title="Generated from a recurring template"
                          >
                            <RepeatIcon className="size-3" />
                            Recurring
                          </span>
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-[260px] truncate">{r.description ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatRM(Number(r.amount))}
                    </TableCell>
                    {isOwner && (
                      <TableCell>
                        <RowActions
                          label={`Expense ${formatRM(Number(r.amount))}`}
                          actions={[
                            { label: "Edit", onSelect: () => openExpenseDialog(r) },
                            {
                              label: "Delete",
                              destructive: true,
                              onSelect: () => void handleDeleteExpense(r),
                            },
                          ]}
                        />
                      </TableCell>
                    )}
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

      {/* Ingredient purchases, separated from operating expenses and
          grouped by supplier (they are COGS, not operating costs) */}
      {!loading && stats.ingredientRows.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CarrotIcon className="size-4 text-orange-500" />
              Ingredient Purchases
              <Badge variant="outline" className="ml-1">
                COGS
              </Badge>
            </CardTitle>
            <CardDescription>
              {stats.ingredientRows.length} purchases from {stats.suppliers.length} suppliers
              in the selected range — ingredient cost is counted as COGS in the profit
              calculation, so it is kept out of the operating expenses above.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {stats.suppliers.map((s) => (
                <Button
                  key={s.supplier}
                  variant="outline"
                  className="h-auto flex-col items-start gap-1 rounded-lg bg-muted/20 px-3 py-2.5 text-left"
                  onClick={() => {
                    setDialogFrom(null);
                    setDialogTo(null);
                    setSupplierDetail(s);
                  }}
                  title={`Show all ${s.count} purchases from ${s.supplier}`}
                >
                  <div className="flex w-full min-w-0 items-center gap-2.5">
                    <SupplierLogo supplier={s.supplier} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{s.supplier}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {s.count} purchase{s.count === 1 ? "" : "s"} ·{" "}
                        {s.ingredientCount} ingredient{s.ingredientCount === 1 ? "" : "s"} · click
                        for details
                      </p>
                    </div>
                  </div>
                  <p className="w-full text-right text-sm font-medium tabular-nums text-orange-600 dark:text-orange-400">
                    {formatRM(s.amount)}
                  </p>
                </Button>
              ))}
            </div>
            <div className="mt-3 flex items-center justify-end gap-2 border-t pt-3 text-sm">
              <span className="text-muted-foreground">Total ingredient cost</span>
              <span className="font-semibold tabular-nums text-orange-600 dark:text-orange-400">
                {formatRM(stats.ingredientTotal)}
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Recurring templates (owner only) */}
      {isOwner && (
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-0">
            <div>
              <CardTitle className="flex items-center gap-2">
                <RepeatIcon className="size-4 text-muted-foreground" />
                Recurring Expenses
              </CardTitle>
              <CardDescription className="mt-1 text-sm text-muted-foreground">
                Monthly templates (rent, salary...). Rows are generated automatically when you open
                this page; day of month is capped at 28 so every month is valid.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={generating}
                onClick={async () => {
                  setGenerating(true);
                  try {
                    const created = await generateRecurring(undefined, true);
                    if (created > 0) void fetchData();
                  } finally {
                    setGenerating(false);
                  }
                }}
              >
                <RefreshCwIcon data-icon="icon" />
                {generating ? "Generating..." : "Generate now"}
              </Button>
              <Button size="sm" onClick={() => openRecurringDialog({ mode: "create" })}>
                <PlusIcon data-icon="icon" />
                New Template
              </Button>
            </div>
          </CardHeader>
          <CardContent className="mt-4">
            {loading ? (
              <div className="space-y-2">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : recurring.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No recurring templates yet. Create one for fixed monthly costs like rent or salary.
              </p>
            ) : (
              <div className="overflow-hidden rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Category</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead className="text-right">Amount (RM)</TableHead>
                      <TableHead className="text-right">Day of Month</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Last Generated</TableHead>
                      <TableHead className="w-12" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recurring.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell>
                          <Badge className={CATEGORY_BADGE[r.category] ?? "bg-zinc-100 text-zinc-800"}>
                            <CategoryIcon category={r.category} className="size-3" />
                            {CATEGORY_LABEL[r.category] ?? r.category}
                          </Badge>
                        </TableCell>
                        <TableCell className="max-w-[220px] truncate">{r.description ?? "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatRM(Number(r.amount))}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.day_of_month}</TableCell>
                        <TableCell>
                          <Badge variant={r.is_active ? "secondary" : "outline"}>
                            {r.is_active ? "Active" : "Paused"}
                          </Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {r.last_generated_month ? `${r.last_generated_month.slice(0, 7)} month` : "Never"}
                        </TableCell>
                        <TableCell>
                          <RowActions
                            label={`Template ${CATEGORY_LABEL[r.category] ?? r.category}`}
                            actions={[
                              { label: "Edit", onSelect: () => openRecurringDialog({ mode: "edit", row: r }) },
                              {
                                label: r.is_active ? "Pause" : "Resume",
                                onSelect: () => void handleToggleRecurring(r),
                              },
                              {
                                label: "Delete",
                                destructive: true,
                                onSelect: () => void handleDeleteRecurring(r),
                              },
                            ]}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Add / edit expense dialog */}
      <Dialog open={expenseDialog !== null} onOpenChange={(open) => !open && setExpenseDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{expenseDialog === "new" ? "Add Expense" : "Edit Expense"}</DialogTitle>
            <DialogDescription>
              Ingredient purchases are already counted as COGS in the profit calculation, so
              the ingredients category is not offered here.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="expense-category">Category</Label>
              <Select value={formCategory} onValueChange={(v) => setFormCategory(v as SelectableCategory)}>
                <SelectTrigger className="w-full" id="expense-category">
                  <SelectValue placeholder="Select category" />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORY_OPTIONS.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="expense-amount">Amount (RM)</Label>
              <Input
                id="expense-amount"
                type="number"
                min="0.01"
                step="0.01"
                placeholder="e.g. 250.00"
                value={formAmount}
                onChange={(e) => setFormAmount(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Date</Label>
              <DatePicker
                value={formDate}
                onChange={(v) => setFormDate(v ?? "")}
                aria-label="Expense date"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="expense-description">Description (optional)</Label>
              <Input
                id="expense-description"
                placeholder="e.g. Monthly electricity bill"
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setExpenseDialog(null)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={handleSaveExpense} disabled={saving}>
              {saving ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Recurring template dialog */}
      <Dialog open={recurringDialog !== null} onOpenChange={(open) => !open && setRecurringDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {recurringDialog?.mode === "create" ? "New Recurring Expense" : "Edit Recurring Expense"}
            </DialogTitle>
            <DialogDescription>
              An expense row (marked as recurring) is generated for every month from creation up to
              the current month that has not been generated yet.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="recurring-category">Category</Label>
              <Select value={rCategory} onValueChange={(v) => setRCategory(v as SelectableCategory)}>
                <SelectTrigger className="w-full" id="recurring-category">
                  <SelectValue placeholder="Select category" />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORY_OPTIONS.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="recurring-amount">Amount (RM)</Label>
                <Input
                  id="recurring-amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  placeholder="e.g. 1800.00"
                  value={rAmount}
                  onChange={(e) => setRAmount(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="recurring-day">Day of month (1-28)</Label>
                <Input
                  id="recurring-day"
                  type="number"
                  min="1"
                  max="28"
                  step="1"
                  placeholder="e.g. 1"
                  value={rDay}
                  onChange={(e) => setRDay(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="recurring-description">Description (optional)</Label>
              <Input
                id="recurring-description"
                placeholder="e.g. Monthly rent"
                value={rDescription}
                onChange={(e) => setRDescription(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRecurringDialog(null)} disabled={rSaving}>
              Cancel
            </Button>
            <Button onClick={handleSaveRecurring} disabled={rSaving}>
              {rSaving ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Supplier purchase detail dialog (Ingredient Purchases section) */}
      <Dialog open={supplierDetail !== null} onOpenChange={(open) => !open && setSupplierDetail(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {supplierDetail && <SupplierLogo supplier={supplierDetail.supplier} />}
              {supplierDetail?.supplier}
            </DialogTitle>
            <DialogDescription>
              {supplierDetail?.count} purchase{supplierDetail?.count === 1 ? "" : "s"} ·{" "}
              {formatRM(supplierDetail?.amount ?? 0)} total in the selected range
            </DialogDescription>
          </DialogHeader>
          {supplierDetail && supplierDetail.purchases.length > 0 ? (() => {
            // live date range filter: From/To narrow the list, and the
            // count / average / total recompute over what's shown
            const filtered = supplierDetail.purchases.filter((p) => {
              if (dialogFrom && p.expense_date < dialogFrom) return false;
              if (dialogTo && p.expense_date > dialogTo) return false;
              return true;
            });
            const filteredTotal = filtered.reduce((sum, p) => sum + Number(p.amount), 0);
            return (
              <>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">From</Label>
                    <DatePicker
                      value={dialogFrom}
                      onChange={(v) => setDialogFrom(v)}
                      aria-label="Filter purchases from date"
                      className="w-[150px]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">To</Label>
                    <DatePicker
                      value={dialogTo}
                      onChange={(v) => setDialogTo(v)}
                      aria-label="Filter purchases to date"
                      className="w-[150px]"
                    />
                  </div>
                  {(dialogFrom || dialogTo) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setDialogFrom(null);
                        setDialogTo(null);
                      }}
                    >
                      Clear
                    </Button>
                  )}
                  <span className="ml-auto text-xs text-muted-foreground">
                    {filtered.length} of {supplierDetail.purchases.length} purchases
                  </span>
                </div>
                {filtered.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    No purchases between the selected dates.
                  </p>
                ) : (
                  <div className="max-h-[60vh] overflow-y-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Date</TableHead>
                          <TableHead>Ingredient</TableHead>
                          <TableHead className="text-right">Qty</TableHead>
                          <TableHead>Unit</TableHead>
                          <TableHead className="text-right">Amount (RM)</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {[...filtered]
                          .sort((a, b) => b.expense_date.localeCompare(a.expense_date))
                          .map((p) => {
                            const detail = purchaseDetailFromDescription(p.description);
                            return (
                              <TableRow key={p.id}>
                                <TableCell className="whitespace-nowrap">{p.expense_date}</TableCell>
                                <TableCell className="font-medium">{detail.ingredient}</TableCell>
                                <TableCell className="text-right tabular-nums">
                                  {detail.quantity != null ? detail.quantity.toFixed(1) : "—"}
                                </TableCell>
                                <TableCell>{detail.unit || "—"}</TableCell>
                                <TableCell className="text-right tabular-nums">
                                  {formatRM(Number(p.amount))}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                      </TableBody>
                    </Table>
                    <div className="flex items-center justify-between border-t bg-muted/50 px-3 py-2 text-sm">
                      <span className="text-muted-foreground">
                        {filtered.length} purchase{filtered.length === 1 ? "" : "s"} ·
                        average {formatRM(filteredTotal / filtered.length)}
                      </span>
                      <span className="font-semibold tabular-nums text-orange-600 dark:text-orange-400">
                        Total {formatRM(filteredTotal)}
                      </span>
                    </div>
                  </div>
                )}
              </>
            );
          })() : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No purchases recorded for this supplier.
            </p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Pie chart over the shadcn chart component (Recharts): one slice per
// category, colors matching the category badges, legend + hover tooltip
// showing RM amount and % share.
// Pie chart designed after the amCharts 5 "Animated Pie Chart" example
// (https://docs.amcharts.com/v5/charts/percent-charts/pie-chart/):
// a full pie that starts and ends at 12 o'clock (endAngle 270 in the
// amCharts code), a sweep-open entrance animation, one-decimal
// percentage labels on every slice without hovering, and keyboard
// focusability via the SVG title. Rebuilt on the project's recharts
// wrapper instead of adding amCharts as a new dependency.
function PieBreakdown({
  breakdown,
  total,
}: {
  breakdown: { category: string; amount: number; share: number }[];
  total: number;
}) {
  const config = Object.fromEntries(
    breakdown.map((b) => [
      b.category,
      {
        label: CATEGORY_LABEL[b.category] ?? b.category,
        color: CATEGORY_COLORS[b.category] ?? "#71717a",
        icon: CATEGORY_ICONS[b.category] ?? PackageIcon,
      },
    ])
  ) satisfies ChartConfig;

  const data = breakdown.map((b) => ({
    category: b.category,
    amount: b.amount,
    pct: b.share,
    fill: CATEGORY_COLORS[b.category] ?? "#71717a",
  }));

  // amCharts-style labels: "{category} N.N%" placed outside the rim along
  // the slice's mid-angle. Labels near the top and bottom of the circle
  // get spread vertically so adjacent slices can't overlap or clip
  // (Rent's mid-angle points at 12 o'clock, where a plain radial label
  // flies off the container — that's what clipped it before).
  function renderSliceLabel(props: {
    cx?: number;
    cy?: number;
    midAngle?: number;
    innerRadius?: number;
    outerRadius?: number;
    percent?: number;
    index?: number;
    payload?: { pct: number; category: string };
  }) {
    const RADIAN = Math.PI / 180;
    const cx = props.cx ?? 0;
    const cy = props.cy ?? 0;
    const midAngle = props.midAngle ?? 0;
    const outerRadius = props.outerRadius ?? 80;
    const share = props.payload?.pct ?? 0;
    const index = props.index ?? 0;
    const label =
      CATEGORY_LABEL[props.payload?.category ?? ""] ?? props.payload?.category ?? "";
    const radius = outerRadius + 18;

    // normalise the amCharts-style sweep (from 12 o'clock clockwise)
    // to a 0-360 bearing where 0 = top
    const bearing = ((90 - midAngle) % 360 + 360) % 360;
    const x = cx + radius * Math.sin(bearing * RADIAN);
    const y = cy - radius * Math.cos(bearing * RADIAN);

    // vertical spread for labels crowding the top or bottom of the
    // circle: stack them by slice order instead of sharing a y
    const nearPole = bearing < 40 || bearing > 320 || (bearing > 140 && bearing < 220);
    const spread = nearPole ? (index % 2 === 0 ? -7 : 7) : 0;
    const textY = y + spread;

    return (
      <text
        x={x}
        y={textY}
        fill="var(--foreground)"
        textAnchor={x > cx ? "start" : "end"}
        dominantBaseline="central"
        className="select-none text-[10px] font-medium"
      >
        {`${label} ${share.toFixed(1)}%`}
      </text>
    );
  }

  return (
    <ChartContainer config={config} className="mx-auto aspect-square max-h-80" style={{ height: 320 }}>
      <RechartsPieChart margin={{ top: 36, bottom: 44, left: 8, right: 8 }}>
        <ChartTooltip
          content={
            <ChartTooltipContent
              hideLabel
              formatter={(value, name) => (
                <div className="flex w-full items-center justify-between gap-4">
                  <span className="text-muted-foreground">{config[name as string]?.label ?? name}</span>
                  <span className="font-medium tabular-nums">
                    {formatRM(Number(value))} ·{" "}
                    {total > 0 ? ((Number(value) / total) * 100).toFixed(1) : "0.0"}%
                  </span>
                </div>
              )}
            />
          }
        />
        {/* startAngle 90 / endAngle 450 = a full circle beginning and
            ending at 12 o'clock, like the example's endAngle: 270; the
            reveal animation sweeps the slices open clockwise from the top.
            cy sits below center so the top labels clear the card title. */}
        <Pie
          data={data}
          dataKey="amount"
          nameKey="category"
          cx="50%"
          cy="56%"
          startAngle={90}
          endAngle={-270}
          outerRadius="74%"
          paddingAngle={1}
          strokeWidth={2}
          label={renderSliceLabel}
          labelLine={false}
          isAnimationActive
          animationBegin={100}
          animationDuration={1000}
          animationEasing="ease-out"
        >
          {data.map((entry) => (
            <Cell key={entry.category} fill={entry.fill} />
          ))}
        </Pie>
        <ChartLegend content={<ChartLegendContent nameKey="category" />} />
      </RechartsPieChart>
    </ChartContainer>
  );
}

function StatCard({
  title,
  icon: Icon,
  loading,
  children,
}: {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  loading?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        <Icon className="size-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-9 w-24" />
        ) : (
          <p className="text-2xl font-semibold tabular-nums">{children}</p>
        )}
      </CardContent>
    </Card>
  );
}
