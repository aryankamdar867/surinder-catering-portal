import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ClipboardCheck } from 'lucide-react'
import Alert from '@/components/feedback/Alert.jsx'
import EmptyState from '@/components/feedback/EmptyState.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import Badge from '@/components/ui/Badge.jsx'
import ChipGroup from '@/components/ui/FilterChips.jsx'
import PageHeader from '@/components/ui/PageHeader.jsx'
import { eventTitle } from '@/constants/enquiry.js'
import { APPROVAL_STATUS, EVENT_SOURCES, PENDING_PRICING } from '@/constants/packages.js'
import { useAsync } from '@/hooks/useAsync.js'
import EnquiryStatusBadge from '@/pages/customer/enquiry/EnquiryStatusBadge.jsx'
import { listEvents } from '@/services/eventService.js'
import { formatEventDate } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'
import { QUEUES, queueOf } from '@/utils/eventForm.js'
import { formatCurrency } from '@/utils/format.js'

export default function ApprovalsPage() {
  const { data, error, loading } = useAsync(() => listEvents(), [])
  const [queue, setQueue] = useState('pending')
  const counts = Object.fromEntries(QUEUES.map(([k]) => [k, (data ?? []).filter((e) => queueOf(e) === k).length]))
  const rows = (data ?? []).filter((e) => queueOf(e) === queue)

  return (
    <>
      <PageHeader eyebrow="Workflow" title="Approvals & pipeline" description="Every event by where it is in the workflow. Open one to review, price, approve or request changes." />
      {error && <Alert tone="error" className="mb-6">{getErrorMessage(error)}</Alert>}
      <div className="mb-5"><ChipGroup label="Queue" options={QUEUES.map(([k, l]) => [k, `${l} (${counts[k]})`])} value={queue} onChange={(v) => setQueue(v || 'pending')} /></div>
      {loading && !data ? <PageLoader /> : rows.length === 0 ? (
        <EmptyState icon={ClipboardCheck} title="Nothing in this queue" />
      ) : (
        <ul className="space-y-3">
          {rows.map((e) => {
            const q = e.quotations?.[0]
            const v = q?.versions?.find((x) => x.status === 'draft') ?? q?.versions?.find((x) => x.status === 'sent')
            return (
              <li key={e.id}>
                <Link to={q && ['pending', 'pricing', 'changes', 'rejected', 'draft'].includes(queue) ? `/admin/quotations/${q.id}` : `/admin/enquiries/${e.id}`} className="block rounded-2xl border border-ivory-200 bg-ivory-50 p-4 shadow-card transition hover:border-maroon-600/50 hover:shadow-card-hover">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink-900">{e.contact_name}</span>
                    <span className="text-ink-700">· {eventTitle(e.event)}</span>
                    <EnquiryStatusBadge status={e.status} />
                    {q && <Badge tone={APPROVAL_STATUS[q.approval_status]?.tone}>{APPROVAL_STATUS[q.approval_status]?.label}</Badge>}
                  </div>
                  <p className="mt-1 text-sm text-ink-500">
                    {e.enquiry_number} · {EVENT_SOURCES[e.source]} · {formatEventDate(e.event?.event_date)} · {e.functions.length} function(s)
                    {v && ` · ${v.pricing_pending ? PENDING_PRICING : formatCurrency(v.total_amount)}`}
                  </p>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
