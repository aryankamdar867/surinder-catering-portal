import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, ClipboardList, Plus, Users } from 'lucide-react'
import { useAuth } from '@/auth/AuthContext.js'
import Alert from '@/components/feedback/Alert.jsx'
import EmptyState from '@/components/feedback/EmptyState.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import ChipGroup from '@/components/ui/FilterChips.jsx'
import PageHeader from '@/components/ui/PageHeader.jsx'
import { eventTitle } from '@/constants/enquiry.js'
import { APPROVAL_STATUS, EVENT_SOURCES, PENDING_PRICING } from '@/constants/packages.js'
import { useAsync } from '@/hooks/useAsync.js'
import EnquiryStatusBadge from '@/pages/customer/enquiry/EnquiryStatusBadge.jsx'
import { listEvents } from '@/services/eventService.js'
import { formatEventDate } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'
import { stageOf } from '@/utils/eventForm.js'
import { formatCurrency } from '@/utils/format.js'

const STAGES = [
  ['new', 'New'],
  ['draft', 'Drafts'],
  ['action', 'Changes requested'],
  ['pending_approval', 'Pending approval'],
  ['approved', 'Approved & sent'],
  ['final', 'Final'],
]

export default function SalesDashboardPage() {
  const { user, profile } = useAuth()
  const { data, error, loading } = useAsync(() => listEvents({ assignedTo: user.id }), [user.id])
  const [stage, setStage] = useState('')
  const rows = (data ?? []).filter((e) => !stage || stageOf(e) === stage)
  const counts = Object.fromEntries(STAGES.map(([k]) => [k, (data ?? []).filter((e) => stageOf(e) === k).length]))

  return (
    <>
      <PageHeader
        eyebrow="Sales"
        title={`Hello, ${profile.full_name?.split(' ')[0] || 'there'}`}
        description="Your assigned events and walk-in / phone enquiries."
        actions={<Button to="/sales/events/new"><Plus className="size-4" aria-hidden="true" />New event</Button>}
      />
      {error && <Alert tone="error" className="mb-6">{getErrorMessage(error)}</Alert>}
      <div className="mb-5">
        <ChipGroup label="Show" options={STAGES.map(([k, l]) => [k, `${l} (${counts[k]})`])} value={stage} onChange={setStage} />
      </div>
      {loading && !data ? (
        <PageLoader label="Loading your events…" />
      ) : !rows.length ? (
        <EmptyState icon={ClipboardList} title={data?.length ? 'Nothing here' : 'Nothing assigned yet'} message="Events assigned to you, and events you create, appear here." />
      ) : (
        <ul className="space-y-3">
          {rows.map((e) => {
            const q = e.quotations?.[0]
            const v = q?.versions?.find((x) => x.status === 'draft') ?? q?.versions?.find((x) => x.status === 'sent')
            return (
              <li key={e.id}>
                <Link to={`/sales/enquiries/${e.id}`} className="block rounded-2xl border border-ivory-200 bg-ivory-50 p-4 shadow-card transition hover:border-maroon-600/50 hover:shadow-card-hover sm:p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink-900">{e.contact_name}</span>
                    <span className="text-ink-400">·</span>
                    <span className="text-ink-700">{eventTitle(e.event)}</span>
                    <EnquiryStatusBadge status={e.status} />
                    {q && <Badge tone={APPROVAL_STATUS[q.approval_status]?.tone}>{APPROVAL_STATUS[q.approval_status]?.label}</Badge>}
                    {v?.pricing_pending && <Badge tone="gold">{PENDING_PRICING}</Badge>}
                  </div>
                  <p className="mt-0.5 text-xs text-ink-400">{e.enquiry_number} · {EVENT_SOURCES[e.source]} · {e.functions.length} function{e.functions.length === 1 ? '' : 's'}</p>
                  <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-500">
                    <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-4 text-gold-600" aria-hidden="true" />{formatEventDate(e.event?.event_date)}</span>
                    <span className="inline-flex items-center gap-1.5"><Users className="size-4 text-gold-600" aria-hidden="true" />{e.event?.guest_count?.toLocaleString('en-IN')} guests</span>
                    {v && !v.pricing_pending && <span className="font-semibold text-ink-900">{formatCurrency(v.total_amount)}</span>}
                  </div>
                  {q?.review_message && ['changes_requested', 'rejected'].includes(q.approval_status) && <p className="mt-2 line-clamp-2 text-sm text-danger-700">Owner: “{q.review_message}”</p>}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
