import { SproutIcon } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { EmptyState } from '@/components/empty-state'

export const metadata = { title: 'Waste Prediction | Yamcha Corner' }

export default function Page() {
  return (
    <div className="space-y-6">
      <PageHeader title="Waste Prediction" />
      <EmptyState
        icon={SproutIcon}
        title="Waste Prediction"
        description="The waste prediction feature will be built here in Step 13."
      />
    </div>
  )
}
