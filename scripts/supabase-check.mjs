// Verifies the Supabase connection and RLS from Phase 2.
// Usage: node scripts/supabase-check.mjs  (after filling .env.local)
// Run it twice with different expectations:
//   1. Before applying the migration in the SQL Editor → "table not found" proves no schema exists yet.
//   2. After applying → anonymous reads must be BLOCKED by RLS (0 rows / error), which proves security is on.

import { readFileSync } from 'node:fs'

const env = readFileSync('.env.local', 'utf8')
const url = env.match(/^NEXT_PUBLIC_SUPABASE_URL=(.*)$/m)?.[1]?.trim()
const key = env.match(/^NEXT_PUBLIC_SUPABASE_ANON_KEY=(.*)$/m)?.[1]?.trim()

if (!url || !key || url.includes('YOUR_')) {
  console.error('✗ Fill NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local first.')
  process.exit(1)
}

const tables = [
  'profiles',
  'regions',
  'branches',
  'suppliers',
  'products',
  'ingredients',
  'product_ingredients',
  'inventory',
  'stock_movements',
  'food_waste_records',
  'sales_transactions',
  'sales_items',
]

let failures = 0

for (const table of tables) {
  const res = await fetch(`${url}/rest/v1/${table}?select=id&limit=1`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  })
  if (res.status === 200) {
    // 200 with the anon key means RLS is NOT restricting anonymous reads — a security problem.
    console.error(`✗ ${table}: anonymous read returned 200 — RLS is not blocking anon access!`)
    failures++
  } else if (res.status === 401 || res.status === 403) {
    console.log(`✓ ${table}: exists, anonymous reads blocked (status ${res.status})`)
  } else if (res.status === 404) {
    console.error(`✗ ${table}: not found — run the migration in the Supabase SQL Editor first.`)
    failures++
  } else {
    console.error(`✗ ${table}: unexpected status ${res.status} — ${await res.text()}`)
    failures++
  }
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`)
  process.exit(1)
}
console.log('\nAll tables present and RLS is protecting anonymous access. Phase 2 verified.')
