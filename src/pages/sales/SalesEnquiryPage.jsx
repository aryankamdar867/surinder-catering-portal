import { useParams } from 'react-router-dom'
import { ArrowLeft, FileQuestion, Mail, Pencil, Phone, TriangleAlert } from 'lucide-react'
import FunctionsSummary from '@/components/events/FunctionsSummary.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import StatusScreen from '@/components/feedback/StatusScreen.jsx'
import PaymentsCard from '@/components/payments/PaymentsCard.jsx'
import PackageQuotationPanel from '@/components/quotation/PackageQuotationPanel.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import PageHeader from '@/components/ui/PageHeader.jsx'
import { SERVICE_TYPES, eventTitle } from '@/constants/enquiry.js'
import { EVENT_SOURCES } from '@/constants/packages.js'
import { useAsync } from '@/hooks/useAsync.js'
import EnquiryStatusBadge from '@/pages/customer/enquiry/EnquiryStatusBadge.jsx'
import { DetailList } from '@/pages/customer/enquiry/ReviewStep.jsx'
import { getEvent } from '@/services/eventService.js'
import { formatEventDate } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatDate } from '@/utils/format.js'

const EDITABLE = ['submitted', 'under_review', 'quoted']

/** One assigned event: customer, functions, quotation workflow and payments (read-only). */
export default function SalesEnquiryPage() {
  const { id } = useParams()
  const { data: event, error, loading, reload, setData } = useAsync(() => getEvent(id), [id])

  if (loading && !event) return <PageLoader label="Loading event…" />
  if (error && !event) {
    const missing = error.code === 'PGRST116'
    return (
      <StatusScreen
        icon={missing ? FileQuestion : TriangleAlert}
        tone={missing ? 'neutral' : 'error'}
        title={missing ? 'Event not found' : "Couldn't load this event"}
        message={missing ? 'It may not be assigned to you any more, or the link is wrong.' : getErrorMessage(error)}
        actions={<>{!missing && <Button onClick={reload}>Try again</Button>}<Button to="/sales" variant="secondary">My events</Button></>}
      />
    )
  }

  const e = event.event
  const c = event.customer
  return (
    <>
      <Button to="/sales" variant="ghost" size="sm" className="-ml-3 mb-4">
        <ArrowLeft className="size-4" aria-hidden="true" />
        My events
      </Button>
      <PageHeader
        eyebrow={event.enquiry_number}
        title={`${event.contact_name} · ${eventTitle(e)}`}
        description={`${formatEventDate(e?.event_date)} · ${e?.guest_count?.toLocaleString('en-IN')} guests · ${EVENT_SOURCES[event.source] ?? event.source}${event.assigned_at ? ` · assigned ${formatDate(event.assigned_at)}` : ''}`}
        actions={EDITABLE.includes(event.status) && (
          <Button to={`/sales/enquiries/${event.id}/edit`} size="sm" variant="secondary">
            <Pencil className="size-4" aria-hidden="true" />
            Edit event
          </Button>
        )}
      />
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <EnquiryStatusBadge status={event.status} />
        {event.status === 'confirmed' && <Badge tone="success">Final</Badge>}
        <a href={`tel:${event.contact_phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-maroon-700 hover:underline"><Phone className="size-4" aria-hidden="true" />{event.contact_phone}</a>
        {event.contact_email && <a href={`mailto:${event.contact_email}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-maroon-700 hover:underline"><Mail className="size-4" aria-hidden="true" />{event.contact_email}</a>}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <PackageQuotationPanel event={event} role="salesperson" onChanged={async () => setData(await getEvent(event.id))} />
          <FunctionsSummary functions={event.functions} />
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Customer" />
            <CardBody>
              <DetailList items={[['Name', c?.full_name ?? event.contact_name], ['Phone', c?.phone ?? event.contact_phone], ['Email', c?.email ?? event.contact_email], ['Company', c?.company_name ?? event.company_name], ['Address', c?.address, true]]} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Event" />
            <CardBody>
              <DetailList items={[['Location', [e?.venue_name, e?.venue_address].filter(Boolean).join('\n'), true], ['Service', SERVICE_TYPES[e?.service_type]?.label], ['Dietary needs', e?.dietary_requirements, true], ['Instructions', e?.special_instructions, true]]} />
            </CardBody>
          </Card>
          <PaymentsCard enquiryId={event.id} canRecord={false} />
        </div>
      </div>
    </>
  )
}
