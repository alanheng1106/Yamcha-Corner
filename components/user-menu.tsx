'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import {
  BellIcon,
  CheckIcon,
  ChevronsUpDownIcon,
  LanguagesIcon,
  LogOutIcon,
  MoonIcon,
  SunIcon,
  UserIcon,
} from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar'
import { signOut } from '@/app/actions'
import { setLocale } from '@/app/actions/locale'
import { useLanguage } from '@/components/i18n/language-provider'
import { LOCALES, LOCALE_LABELS, type Locale } from '@/lib/i18n/locales'
import type { AppUser } from '@/lib/auth'

export function UserMenu({ user }: { user: AppUser }) {
  const { isMobile } = useSidebar()
  const { resolvedTheme, setTheme } = useTheme()
  const { t, locale } = useLanguage()
  const [isPending, startTransition] = useTransition()
  const router = useRouter()

  const initials = user.displayName
    .split(/\s+/)
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()

  const isDark = resolvedTheme === 'dark'

  function handleSignOut() {
    startTransition(async () => {
      await signOut()
    })
  }

  function handleSetLocale(next: Locale) {
    startTransition(async () => {
      await setLocale(next)
      // Refresh so server components re-render with the new dictionary.
      router.refresh()
    })
  }

  const roleLabel =
    user.role === 'owner'
      ? t('user.role.owner')
      : user.role === 'staff'
        ? t('user.role.staff')
        : t('user.role.judge')

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                disabled={isPending}
                tooltip={user.displayName}
              />
            }
          >
            <Avatar className="size-8">
              <AvatarFallback className="text-xs font-medium">
                {initials || '?'}
              </AvatarFallback>
            </Avatar>
            <div className="grid leading-none">
              <span className="truncate text-sm font-medium">
                {user.displayName}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {roleLabel}
              </span>
            </div>
            <ChevronsUpDownIcon className="ml-auto size-4 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side={isMobile ? 'bottom' : 'right'}
            align="end"
            sideOffset={8}
            className="w-56"
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="p-0 font-normal">
                <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                  <Avatar className="size-8">
                    <AvatarFallback className="text-xs font-medium">
                      {initials || '?'}
                    </AvatarFallback>
                  </Avatar>
                  <div className="grid flex-1 leading-none">
                    <p className="truncate font-medium">{user.displayName}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {user.email}
                    </p>
                  </div>
                </div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => setTheme(isDark ? 'light' : 'dark')}>
                {isDark ? <SunIcon /> : <MoonIcon />}
                {isDark ? t('user.lightMode') : t('user.darkMode')}
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <LanguagesIcon />
                  {t('user.language')}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {LOCALES.map((option) => (
                    <DropdownMenuItem
                      key={option}
                      onClick={() => handleSetLocale(option)}
                    >
                      {option === locale ? <CheckIcon /> : <span />}
                      {LOCALE_LABELS[option]}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuItem disabled>
                <UserIcon />
                {t('user.account')}
              </DropdownMenuItem>
              <DropdownMenuItem disabled>
                <BellIcon />
                {t('user.notifications')}
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={handleSignOut}>
              <LogOutIcon />
              {isPending ? t('user.signingOut') : t('user.logOut')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
