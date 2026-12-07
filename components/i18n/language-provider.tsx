'use client'

import { createContext, useContext } from 'react'
import { en, type Dictionary } from '@/messages/en'
import { ms } from '@/messages/ms'
import { DEFAULT_LOCALE, type Locale } from '@/lib/i18n/locales'

// Client-side dictionary access. The locale is fixed per page load (from
// the cookie via the root layout); switching it goes through the
// setLocale server action + router.refresh().

const DICTIONARIES: Record<Locale, Dictionary> = { en, ms }

type LanguageContextValue = {
  locale: Locale
  t: (key: keyof Dictionary) => string
}

const LanguageContext = createContext<LanguageContextValue>({
  locale: DEFAULT_LOCALE,
  t: (key) => en[key],
})

export function LanguageProvider({
  locale,
  children,
}: {
  locale: Locale
  children: React.ReactNode
}) {
  const dictionary = DICTIONARIES[locale] ?? en
  const value: LanguageContextValue = {
    locale,
    t: (key) => dictionary[key] ?? en[key],
  }
  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  )
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext)
}
