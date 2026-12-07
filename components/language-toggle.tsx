'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CheckIcon, LanguagesIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { setLocale } from '@/app/actions/locale'
import { useLanguage } from '@/components/i18n/language-provider'
import { LOCALES, LOCALE_LABELS, type Locale } from '@/lib/i18n/locales'

export function LanguageToggle() {
  const { locale, t } = useLanguage()
  const [isPending, startTransition] = useTransition()
  const router = useRouter()

  function handleSelect(next: Locale) {
    if (next === locale) return
    startTransition(async () => {
      await setLocale(next)
      router.refresh()
    })
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            disabled={isPending}
            aria-label={t('user.language')}
            className="gap-1.5 px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          />
        }
      >
        <LanguagesIcon className="size-4" />
        <span className="uppercase">{locale}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {LOCALES.map((option) => (
          <DropdownMenuItem key={option} onClick={() => handleSelect(option)}>
            {option === locale ? <CheckIcon /> : <span className="size-4" />}
            {LOCALE_LABELS[option]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
