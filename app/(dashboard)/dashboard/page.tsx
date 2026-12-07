import { Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { getCurrentUser } from '@/lib/auth'
import { getDictionary } from '@/lib/i18n/server'
import { DashboardCards, DashboardCardsSkeleton } from './dashboard-cards'
import {
  ChartCardSkeleton,
  ExpiryCard,
  ListCardSkeleton,
  LowStockCard,
  SectionRowSkeleton,
  SalesTrendCard,
  TodaySnapshot,
  WasteWeekCard,
} from './dashboard-sections'

export const metadata = { title: 'Dashboard | Yamcha Corner' }

export default function Page() {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <Suspense
          fallback={
            <div className="space-y-1">
              <Skeleton className="h-8 w-64" />
              <Skeleton className="h-4 w-72" />
            </div>
          }
        >
          <WelcomeHeading />
        </Suspense>
      </div>
      <Suspense fallback={<DashboardCardsSkeleton />}>
        <DashboardCards />
      </Suspense>
      <Suspense fallback={<SectionRowSkeleton />}>
        <TodaySnapshot />
      </Suspense>
      <div className="grid gap-4 lg:grid-cols-2">
        <Suspense fallback={<ChartCardSkeleton />}>
          <SalesTrendCard />
        </Suspense>
        <Suspense fallback={<ChartCardSkeleton />}>
          <WasteWeekCard />
        </Suspense>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Suspense fallback={<ListCardSkeleton />}>
          <LowStockCard />
        </Suspense>
        <Suspense fallback={<ListCardSkeleton />}>
          <ExpiryCard />
        </Suspense>
      </div>
    </div>
  )
}

async function WelcomeHeading() {
  const user = await getCurrentUser()
  const { t } = await getDictionary()

  return (
    <>
      <h2 className="text-2xl font-semibold tracking-tight">
        {t('dashboard.welcome')}, {user.displayName.split(' ')[0]}
      </h2>
      <p className="text-sm text-muted-foreground">
        {t('dashboard.subtitle')}
      </p>
    </>
  )
}
