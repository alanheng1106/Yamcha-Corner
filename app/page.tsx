import { redirect } from 'next/navigation'

// Root redirects to the dashboard (or login if signed out — the
// dashboard layout's getCurrentUser handles that).
export default function RootPage() {
  redirect('/dashboard')
}
