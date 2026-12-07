import 'server-only'
import { cookies } from 'next/headers'
import { en, type Dictionary } from '@/messages/en'
import { ms } from '@/messages/ms'
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  isLocale,
  type Locale,
} from '@/lib/i18n/locales'

// Server-side locale + dictionary access. Reads the cookie set by the
// setLocale server action; defaults to English for new visitors.

const DICTIONARIES: Record<Locale, Dictionary> = { en, ms }

export async function getLocale(): Promise<Locale> {
  const store = await cookies()
  const value = store.get(LOCALE_COOKIE)?.value
  return isLocale(value) ? value : DEFAULT_LOCALE
}

export async function getDictionary(): Promise<{
  locale: Locale
  t: (key: keyof Dictionary) => string
}> {
  const locale = await getLocale()
  const dictionary = DICTIONARIES[locale]
  return {
    locale,
    t: (key: keyof Dictionary) => dictionary[key] ?? en[key],
  }
}
