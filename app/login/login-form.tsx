'use client'

import { useTransition } from 'react'
import { AlertTriangleIcon, Loader2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useLanguage } from '@/components/i18n/language-provider'
import { signIn } from './actions'

export function LoginForm() {
  const [isPending, startTransition] = useTransition()
  const { t } = useLanguage()

  const error = typeof window === 'undefined'
    ? null
    : new URLSearchParams(window.location.search).get('error')
  const errorMessage = error
    ? error === 'missing'
      ? t('login.error.missing')
      : error === 'invalid'
        ? t('login.error.invalid')
        : null
    : null

  function handleSubmit(formData: FormData) {
    startTransition(async () => {
      await signIn(formData)
    })
  }

  return (
    <form action={handleSubmit} className="space-y-4">
      {errorMessage && (
        <Alert variant="destructive">
          <AlertTriangleIcon />
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      )}
      <div className="space-y-2">
        <Label htmlFor="email">{t('login.email')}</Label>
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
          <Label htmlFor="password">{t('login.password')}</Label>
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
        {isPending ? t('login.signingIn') : t('login.signIn')}
      </Button>
    </form>
  )
}
