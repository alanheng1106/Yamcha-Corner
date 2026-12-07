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
import type { AppUser } from '@/lib/auth'

// Sidebar navigation, grouped by what the pages are for:
// Overview = home, Operations = daily stock & waste work,
// Intelligence = analytics and forecasting over recorded data.
const OVERVIEW_ITEMS = [
  { title: 'Dashboard', href: '/dashboard', icon: LayoutDashboardIcon },
]

const OPERATIONS_ITEMS = [
  { title: 'Products', href: '/products', icon: PackageIcon },
  { title: 'Recipes', href: '/recipes', icon: BookOpenIcon },
  { title: 'Inventory', href: '/inventory', icon: BoxesIcon },
  { title: 'Food Waste', href: '/waste', icon: Trash2Icon },
  { title: 'Purchasing', href: '/purchasing', icon: ShoppingCartIcon },
  { title: 'Expenses', href: '/expenses', icon: WalletIcon },
]

const INTELLIGENCE_ITEMS = [
  { title: 'Chat', href: '/chat', icon: MessagesSquareIcon },
  { title: 'Waste Prediction', href: '/waste-prediction', icon: SproutIcon },
  { title: 'Analytics', href: '/analytics', icon: ChartPieIcon },
  { title: 'AI Forecast', href: '/forecast', icon: SparklesIcon },
]

// Active-route check that avoids prefix collisions: /waste must not match
// /waste-prediction. A route is active only on an exact match or when the
// pathname continues with a segment boundary ( '/waste/...' ).
function isPathActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(href + '/')
}

export function AppSidebar({ user }: { user: AppUser }) {
  const pathname = usePathname()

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
                  Team workspace
                </span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Overview</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {OVERVIEW_ITEMS.map((item) => (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton
                    tooltip={item.title}
                    isActive={pathname === item.href}
                    render={<Link href={item.href} />}
                  >
                    <item.icon />
                    <span>{item.title}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Operations</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {OPERATIONS_ITEMS.map((item) => (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton
                    tooltip={item.title}
                    isActive={isPathActive(pathname, item.href)}
                    render={<Link href={item.href} />}
                  >
                    <item.icon />
                    <span>{item.title}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Intelligence</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {INTELLIGENCE_ITEMS.map((item) => (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton
                    tooltip={item.title}
                    isActive={isPathActive(pathname, item.href)}
                    render={<Link href={item.href} />}
                  >
                    <item.icon />
                    <span>{item.title}</span>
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
