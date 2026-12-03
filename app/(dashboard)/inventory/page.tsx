import { BoxesIcon } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { EmptyState } from '@/components/empty-state'

export const metadata = { title: 'Inventory | Yamcha Corner' }

export default function Page() {
  return (
    <div className="space-y-6">
      <PageHeader title="Inventory" />
      <EmptyState
        icon={BoxesIcon}
        title="Inventory"
        description="Stock in / out / adjustments and movement history will be built here in Step 10."
      />
    </div>
  )
}
