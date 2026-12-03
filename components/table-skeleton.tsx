import { Skeleton } from '@/components/ui/skeleton'

// Skeleton for pages built on the data-table pattern: header, search
// toolbar, and table rows of skeleton lines — mimics the real layout so
// loading feels like content arriving.
export function TableSkeleton({ rows = 6, columns = 5 }: { rows?: number; columns?: number }) {
  return (
    <div className="space-y-6">
      {/* PageHeader */}
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
        <Skeleton className="h-9 w-32 rounded-md" />
      </div>
      {/* Toolbar */}
      <Skeleton className="h-9 w-full max-w-sm rounded-md" />
      {/* Table */}
      <div className="overflow-hidden rounded-md border">
        <div className="border-b px-3 py-2.5">
          <div
            className="grid gap-4"
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: columns }).map((_, i) => (
              <Skeleton key={i} className="h-4 w-full max-w-24" />
            ))}
          </div>
        </div>
        {Array.from({ length: rows }).map((_, rowIndex) => (
          <div
            key={rowIndex}
            className={`px-3 py-2.5 ${rowIndex < rows - 1 ? 'border-b' : ''}`}
          >
            <div
              className="grid items-center gap-4"
              style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: columns }).map((_, colIndex) => (
                <Skeleton
                  key={colIndex}
                  className={
                    colIndex === 0
                      ? 'h-4 w-full max-w-32'
                      : colIndex < columns - 1
                        ? 'h-4 w-full max-w-16'
                        : 'h-6 w-6 justify-self-end rounded-full'
                  }
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// Skeleton for the recipe editor layout: two-column grid with a list
// panel and an editor panel.
export function RecipeEditorSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <div className="space-y-2 rounded-md border p-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-full rounded-md" />
          ))}
        </div>
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <Skeleton className="h-6 w-40" />
            <div className="flex gap-2">
              <Skeleton className="h-9 w-28 rounded-md" />
              <Skeleton className="h-9 w-32 rounded-md" />
            </div>
          </div>
          <div className="space-y-2 rounded-md border p-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="grid grid-cols-[1fr_96px_48px_80px_32px] items-center gap-4">
                <Skeleton className="h-9 w-full rounded-md" />
                <Skeleton className="h-9 w-full rounded-md" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-8 w-8 rounded-md" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
