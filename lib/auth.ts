import 'server-only'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import type { UserRole } from '@/lib/supabase/database.types'

export type AppUser = {
  id: string
  email: string
  displayName: string
  role: UserRole
}

// Cached per request so multiple components can call it without
// re-reading the session.
export const getCurrentUser = cache(async (): Promise<AppUser> => {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    // The proxy auto-signs visitors in as the demo user, so this only
    // triggers if Supabase is unreachable or the demo account is missing.
    redirect('/dashboard')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('display_name, role')
    .eq('id', user.id)
    .single()

  return {
    id: user.id,
    email: user.email ?? '',
    displayName: profile?.display_name ?? user.email ?? '',
    role: profile?.role ?? 'staff',
  }
})
