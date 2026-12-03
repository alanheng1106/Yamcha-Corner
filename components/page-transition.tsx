'use client'

import { usePathname } from 'next/navigation'

// Page-transition wrapper: re-keys on the pathname so every route change
// replays the entrance animation. Children render inside it; the dashboard
// layout uses this around its main content.
export function PageTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()

  return (
    <div key={pathname} className="animate-in fade-in-0 slide-in-from-bottom-2 duration-300">
      {children}
    </div>
  )
}
