'use client'

import { CalendarIcon } from 'lucide-react'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { cn } from 'cn'

// Date picker following the shadcn date-picker pattern: button trigger with
// calendar icon and formatted date, calendar popover. Works with plain
// 'YYYY-MM-DD' string values (what Supabase date columns and <input type="date">
// use), so pages can swap their Input type="date" for this directly.
export function DatePicker({
  value,
  onChange,
  placeholder = 'Pick a date',
  disabled,
  className,
  'aria-label': ariaLabel,
  id,
}: {
  value: string | null | undefined
  onChange: (value: string | null) => void
  placeholder?: string
  disabled?: boolean
  className?: string
  'aria-label'?: string
  id?: string
}) {
  // Parse 'YYYY-MM-DD' as a local date (not UTC) so the calendar highlights
  // the same day the string represents.
  const selected =
    value && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Date(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10)))
      : undefined

  function handleSelect(date: Date | undefined) {
    if (!date) {
      onChange(null)
      return
    }
    const iso = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-')
    onChange(iso)
  }

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            id={id}
            variant="outline"
            disabled={disabled}
            className={cn(
              'w-full justify-start text-left font-normal',
              !value && 'text-muted-foreground',
              className
            )}
            aria-label={ariaLabel}
          />
        }
      >
        <CalendarIcon data-icon="inline-start" />
        {value ? formatForDisplay(selected!) : placeholder}
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={selected}
          onSelect={handleSelect}
          defaultMonth={selected}
        />
      </PopoverContent>
    </Popover>
  )
}

function formatForDisplay(date: Date): string {
  return date.toLocaleDateString('en-MY', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}
