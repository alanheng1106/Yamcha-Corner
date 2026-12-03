import { Suspense } from 'react'
import { getCurrentUser } from '@/lib/auth'
import { DashboardCards, DashboardCardsSkeleton } from './dashboard-cards'

export const metadata = { title: 'Dashboard | Yamcha Corner' }

export default function Page() {
  return (
    <Suspense fallback={<DashboardCardsSkeleton />}>
      <DashboardContent />
    </Suspense>
  )
}

async function DashboardContent() {
  const user = await getCurrentUser()

  return (
    <div className="space-y-6">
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
  )
}
