import { redirect } from 'next/navigation'

// Root redirects to the dashboard (the proxy auto-signs visitors in as the
// demo user before this runs).
export default function RootPage() {
  redirect('/dashboard')
}
