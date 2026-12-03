export type Supplier = {
  id: string;
  name: string;
};

export type Ingredient = {
  id: string;
  name: string;
  unit: string;
  supplier_id: string | null;
  cost_per_unit: number;
  expiry_date: string | null;
  created_at: string;
};

export const WASTE_REASONS = [
  "overproduction",
  "expired",
  "spoiled",
  "preparation",
  "other",
] as const;

export type WasteReason = (typeof WASTE_REASONS)[number];
