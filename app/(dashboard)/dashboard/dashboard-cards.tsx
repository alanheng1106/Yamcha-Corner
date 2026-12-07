import {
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
    { title: t('dashboard.products'), value: productCount ?? 0, icon: PackageIcon },
    { title: t('dashboard.salesRecorded'), value: saleCount ?? 0, icon: ShoppingCartIcon },
    { title: t('dashboard.wasteRecords'), value: wasteCount ?? 0, icon: Trash2Icon },
    {
      title: t('dashboard.categories'),
      value: categoryCount,
      icon: LayersIcon,
    },
  ]

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {stats.map((stat) => (
        <Card key={stat.title}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {stat.title}
            </CardTitle>
            <stat.icon className="size-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold tabular-nums">{stat.value}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

export function DashboardCardsSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <Card key={i}>
          <CardHeader className="pb-2">
            <Skeleton className="h-4 w-24" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-9 w-16" />
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
