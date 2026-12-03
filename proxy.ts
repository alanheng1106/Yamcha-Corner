import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import type { Database } from './lib/supabase/database.types'

// Next.js 16 renamed middleware to proxy; same session-refresh role.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Refreshes the auth session cookie if it is stale. Must not be removed:
  // expired sessions would otherwise never be renewed.
  await supabase.auth.getUser()

  return response
}

export const matcher = [
  /*
   * Run on all paths except:
   * - _next/static (static assets)
   * - _next/image (image optimizer)
   * - favicon.ico, svgs, images
   * - Supabase REST/Realtime endpoints (shouldn't be proxied server-side)
   */
  '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
]
