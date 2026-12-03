import { LoginForm } from './login-form'
import { YamchaLogo } from '@/components/yamcha-logo'
import { Badge } from '@/components/ui/badge'

export const metadata = { title: 'Sign in — Yamcha Corner' }

export default function LoginPage() {
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      {/* Brand panel — hidden on small screens */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,--theme(--color-sidebar-accent/0.4),transparent_60%)]"
        />
        <div className="relative flex items-center gap-3">
          <YamchaLogo className="size-8" />
          <span className="text-lg font-semibold">Yamcha Corner</span>
        </div>

        <div className="relative space-y-6">
          <h1 className="max-w-md text-4xl font-semibold tracking-tight">
            Inventory, sales &amp; waste analytics — all in one corner.
          </h1>
          <p className="max-w-md text-sm leading-relaxed text-sidebar-foreground/70">
            Track stock in real time, record every sale, cut food waste with
            AI-powered forecasting. Built for the team that runs the kitchen.
          </p>
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary">Inventory</Badge>
            <Badge variant="secondary">Sales</Badge>
            <Badge variant="secondary">Analytics</Badge>
            <Badge variant="secondary">AI Forecast</Badge>
          </div>
        </div>

        <p className="relative text-xs text-sidebar-foreground/50">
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
