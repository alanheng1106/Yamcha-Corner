"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Toaster } from "@/components/ui/sonner";

const NAV_ITEMS = [
  { href: "/products", label: "Products" },
  { href: "/ingredients", label: "Ingredients" },
  { href: "/recipes", label: "Recipes" },
  { href: "/inventory", label: "Inventory" },
  { href: "/waste", label: "Food Waste" },
  { href: "/waste-prediction", label: "Waste Prediction" },
];

// Temporary standalone layout for the Person 3 module.
// After the merge is finalised, replace this with the team's AppSidebar
// (components/app-sidebar.tsx) which already links to these pages.
export default function ModuleLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b bg-background">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
          <Link href="/" className="text-sm font-bold">
            Yamcha Corner
          </Link>
          <nav className="flex flex-wrap items-center gap-1 text-sm">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={
                  pathname.startsWith(item.href)
                    ? "rounded-md px-3 py-1.5 font-medium text-foreground bg-muted"
                    : "rounded-md px-3 py-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                }
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <span className="ml-auto hidden text-xs text-muted-foreground sm:block">
            Person 3 module · dev
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
      <Toaster richColors position="top-right" />
    </div>
  );
}
