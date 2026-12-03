import { CheckIcon } from 'lucide-react'
import { LoginForm } from './login-form'
import { YamchaLogo } from '@/components/yamcha-logo'
import { Badge } from '@/components/ui/badge'

export const metadata = { title: 'Sign in — Yamcha Corner' }

const FEATURES = [
  'Real-time inventory & low-stock alerts',
  'Sales and financial analytics dashboard',
  'Food waste tracking with cost impact',
  'AI-powered demand & waste forecasting',
]

export default function LoginPage() {
  return (
    <main className="grid min-h-screen lg:grid-cols-[70%_30%]">
      {/* Brand panel — hidden on small screens */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-12 text-sidebar-foreground lg:flex">
        {/* Background image with overlay for text contrast */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[url('/ghcb-hero.jpg')] bg-cover bg-center"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/55 to-black/30"
        />

        <div className="relative flex items-center gap-3">
          <YamchaLogo className="size-10" />
          <span className="text-xl font-semibold">Yamcha Corner</span>
        </div>

        {/* Vertically centered marketing content fills the panel's middle */}
        <div className="relative space-y-8 py-8">
          <h1 className="max-w-2xl text-5xl font-semibold tracking-tight text-white">
            Inventory, sales &amp; waste analytics — all in one corner.
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-white/80">
            Track stock in real time, record every sale, cut food waste with
            AI-powered forecasting. Built for the team that runs the kitchen.
          </p>
          <ul className="grid max-w-xl gap-3 sm:grid-cols-2">
            {FEATURES.map((feature) => (
              <li key={feature} className="flex items-center gap-2 text-sm text-white/90">
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-white/15 backdrop-blur-sm">
                  <CheckIcon className="size-3.5 text-white" />
                </span>
                {feature}
              </li>
            ))}
          </ul>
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

        <div className="relative">
          <p className="text-lg font-semibold text-white">© 2026 Yamcha Corner</p>
          <p className="text-sm text-white/60">
            Fresh data, less waste, better margins.
          </p>
        </div>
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
        </div>
      </section>
    </main>
  )
}
