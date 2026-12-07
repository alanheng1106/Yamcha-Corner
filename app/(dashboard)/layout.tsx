import { Suspense } from 'react'
import { Loader2Icon } from 'lucide-react'
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar'
import { Separator } from '@/components/ui/separator'
import { Toaster } from '@/components/ui/sonner'
import { AppSidebar } from '@/components/app-sidebar'
import { PageBreadcrumb } from '@/components/page-breadcrumb'
import { PageTransition } from '@/components/page-transition'
import { FloatingChat } from '@/components/chat/floating-chat'
import { ThemeToggle } from '@/components/theme-toggle'
import { LanguageToggle } from '@/components/language-toggle'
import { getCurrentUser } from '@/lib/auth'

// Shared shell for every authenticated page: sidebar + inset header.
// All modules render inside this so the UI stays consistent.
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <Suspense fallback={<LayoutLoading />}>
      <DashboardShell>{children}</DashboardShell>
    </Suspense>
  )
}

// Fully static fallback — must not read the session, since it prerenders
// into the static shell.
function LayoutLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <Loader2Icon className="size-6 animate-spin text-muted-foreground" />
    </div>
  )
}

async function DashboardShell({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser()

  return (
    <SidebarProvider>
      <AppSidebar user={user} />
      <SidebarInset>
        <div className="relative flex min-h-screen flex-col">
          <header className="sticky top-0 z-10 flex h-16 shrink-0 items-center gap-2 border-b bg-background px-4">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mr-2 !h-4" />
            <PageBreadcrumb />
            <div className="ml-auto flex items-center gap-1">
              <LanguageToggle />
              <ThemeToggle />
            </div>
          </header>
          <main className="flex-1 p-4 sm:p-6">
            <div className="mx-auto flex h-full w-full max-w-7xl flex-col">
              <PageTransition>{children}</PageTransition>
            </div>
          </main>
        </div>
      </SidebarInset>
      <FloatingChat />
      <Toaster richColors position="top-right" />
    </SidebarProvider>
  )
}
