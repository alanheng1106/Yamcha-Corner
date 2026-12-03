'use client'

import { useTransition } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { signIn } from './actions'

const ERROR_MESSAGES: Record<string, string> = {
  missing: 'Please enter both your email and password.',
  invalid: 'Incorrect email or password. Please try again.',
}

export function LoginForm() {
  const [isPending, startTransition] = useTransition()

  const error = typeof window === 'undefined'
    ? null
    : new URLSearchParams(window.location.search).get('error')
  const errorMessage = error ? ERROR_MESSAGES[error] ?? null : null

  function handleSubmit(formData: FormData) {
    startTransition(async () => {
      await signIn(formData)
    })
  }

  return (
    <form action={handleSubmit} className="space-y-4">
      {errorMessage && (
        <p
          className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          role="alert"
        >
          {errorMessage}
        </p>
      )}
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@yamchacorner.com"
          required
          disabled={isPending}
        />
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="password">Password</Label>
        </div>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          disabled={isPending}
        />
      </div>
      <Button type="submit" className="w-full" disabled={isPending}>
        {isPending && <Loader2 className="animate-spin" />}
        {isPending ? 'Signing in…' : 'Sign in'}
      </Button>
    </form>
  )
}
