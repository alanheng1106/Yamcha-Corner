import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import type { Database } from './lib/supabase/database.types'

// Shared demo credentials. Every visitor is auto-signed-in as this user so
// judges can use the full app without a login screen while RLS still applies.
const DEMO_EMAIL = process.env.DEMO_USER_EMAIL ?? 'demo@yamchacorner.com'
const DEMO_PASSWORD = process.env.DEMO_USER_PASSWORD ?? 'demo1234!'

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

  // Refreshes the auth session cookie if it is stale. Visitors without a
  // session are signed in as the shared demo user instead of being
  // redirected to a login page.
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    const { error } = await supabase.auth.signInWithPassword({
      email: DEMO_EMAIL,
      password: DEMO_PASSWORD,
    })
    if (error) {
      console.error('[proxy] demo auto-sign-in failed:', error.message)
    }
  }

  return response
}

export const config = {
  matcher: [
    /*
     * Run on all paths except:
     * - _next/static (static assets)
     * - _next/image (image optimizer)
     * - favicon.ico, svgs, images
     * - Supabase REST/Realtime endpoints (shouldn't be proxied server-side)
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
}
