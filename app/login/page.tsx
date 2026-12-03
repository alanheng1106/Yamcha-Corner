import { Suspense } from 'react'
import { LoginForm } from './login-form'
import { YamchaLogo } from '@/components/yamcha-logo'

export const metadata = { title: 'Sign in — Yamcha Corner' }

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex flex-col items-center gap-2 text-center">
          <YamchaLogo className="size-12" />
          <h1 className="text-2xl font-semibold tracking-tight">
            Yamcha Corner
          </h1>
          <p className="text-sm text-muted-foreground">
            Inventory, sales &amp; waste analytics for the team.
          </p>
        </div>
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  )
}
