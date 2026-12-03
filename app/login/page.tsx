import { LoginForm } from './login-form'
import { YamchaLogo } from '@/components/yamcha-logo'
import { Badge } from '@/components/ui/badge'

export const metadata = { title: 'Sign in — Yamcha Corner' }

export default function LoginPage() {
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
            Inventory, sales &amp; waste analytics — all in one corner.
          </h1>
          <p className="max-w-md text-sm leading-relaxed text-white/80">
            Track stock in real time, record every sale, cut food waste with
            AI-powered forecasting. Built for the team that runs the kitchen.
          </p>
          <div className="flex flex-wrap gap-2">
            <Badge
              variant="secondary"
              className="border border-white/20 bg-white/10 text-white backdrop-blur-sm"
            >
              Inventory
            </Badge>
            <Badge
              variant="secondary"
              className="border border-white/20 bg-white/10 text-white backdrop-blur-sm"
            >
              Sales
            </Badge>
            <Badge
              variant="secondary"
              className="border border-white/20 bg-white/10 text-white backdrop-blur-sm"
            >
              Analytics
            </Badge>
            <Badge
              variant="secondary"
              className="border border-white/20 bg-white/10 text-white backdrop-blur-sm"
            >
              AI Forecast
            </Badge>
          </div>
        </div>

        <p className="relative text-xs text-white/60">
          © 2026 Yamcha Corner
        </p>
      </aside>

      {/* Login form panel */}
      <section className="flex items-center justify-center bg-background px-4 py-12">
        <div className="w-full max-w-sm space-y-8">
          <div className="flex flex-col items-center gap-3 text-center lg:hidden">
            <YamchaLogo className="size-12" />
            <h1 className="text-2xl font-semibold tracking-tight">
              Yamcha Corner
            </h1>
          </div>
          <div className="space-y-2 text-center lg:text-left">
            <h2 className="text-2xl font-semibold tracking-tight">
              Welcome back
            </h2>
            <p className="text-sm text-muted-foreground">
              Sign in to your team account to continue.
            </p>
          </div>
          <LoginForm />
          <p className="text-center text-xs text-muted-foreground lg:text-left">
            Accounts are created by the admin — public sign-up is disabled.
          </p>
        </div>
      </section>
    </main>
  )
}
