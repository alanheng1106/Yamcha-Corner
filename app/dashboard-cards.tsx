import {
  PackageIcon,
  ShoppingCartIcon,
  Trash2Icon,
  LayersIcon,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { createClient } from '@/lib/supabase/server'

export async function DashboardCards() {
  const supabase = await createClient()

  const [
    { count: productCount },
    { count: saleCount },
    { count: wasteCount },
    { data: categories },
  ] = await Promise.all([
    supabase.from('products').select('id', { count: 'exact', head: true }),
    supabase.from('sales').select('id', { count: 'exact', head: true }),
    supabase.from('waste_records').select('id', { count: 'exact', head: true }),
    supabase.from('categories').select('name'),
  ])

  const stats = [
    { title: 'Products', value: productCount ?? 0, icon: PackageIcon },
    { title: 'Sales recorded', value: saleCount ?? 0, icon: ShoppingCartIcon },
    { title: 'Waste records', value: wasteCount ?? 0, icon: Trash2Icon },
    {
      title: 'Categories',
      value: categories?.length ?? 0,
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
