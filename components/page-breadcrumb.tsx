'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'

// Route label overrides; segments not listed fall back to title-case of the
// path segment itself. Add entries here when new module pages land.
const LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  products: 'Products',
  ingredients: 'Ingredients',
  recipes: 'Recipes',
  inventory: 'Inventory',
  waste: 'Food Waste',
  purchasing: 'Purchasing',
  expenses: 'Expenses',
  chat: 'Chat',
  'waste-prediction': 'Waste Prediction',
  sales: 'Sales',
  analytics: 'Analytics',
  forecast: 'AI Forecast',
}

function labelFor(segment: string): string {
  return (
    LABELS[segment] ??
    segment
      .split('-')
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ')
  )
}

// Auto breadcrumb: "Yamcha Corner / segment / … / current page", where the
// root and every intermediate segment link to its own path.
export function PageBreadcrumb() {
  const pathname = usePathname()
  const segments = pathname.split('/').filter(Boolean)

  return (
    <Breadcrumb>
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink render={<Link href="/dashboard" />}>
            Yamcha Corner
          </BreadcrumbLink>
        </BreadcrumbItem>
        {segments.map((segment, index) => {
          const isLast = index === segments.length - 1
          const href = '/' + segments.slice(0, index + 1).join('/')
          return (
            <span key={href} className="contents">
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                {isLast ? (
                  <BreadcrumbPage>{labelFor(segment)}</BreadcrumbPage>
                ) : (
                  <BreadcrumbLink render={<Link href={href} />}>
                    {labelFor(segment)}
                  </BreadcrumbLink>
                )}
              </BreadcrumbItem>
            </span>
          )
        })}
      </BreadcrumbList>
    </Breadcrumb>
  )
}
