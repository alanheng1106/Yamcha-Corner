'use client'

import { SearchIcon } from 'lucide-react'
import { Input } from '@/components/ui/input'

// Toolbar above a data table holding the search box (and any future
// filter controls), matching the shadcn data-table example layout.
export function DataTableToolbar({
  searchValue,
  onSearchChange,
  placeholder,
  children,
}: {
  searchValue: string
  onSearchChange: (value: string) => void
  placeholder: string
  children?: React.ReactNode
}) {
  return (
    <div className="flex items-center gap-2">
      <div className="relative max-w-sm flex-1">
        <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder={placeholder}
          value={searchValue}
          onChange={(event) => onSearchChange(event.target.value)}
          className="pl-8"
        />
      </div>
      {children}
    </div>
  )
}
