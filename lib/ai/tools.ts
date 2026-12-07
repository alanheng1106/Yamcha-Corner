import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { fetchBi } from '@/lib/bi'
import type { ToolDefinition } from '@/lib/ai/provider'

// Read-only tools the chat model can call. The model never touches the
// database directly — every tool routes through either the BI API
// (lib/bi.ts, same endpoints the analytics pages use) or Supabase with
// the calling user's session, so RLS applies.

type SupabaseServerClient = SupabaseClient<Database>

export type ChatTool = {
  definition: ToolDefinition
  execute: (args: Record<string, unknown>) => Promise<unknown>
}

// Tool results are capped so a large payload (e.g. a daily sales trend)
// can't blow up the model context.
const MAX_RESULT_JSON_LENGTH = 12_000

function truncateForModel(result: unknown): unknown {
  const json = JSON.stringify(result)
  if (json.length <= MAX_RESULT_JSON_LENGTH) return result
  return {
    error: 'result too large',
    preview: json.slice(0, MAX_RESULT_JSON_LENGTH),
    truncated: true,
  }
}

function requireString(
  args: Record<string, unknown>,
  key: string
): string | undefined {
  const value = args[key]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

function requireNumber(
  args: Record<string, unknown>,
  key: string
): number | undefined {
  const value = args[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function dateRange(args: Record<string, unknown>): {
  dateFrom: string
  dateTo: string
} {
  const dateTo = requireString(args, 'date_to') ?? new Date().toISOString().slice(0, 10)
  const dateFrom =
    requireString(args, 'date_from') ??
    new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  return { dateFrom, dateTo }
}

const dateRangeSchema = {
  type: 'object',
  properties: {
    date_from: {
      type: 'string',
      description: 'Range start, YYYY-MM-DD. Defaults to 30 days before date_to.',
    },
    date_to: {
      type: 'string',
      description: 'Range end, YYYY-MM-DD. Defaults to today.',
    },
  },
} as const

export function buildChatTools(supabase: SupabaseServerClient): ChatTool[] {
  const biTool = (
    name: string,
    description: string,
    path: (args: Record<string, unknown>) => string
  ): ChatTool => ({
    definition: {
      type: 'function',
      function: { name, description, parameters: dateRangeSchema },
    },
    execute: async (args) => {
      const { data, meta, error } = await fetchBi(path(args))
      return truncateForModel({ data, meta, error })
    },
  })

  return [
    biTool(
      'sales_summary',
      'Total revenue, transaction count and average order value for a date range.',
      ({ date_from, date_to }) =>
        `/api/bi/sales/summary?date_from=${date_from ?? ''}&date_to=${date_to ?? ''}`
    ),
    biTool(
      'sales_trend',
      'Daily sales figures over a date range, used for how sales moved over time.',
      ({ date_from, date_to }) =>
        `/api/bi/sales/trend?date_from=${date_from ?? ''}&date_to=${date_to ?? ''}`
    ),
    biTool(
      'product_forecast',
      'Per-product demand forecast for the next N days (ML-based).',
      (args) => {
        const { dateFrom, dateTo } = dateRange(args)
        const days = requireNumber(args, 'days') ?? 30
        return `/api/bi/forecast/products?date_from=${dateFrom}&date_to=${dateTo}&days=${days}`
      }
    ),
    biTool(
      'peak_hours',
      'Sales distribution by hour of day over a date range, used for rush-hour questions.',
      ({ date_from, date_to }) =>
        `/api/bi/peak-hours?date_from=${date_from ?? ''}&date_to=${date_to ?? ''}`
    ),
    biTool(
      'stockout_risk',
      'Ingredients ranked by risk of running out (stockout ranking).',
      ({ date_from, date_to }) =>
        `/api/bi/stockouts?date_from=${date_from ?? ''}&date_to=${date_to ?? ''}`
    ),
    biTool(
      'profit_summary',
      'Revenue, cost and profit summary for a date range.',
      ({ date_from, date_to }) =>
        `/api/bi/profit/summary?date_from=${date_from ?? ''}&date_to=${date_to ?? ''}`
    ),
    biTool(
      'profit_forecast',
      'Projected profit for upcoming days.',
      ({ date_from, date_to }) =>
        `/api/bi/profit/forecast?date_from=${date_from ?? ''}&date_to=${date_to ?? ''}`
    ),
    {
      definition: {
        type: 'function',
        function: {
          name: 'low_stock',
          description:
            'Ingredients whose current inventory quantity is at or below their reorder level, across branches.',
          parameters: dateRangeSchema,
        },
      },
      execute: async () => {
        // PostgREST can't compare two columns (quantity <= reorder_level),
        // so fetch rows and filter in code.
        const { data, error } = await supabase
          .from('inventory')
          .select(
            'quantity, reorder_level, updated_at, ingredients (name, unit), branches (name)'
          )
          .order('quantity', { ascending: true })
          .limit(200)
        if (error) return { error: error.message }
        const low = (data ?? []).filter(
          (row) => Number(row.quantity) <= Number(row.reorder_level)
        )
        return truncateForModel({ count: low.length, data: low.slice(0, 50) })
      },
    },
    {
      definition: {
        type: 'function',
        function: {
          name: 'recent_waste',
          description:
            'Food waste records with estimated cost over the last N days (default 30), including ingredient/product names and reasons.',
          parameters: {
            type: 'object',
            properties: {
              days: {
                type: 'number',
                description: 'How many days back to look. Defaults to 30.',
              },
            },
          } as const,
        },
      },
      execute: async (args) => {
        const days = Math.min(Math.max(requireNumber(args, 'days') ?? 30, 1), 90)
        const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
          .toISOString()
          .slice(0, 10)
        const { data, error } = await supabase
          .from('food_waste_records')
          .select(
            'waste_date, quantity, unit, estimated_cost, reason, ingredients (name), products (name)'
          )
          .gte('waste_date', since)
          .order('waste_date', { ascending: false })
          .limit(100)
        if (error) return { error: error.message }
        return truncateForModel({ data })
      },
    },
    {
      definition: {
        type: 'function',
        function: {
          name: 'recent_expenses',
          description:
            'Expense records by category over a date range, with amounts and optional descriptions.',
          parameters: dateRangeSchema,
        },
      },
      execute: async (args) => {
        const { dateFrom, dateTo } = dateRange(args)
        const { data, error } = await supabase
          .from('expenses')
          .select('expense_date, category, amount, description, branches (name)')
          .gte('expense_date', dateFrom)
          .lte('expense_date', dateTo)
          .order('expense_date', { ascending: false })
          .limit(100)
        if (error) return { error: error.message }
        return truncateForModel({ data })
      },
    },
  ]
}

export function findChatTool(
  tools: ChatTool[],
  name: string
): ChatTool | undefined {
  return tools.find((tool) => tool.definition.function.name === name)
}
