import { Trash2Icon } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { EmptyState } from '@/components/empty-state'

export const metadata = { title: 'Food Waste | Yamcha Corner' }

export default function Page() {
  return (
    <div className="space-y-6">
      <PageHeader title="Food Waste" />
      <EmptyState
        icon={Trash2Icon}
        title="Food Waste"
        description="Waste logging and history will be built here in Step 10."
      />
    </div>
  )
}
