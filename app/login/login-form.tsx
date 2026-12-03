'use client'

import { useTransition } from 'react'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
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
    <Card>
      <CardHeader>
        <CardTitle>Sign in</CardTitle>
        <CardDescription>
          Use the account your admin gave you.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={handleSubmit} className="space-y-4">
          {errorMessage && (
            <p className="text-sm text-destructive" role="alert">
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
            <Label htmlFor="password">Password</Label>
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
            {isPending ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>
      </CardContent>
      <CardFooter>
        <p className="text-xs text-muted-foreground">
          Accounts are created by the admin. Public sign-up is disabled.
        </p>
      </CardFooter>
    </Card>
  )
}
