'use client'

import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination'

function pageRange(current: number, total: number): (number | 'ellipsis-l' | 'ellipsis-r')[] {
  // Always show: 1, last, current, current±1, with ellipses where gaps > 1.
  if (total <= 5) {
    return Array.from({ length: total }, (_, i) => i + 1)
  }
  const pages = new Set<number>([1, total, current, current - 1, current + 1])
  const sorted = Array.from(pages)
    .filter((p) => p >= 1 && p <= total)
    .sort((a, b) => a - b)

  const result: (number | 'ellipsis-l' | 'ellipsis-r')[] = []
  let prev = 0
  for (const p of sorted) {
    if (p - prev > 1) {
      result.push(prev === 1 ? 2 : 'ellipsis-l')
    }
    result.push(p)
    prev = p
  }
  if (total - prev > 1) {
    result.push(prev === total - 1 ? total - 1 : 'ellipsis-r')
  }
  return result
}

// Client-side pagination for data tables: the caller slices rows for the
// current page and passes total counts; this renders the shadcn pagination
// controls (Previous/Next, numbered pages with ellipses, row summary).
export function DataTablePagination({
  page,
  pageCount,
  totalRows,
  rowsPerPage,
  rowsLabel = 'rows',
  onPageChange,
}: {
  page: number
  pageCount: number
  totalRows: number
  rowsPerPage: number
  rowsLabel?: string
  onPageChange: (page: number) => void
}) {
  if (pageCount <= 1) return null

  const firstRow = (page - 1) * rowsPerPage + 1
  const lastRow = Math.min(page * rowsPerPage, totalRows)

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:justify-between">
      <p className="text-sm text-muted-foreground">
        {firstRow}–{lastRow} of {totalRows} {rowsLabel}
      </p>
      <Pagination className="mx-0 w-auto justify-self-end">
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious
              href="#"
              aria-disabled={page === 1}
              className={page === 1 ? 'pointer-events-none opacity-50' : ''}
              onClick={(event) => {
                event.preventDefault()
                if (page > 1) onPageChange(page - 1)
              }}
            />
          </PaginationItem>
          {pageRange(page, pageCount).map((item, index) => (
            <PaginationItem key={index}>
              {typeof item === 'number' ? (
                <PaginationLink
                  href="#"
                  isActive={item === page}
                  onClick={(event) => {
                    event.preventDefault()
                    onPageChange(item)
                  }}
                >
                  {item}
                </PaginationLink>
              ) : (
                <PaginationEllipsis />
              )}
            </PaginationItem>
          ))}
          <PaginationItem>
            <PaginationNext
              href="#"
              aria-disabled={page === pageCount}
              className={page === pageCount ? 'pointer-events-none opacity-50' : ''}
              onClick={(event) => {
                event.preventDefault()
                if (page < pageCount) onPageChange(page + 1)
              }}
            />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </div>
  )
}
