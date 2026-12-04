import { redirect } from "next/navigation";

// Ingredients management was merged into the Inventory page
// (one row per ingredient: stock + cost + supplier + expiry).
export default function IngredientsRedirect() {
  redirect("/inventory");
}
