import Link from 'next/link'
import {
  ArrowUpRightIcon,
  PackageIcon,
  ShoppingCartIcon,
  Trash2Icon,
  LayersIcon,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { createClient } from '@/lib/supabase/server'
import { getDictionary } from '@/lib/i18n/server'

export async function DashboardCards() {
  const supabase = await createClient()
  const { t } = await getDictionary()

  // Contract tables (docs/DATA_CONTRACT.md): sales -> sales_transactions,
  // waste -> food_waste_records, categories -> distinct product categories.
  const [
    { count: productCount },
    { count: saleCount },
    { count: wasteCount },
    { data: products },
  ] = await Promise.all([
    supabase.from('products').select('id', { count: 'exact', head: true }),
    supabase.from('sales_transactions').select('id', { count: 'exact', head: true }),
    supabase.from('food_waste_records').select('id', { count: 'exact', head: true }),
    supabase.from('products').select('category'),
  ])

  const categoryCount = new Set(
    (products ?? []).map((p) => p.category).filter(Boolean)
  ).size

  const stats = [
    { title: t('dashboard.products'), value: productCount ?? 0, icon: PackageIcon, href: '/products' },
    { title: t('dashboard.salesRecorded'), value: saleCount ?? 0, icon: ShoppingCartIcon, href: '/analytics' },
    { title: t('dashboard.wasteRecords'), value: wasteCount ?? 0, icon: Trash2Icon, href: '/waste' },
    {
      title: t('dashboard.categories'),
      value: categoryCount,
      icon: LayersIcon,
      href: '/products',
    },
  ]

  return (
    <section aria-label={t('dashboard.catalogSummary')} className="space-y-2.5">
      <h2 className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
        {t('dashboard.catalogSummary')}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <Link key={stat.title} href={stat.href} className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Card size="sm" className="transition-colors group-hover:bg-muted/30 group-hover:ring-foreground/20">
              <CardHeader className="flex flex-row items-center justify-between pb-1">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  {stat.title}
                </CardTitle>
                <div className="flex items-center gap-1 text-muted-foreground">
                  <stat.icon className="size-3.5" />
                  <ArrowUpRightIcon className="size-3 opacity-0 transition-opacity group-hover:opacity-100" />
                </div>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold tabular-nums">{stat.value}</p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </section>
  )
}

export function DashboardCardsSkeleton() {
  return (
    <div className="space-y-2.5">
      <Skeleton className="h-3.5 w-28" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i} size="sm">
            <CardHeader className="pb-1">
              <Skeleton className="h-3.5 w-24" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-8 w-14" />
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
