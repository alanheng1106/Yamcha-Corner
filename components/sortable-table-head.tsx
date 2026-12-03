'use client'

import { ArrowDownIcon, ArrowUpIcon, ArrowUpDownIcon } from 'lucide-react'
import { TableHead } from '@/components/ui/table'
import { cn } from 'cn'

export type SortDirection = 'asc' | 'desc'

// Sortable table header: click (or keyboard Enter) toggles asc/desc.
// Pages own the sort state and pass the active column + direction back in;
// the arrows render like the shadcn data-table example.
export function SortableTableHead({
  column,
  label,
  sortColumn,
  sortDirection,
  onSort,
  className,
  align = 'left',
}: {
  column: string
  label: string
  sortColumn: string | null
  sortDirection: SortDirection
  onSort: (column: string) => void
  className?: string
  align?: 'left' | 'right'
}) {
  const isActive = sortColumn === column
  const Icon = isActive
    ? sortDirection === 'asc'
      ? ArrowUpIcon
      : ArrowDownIcon
    : ArrowUpDownIcon

  return (
    <TableHead
      className={cn(
        align === 'right' ? 'text-right' : 'text-left',
        className
      )}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        className={cn(
          'inline-flex items-center gap-1 rounded text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
          align === 'right' && 'flex-row-reverse',
          !isActive && 'text-muted-foreground hover:text-foreground'
        )}
        aria-label={`Sort by ${label}`}
        aria-sort={isActive ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
      >
        {label}
        <Icon className="size-3.5" />
      </button>
    </TableHead>
  )
}

// Shared comparator helper: sorts an array of rows by a column key,
// handling numbers, numeric strings, null, and dates.
export function sortRows<T extends Record<string, unknown>>(
  rows: T[],
  column: string,
  direction: SortDirection
): T[] {
  const factor = direction === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const av = a[column]
    const bv = b[column]

    if (av == null && bv == null) return 0
    if (av == null) return 1 // nulls last regardless of direction
    if (bv == null) return -1

    if (typeof av === 'number' && typeof bv === 'number') {
      return (av - bv) * factor
    }
    // numeric strings (quantities, prices as strings)
    const an = Number(av)
    const bn = Number(bv)
    if (
      typeof av !== 'boolean' &&
      typeof bv !== 'boolean' &&
      !Number.isNaN(an) &&
      !Number.isNaN(bn) &&
      String(av).trim() !== '' &&
      String(bv).trim() !== ''
    ) {
      return (an - bn) * factor
    }
    // dates in ISO-ish strings compare correctly as strings
    return String(av).localeCompare(String(bv)) * factor
  })
}
