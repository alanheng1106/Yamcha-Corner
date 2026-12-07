'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  LayoutDashboardIcon,
  PackageIcon,
  ChartPieIcon,
  SparklesIcon,
  BookOpenIcon,
  ShoppingCartIcon,
  BoxesIcon,
  Trash2Icon,
  WalletIcon,
  SproutIcon,
  MessagesSquareIcon,
} from 'lucide-react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from '@/components/ui/sidebar'
import { UserMenu } from '@/components/user-menu'
import { YamchaLogo } from '@/components/yamcha-logo'
import { useLanguage } from '@/components/i18n/language-provider'
import type { Dictionary } from '@/messages/en'
import type { AppUser } from '@/lib/auth'

type NavItem = {
  titleKey: keyof Dictionary
  href: string
  icon: typeof LayoutDashboardIcon
}

// Sidebar navigation, grouped by what the pages are for:
// Overview = home, Operations = daily stock & waste work,
// Intelligence = analytics and forecasting over recorded data.
// Labels come from the i18n dictionaries.
const OVERVIEW_ITEMS: NavItem[] = [
  { titleKey: 'sidebar.dashboard', href: '/dashboard', icon: LayoutDashboardIcon },
]

const OPERATIONS_ITEMS: NavItem[] = [
  { titleKey: 'sidebar.products', href: '/products', icon: PackageIcon },
  { titleKey: 'sidebar.recipes', href: '/recipes', icon: BookOpenIcon },
  { titleKey: 'sidebar.inventory', href: '/inventory', icon: BoxesIcon },
  { titleKey: 'sidebar.waste', href: '/waste', icon: Trash2Icon },
  { titleKey: 'sidebar.purchasing', href: '/purchasing', icon: ShoppingCartIcon },
  { titleKey: 'sidebar.expenses', href: '/expenses', icon: WalletIcon },
]

const INTELLIGENCE_ITEMS: NavItem[] = [
  { titleKey: 'sidebar.chat', href: '/chat', icon: MessagesSquareIcon },
  { titleKey: 'sidebar.wastePrediction', href: '/waste-prediction', icon: SproutIcon },
  { titleKey: 'sidebar.analytics', href: '/analytics', icon: ChartPieIcon },
  { titleKey: 'sidebar.forecast', href: '/forecast', icon: SparklesIcon },
]

// Active-route check that avoids prefix collisions: /waste must not match
// /waste-prediction. A route is active only on an exact match or when the
// pathname continues with a segment boundary ( '/waste/...' ).
function isPathActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(href + '/')
}

export function AppSidebar({ user }: { user: AppUser }) {
  const pathname = usePathname()
  const { t } = useLanguage()

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              tooltip="Yamcha Corner"
              render={<Link href="/dashboard" />}
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-accent">
                <YamchaLogo className="size-5" />
              </div>
              <div className="grid leading-none">
                <span className="text-sm font-semibold">Yamcha Corner</span>
                <span className="text-xs text-muted-foreground">
                  {t('app.workspace')}
                </span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>{t('sidebar.overview')}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {OVERVIEW_ITEMS.map((item) => (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton
                    tooltip={t(item.titleKey)}
                    isActive={pathname === item.href}
                    render={<Link href={item.href} />}
                  >
                    <item.icon />
                    <span>{t(item.titleKey)}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>{t('sidebar.operations')}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {OPERATIONS_ITEMS.map((item) => (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton
                    tooltip={t(item.titleKey)}
                    isActive={isPathActive(pathname, item.href)}
                    render={<Link href={item.href} />}
                  >
                    <item.icon />
                    <span>{t(item.titleKey)}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>{t('sidebar.intelligence')}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {INTELLIGENCE_ITEMS.map((item) => (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton
                    tooltip={t(item.titleKey)}
                    isActive={isPathActive(pathname, item.href)}
                    render={<Link href={item.href} />}
                  >
                    <item.icon />
                    <span>{t(item.titleKey)}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <UserMenu user={user} />
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  )
}
