import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { YamchaLogo } from '@/components/yamcha-logo'
import { getCurrentUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { signOut } from './actions'

export default function Page() {
  return (
    <main className="min-h-screen bg-background">
      <header className="flex items-center justify-between border-b px-6 py-4">
        <div className="flex items-center gap-2">
          <YamchaLogo className="size-6" />
          <span className="font-semibold">Yamcha Corner</span>
        </div>
        <Suspense fallback={null}>
          <SignOutButton />
        </Suspense>
      </header>
      <div className="mx-auto max-w-5xl space-y-6 px-6 py-8">
        <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
          <Dashboard />
        </Suspense>
      </div>
    </main>
  )
}

async function Dashboard() {
  const user = await getCurrentUser()

  const supabase = await createClient()
  const [
    { count: productCount },
    { count: saleCount },
  ] = await Promise.all([
    supabase.from('products').select('id', { count: 'exact', head: true }),
    supabase.from('sales').select('id', { count: 'exact', head: true }),
  ])

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">
        Welcome back, {user.displayName}
      </h1>
      <p className="text-sm text-muted-foreground">
        You are signed in as <span className="font-medium">{user.email}</span> —
        role: {user.role}.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Products
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold">{productCount ?? 0}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Sales recorded
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold">{saleCount ?? 0}</p>
          </CardContent>
        </Card>
      </div>
      <p className="text-sm text-muted-foreground">
        More modules (inventory, analytics, AI forecasting) arrive in Phase 4.
      </p>
    </div>
  )
}

async function SignOutButton() {
  // Re-verify the session in this component too, so the button only renders
  // for signed-in users.
  const user = await getCurrentUser().catch(() => null)
  if (!user) {
    redirect('/login')
  }

  return (
    <form action={signOut}>
      <Button variant="ghost" size="sm" type="submit">
        Sign out
      </Button>
    </form>
  )
}
