import { Suspense } from 'react'
import { Loader2Icon } from 'lucide-react'
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar'
import { Separator } from '@/components/ui/separator'
import { AppSidebar } from '@/components/app-sidebar'
import { getCurrentUser } from '@/lib/auth'
import { DashboardCards, DashboardCardsSkeleton } from './dashboard-cards'

export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Dashboard />
    </Suspense>
  )
}

// Fully static fallback — must not read the session, since it prerenders
// into the static shell.
function PageLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <Loader2Icon className="size-6 animate-spin text-muted-foreground" />
    </div>
  )
}

async function Dashboard() {
  const user = await getCurrentUser()

  return (
    <SidebarProvider>
      <AppSidebar user={user} />
      <SidebarInset>
        <header className="flex h-16 items-center gap-2 border-b px-4">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 !h-4" />
          <h1 className="text-sm font-medium">Dashboard</h1>
        </header>
        <div className="flex-1 space-y-6 p-6">
          <div className="space-y-1">
            <h2 className="text-2xl font-semibold tracking-tight">
              Welcome back, {user.displayName.split(' ')[0]}
            </h2>
            <p className="text-sm text-muted-foreground">
              Here&apos;s what&apos;s happening at the corner today.
            </p>
          </div>
          <Suspense fallback={<DashboardCardsSkeleton />}>
            <DashboardCards />
          </Suspense>
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
