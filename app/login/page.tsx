import { LoginForm } from './login-form'
import { YamchaLogo } from '@/components/yamcha-logo'
import { Badge } from '@/components/ui/badge'
import { ThemeToggle } from '@/components/theme-toggle'
import { getDictionary } from '@/lib/i18n/server'

export const metadata = { title: 'Sign in — Yamcha Corner' }

export default async function LoginPage() {
  const { t } = await getDictionary()

  return (
    <main className="grid min-h-screen lg:grid-cols-[70%_30%]">
      {/* Brand panel — hidden on small screens */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex">
        {/* Background image with overlay for text contrast */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[url('/ghcb-hero.jpg')] bg-cover bg-center"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/50 to-black/30"
        />

        <div className="relative flex items-center gap-3">
          <YamchaLogo className="size-8" />
          <span className="text-lg font-semibold">Yamcha Corner</span>
        </div>

        <div className="relative space-y-6">
          <h1 className="max-w-md text-4xl font-semibold tracking-tight text-white">
            {t('login.headline')}
          </h1>
          <p className="max-w-md text-sm leading-relaxed text-white/80">
            {t('login.subcopy')}
          </p>
          <div className="flex flex-wrap gap-2">
            <Badge
              variant="secondary"
              className="border border-white/20 bg-white/10 text-white backdrop-blur-sm"
            >
              {t('sidebar.inventory')}
            </Badge>
            <Badge
              variant="secondary"
              className="border border-white/20 bg-white/10 text-white backdrop-blur-sm"
            >
              {t('sidebar.sales')}
            </Badge>
            <Badge
              variant="secondary"
              className="border border-white/20 bg-white/10 text-white backdrop-blur-sm"
            >
              {t('sidebar.analytics')}
            </Badge>
            <Badge
              variant="secondary"
              className="border border-white/20 bg-white/10 text-white backdrop-blur-sm"
            >
              {t('sidebar.forecast')}
            </Badge>
          </div>
        </div>

        <p className="relative text-xs text-white/60">
          {t('login.copyright')}
        </p>
      </aside>

      {/* Login form panel */}
      <section className="relative flex items-center justify-center bg-background px-4 py-12">
        <div className="absolute right-4 top-4">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-sm animate-in fade-in-0 slide-in-from-bottom-4 space-y-8 duration-500">
          <div className="flex flex-col items-center gap-3 text-center lg:hidden">
            <YamchaLogo className="size-12" />
            <h1 className="text-2xl font-semibold tracking-tight">
              Yamcha Corner
            </h1>
          </div>
          <div className="space-y-2 text-center lg:text-left">
            <h2 className="text-2xl font-semibold tracking-tight">
              {t('login.welcome')}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t('login.signInToContinue')}
            </p>
          </div>
          <LoginForm />
        </div>
      </section>
    </main>
  )
}
