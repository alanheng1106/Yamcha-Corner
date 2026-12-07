'use server'

import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import {
  LOCALE_COOKIE,
  isLocale,
  type Locale,
} from '@/lib/i18n/locales'

// Sets the locale cookie and revalidates the current path so server
// components re-render in the new language.
export async function setLocale(locale: string): Promise<void> {
  if (!isLocale(locale)) return

  const store = await cookies()
  store.set(LOCALE_COOKIE, locale, {
    path: '/',
    // One year: language choice is long-lived.
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
  })

  revalidatePath('/', 'layout')
}

export type { Locale }
