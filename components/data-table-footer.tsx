'use client'

import { Table } from '@/components/ui/table'

// Footer below a data table showing row counts, matching the shadcn
// data-table example ("N of M row(s) selected" style).
export function DataTableFooter({
  filteredCount,
  totalCount,
  filteredLabel = 'filtered',
  totalLabel = 'total',
}: {
  filteredCount: number
  totalCount: number
  filteredLabel?: string
  totalLabel?: string
}) {
  return (
    <div className="flex-1 text-sm text-muted-foreground">
      {filteredCount === totalCount ? (
        <>{totalCount} {totalLabel}</>
      ) : (
        <>{filteredCount} of {totalCount} {totalLabel} ({filteredLabel})</>
      )}
    </div>
  )
}

export { Table }
