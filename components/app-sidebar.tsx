'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useTheme } from 'next-themes'
import {
  LayoutDashboardIcon,
  PackageIcon,
  ShoppingCartIcon,
  ChartPieIcon,
  SparklesIcon,
  MoonIcon,
  CarrotIcon,
  BookOpenIcon,
  BoxesIcon,
  Trash2Icon,
  SproutIcon,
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

const NAV_ITEMS = [
  { title: 'Dashboard', href: '/', icon: LayoutDashboardIcon },
  { title: 'Products', href: '/products', icon: PackageIcon },
  { title: 'Sales', href: '/sales', icon: ShoppingCartIcon },
  { title: 'Analytics', href: '/analytics', icon: ChartPieIcon },
  { title: 'AI Forecast', href: '/forecast', icon: SparklesIcon },
]

// Person 3 inventory module (contract schema, dev-only route group)
const INVENTORY_ITEMS = [
  { title: 'Ingredients', href: '/ingredients', icon: CarrotIcon },
  { title: 'Recipes', href: '/recipes', icon: BookOpenIcon },
  { title: 'Inventory', href: '/inventory', icon: BoxesIcon },
  { title: 'Food Waste', href: '/waste', icon: Trash2Icon },
  { title: 'Waste Prediction', href: '/waste-prediction', icon: SproutIcon },
]

export function AppSidebar({ user }: { user: AppUser }) {
  const pathname = usePathname()
  const { resolvedTheme, setTheme } = useTheme()

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              tooltip="Yamcha Corner"
              render={<Link href="/" />}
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
          <SidebarGroupLabel>Application</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip="Toggle theme"
                  onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
                >
                  <MoonIcon />
                  <span>Toggle theme</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              {NAV_ITEMS.map((item) => (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton
                    tooltip={item.title}
                    isActive={
                      item.href === '/'
                        ? pathname === '/'
                        : pathname.startsWith(item.href)
                    }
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
          <SidebarGroupLabel>Inventory (Person 3)</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {INVENTORY_ITEMS.map((item) => (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton
                    tooltip={item.title}
                    isActive={pathname.startsWith(item.href)}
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
