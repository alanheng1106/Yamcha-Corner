import { Suspense } from "react";
import type { Metadata } from "next";
import { io } from "next/cache";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/theme-provider";
import { LanguageProvider } from "@/components/i18n/language-provider";
import { getLocale } from "@/lib/i18n/server";
import "./globals.css";

export const metadata: Metadata = {
  title: "Yamcha Corner",
  description: "Inventory, sales & waste analytics for the team.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  // The locale cookie is a request-time read: keep it out of the static
  // prerender shell (Cache Components) behind a Suspense boundary, the
  // same pattern the analytics page uses for its date range. The <html>
  // attribute must stay in this (static) shell, so the dynamic lang tag
  // is applied by the LanguageHtml component below.
  return (
    <html lang="en" suppressHydrationWarning className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <Suspense>
            <LocalizedApp>{children}</LocalizedApp>
          </Suspense>
        </ThemeProvider>
      </body>
    </html>
  );
}

async function LocalizedApp({ children }: { children: React.ReactNode }) {
  await io();
  const locale = await getLocale();

  return (
    <LanguageProvider locale={locale}>
      <TooltipProvider>{children}</TooltipProvider>
    </LanguageProvider>
  );
}
