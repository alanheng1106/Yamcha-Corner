// Locale definitions shared by server and client. The active locale is
// stored in the 'locale' cookie (see app/actions/locale.ts) — no URL
// restructuring, so all routes stay monolingual-neutral.

export const LOCALES = ['en', 'ms'] as const
export type Locale = (typeof LOCALES)[number]

export const DEFAULT_LOCALE: Locale = 'en'
export const LOCALE_COOKIE = 'locale'

export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'English',
  ms: 'Bahasa Melayu',
}

export function isLocale(value: string | undefined | null): value is Locale {
  return value === 'en' || value === 'ms'
}
