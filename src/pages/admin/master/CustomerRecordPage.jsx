import { useEffect, useRef } from 'react'
import { useLocation, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, CalendarDays, ChevronDown, ExternalLink, FileQuestion, TriangleAlert } from 'lucide-react'
import EmptyState from '@/components/feedback/EmptyState.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import StatusScreen from '@/components/feedback/StatusScreen.jsx'
import { NegotiationStatusBadge, NegotiationTimeline } from '@/components/quotation/NegotiationHistory.jsx'
import { QuotationStatusBadge } from '@/components/quotation/QuotationDocument.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import PageHeader from '@/components/ui/PageHeader.jsx'
import { QUANTITY_UNITS } from '@/constants/catalogue.js'
import { BUDGET_FLEXIBILITY, ENQUIRY_STATUS, SERVICE_TYPES, eventTitle } from '@/constants/enquiry.js'
import { PAYMENT_STATUS, paymentStatus } from '@/export/master.js'
import { useAsync } from '@/hooks/useAsync.js'
import WhatsappCard from '@/pages/admin/enquiries/WhatsappCard.jsx'
import EnquiryStatusBadge from '@/pages/customer/enquiry/EnquiryStatusBadge.jsx'
import { DetailList } from '@/pages/customer/enquiry/ReviewStep.jsx'
import { getCustomerRecord } from '@/services/adminEnquiryService.js'
import { priceLabel } from '@/utils/catalogue.js'
import { formatEventDate, formatTime } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatCurrency, formatDate, formatDateTime } from '@/utils/format.js'
import { currentVersion, displayStatus } from '@/utils/quotation.js'

// Read-only: everything held about one customer. Changes are made on the enquiry and quotation pages.

const VERSION_STATUS = { draft: 'Draft', sent: 'Sent', superseded: 'Replaced' }
const money = (v) => (v === null || v === undefined ? null : formatCurrency(v))

function Section({ title, children }) {
  return (
    <section>
      <h3 className="mb-3 font-sans text-sm font-semibold tracking-normal text-forest-900">{title}</h3>
      {children}
    </section>
  )
}

function DishList({ items, empty }) {
  if (!items.length) return <p className="text-sm text-ink-500">{empty}</p>
  return (
    <ul className="divide-y divide-ivory-200 text-sm">
      {items.map((i) => (
        <li key={i.id} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-2">
          <span className="min-w-0">
            <span className="font-medium text-ink-900">{i.dish_name}</span>
            {i.category_name && <span className="text-ink-500"> · {i.category_name}</span>}
          </span>
          <span className="text-ink-500">
            {Number(i.quantity).toLocaleString('en-IN')} {QUANTITY_UNITS[i.pricing_unit] ?? ''} × {priceLabel(i.unit_price, i.pricing_unit)}
          </span>
        </li>
      ))}
    </ul>
  )
}

function Quotation({ quotation: q }) {
  const current = currentVersion(q)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-ink-900">{q.quotation_number}</span>
        <QuotationStatusBadge status={displayStatus(q)} />
        <NegotiationStatusBadge entries={q.negotiations} />
        <Button to={`/admin/quotations/${q.id}`} variant="ghost" size="sm">
          <ExternalLink className="size-4" aria-hidden="true" />
          Open quotation
        </Button>
      </div>
      <DetailList
        items={[
          ['Total', money(current?.total_amount)],
          ['Valid until', current && formatEventDate(current.valid_until)],
          ['Advance payable', money(current?.advance_amount)],
          ['Balance payable', money(current?.balance_amount)],
          ['Payment status', PAYMENT_STATUS[paymentStatus(q)].label],
          ['Customer replied', q.responded_at && formatDateTime(q.responded_at)],
          ['Customer note', q.customer_response_note, true],
        ]}
      />
      <ul className="space-y-1 text-sm text-ink-500" aria-label="Quotation versions">
        {q.versions.map((v) => (
          <li key={v.id}>
            Version {v.version_number} · {VERSION_STATUS[v.status] ?? v.status}
            {v.sent_at && ` ${formatDate(v.sent_at)}`} · {formatCurrency(v.total_amount)}
          </li>
        ))}
      </ul>
      {q.negotiations.length > 0 && (
        <div>
          <p className="mb-3 text-sm font-medium text-ink-700">Negotiation history</p>
          <NegotiationTimeline quotation={q} viewer="admin" />
        </div>
      )}
      {current && (
        <div>
          <p className="mb-1 text-sm font-medium text-ink-700">Quoted menu (version {current.version_number})</p>
          <DishList items={current.items} empty="No dishes listed." />
        </div>
      )}
    </div>
  )
}

function EventRecord({ enquiry, open, target }) {
  const e = enquiry.event
  const ref = useRef(null)
  useEffect(() => {
    if (target) ref.current?.scrollIntoView({ block: 'start' })
  }, [target])

  return (
    <Card as="details" ref={ref} open={open} className="group scroll-mt-20">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-5 py-4 sm:px-6 [&::-webkit-details-marker]:hidden">
        <h2 className="font-sans text-base font-semibold tracking-normal text-ink-900">{eventTitle(e)}</h2>
        <EnquiryStatusBadge status={enquiry.status} />
        <span className="text-sm text-ink-500">
          {formatEventDate(e?.event_date)} · {enquiry.enquiry_number}
        </span>
        <ChevronDown className="ml-auto size-5 text-ink-400 transition group-open:rotate-180" aria-hidden="true" />
      </summary>
      <CardBody className="space-y-7 border-t border-ivory-200">
        <Button to={`/admin/enquiries/${enquiry.id}`} variant="secondary" size="sm">
          <ExternalLink className="size-4" aria-hidden="true" />
          Open enquiry
        </Button>

        <Section title="Event">
          <DetailList
            items={[
              ['Date', `${formatEventDate(e?.event_date)}${e?.event_time ? ` · ${formatTime(e.event_time)}` : ''}`],
              ['Guests', e?.guest_count?.toLocaleString('en-IN')],
              ['Service', SERVICE_TYPES[e?.service_type]?.label],
              ['Received', formatDateTime(enquiry.submitted_at)],
              ['Venue', [e?.venue_name, e?.venue_address].filter(Boolean).join('\n'), true],
              ['Cuisines', e?.cuisine_preferences?.join(', '), true],
              ['Dietary requirements', e?.dietary_requirements, true],
              ['Special instructions', e?.special_instructions, true],
            ]}
          />
        </Section>

        <Section title="Contact & budget for this event">
          <DetailList
            items={[
              ['Contact', enquiry.contact_name],
              ['Phone', enquiry.contact_phone],
              ['Email', enquiry.contact_email],
              ['Company', enquiry.company_name],
              ['GST number', enquiry.gst_number],
              ['Billing address', enquiry.address, true],
              ['Total budget', money(enquiry.total_budget)],
              ['Per-person budget', money(enquiry.per_person_budget)],
              ['Budget flexibility', BUDGET_FLEXIBILITY[enquiry.budget_flexibility]?.label],
            ]}
          />
        </Section>

        <Section title="Menu chosen by the customer">
          <DishList items={enquiry.menu} empty="The customer didn't choose any dishes." />
        </Section>

        <Section title="Quotation & payment">
          {enquiry.quotations.length ? (
            <div className="space-y-6">{enquiry.quotations.map((q) => <Quotation key={q.id} quotation={q} />)}</div>
          ) : (
            <p className="text-sm text-ink-500">No quotation was prepared.</p>
          )}
        </Section>

        <Section title="Status history">
          <ol className="space-y-1.5 text-sm text-ink-500">
            {enquiry.history.map((h) => (
              <li key={h.id}>
                <span className="font-medium text-ink-900">{ENQUIRY_STATUS[h.to_status]?.label ?? h.to_status}</span> ·{' '}
                {formatDateTime(h.created_at)}
                {h.by && ` · ${h.by.role === 'admin' ? h.by.full_name || 'Owner' : 'Customer'}`}
              </li>
            ))}
          </ol>
        </Section>

        {enquiry.notes.length > 0 && (
          <Section title="Internal notes">
            <ul className="space-y-3 text-sm">
              {enquiry.notes.map((n) => (
                <li key={n.id}>
                  <p className="whitespace-pre-line break-words text-ink-900">{n.body}</p>
                  <p className="text-xs text-ink-500">
                    {n.author?.full_name || n.author?.email || 'System'} · {formatDateTime(n.created_at)}
                  </p>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </CardBody>
    </Card>
  )
}

export default function CustomerRecordPage() {
  const { customerId } = useParams()
  const [params] = useSearchParams()
  const { state } = useLocation()
  const { data, error, loading, reload } = useAsync(() => getCustomerRecord(customerId), [customerId])
  const back = `/admin/master${state?.search ? `?${state.search}` : ''}`

  if (loading) return <PageLoader label="Loading customer record…" />
  if (error) {
    const missing = error.code === 'PGRST116'
    return (
      <StatusScreen
        icon={missing ? FileQuestion : TriangleAlert}
        tone={missing ? 'neutral' : 'error'}
        title={missing ? 'Customer not found' : "Couldn't load this customer"}
        message={missing ? 'The account may have been removed, or the link is wrong.' : getErrorMessage(error)}
        actions={
          <>
            {!missing && <Button onClick={reload}>Try again</Button>}
            <Button to={back} variant="secondary">Customer & Event Master</Button>
          </>
        }
      />
    )
  }

  const { customer: c, enquiries } = data
  const selected = params.get('event')
  const count = `${enquiries.length} ${enquiries.length === 1 ? 'event' : 'events'}`

  return (
    <>
      <Button to={back} variant="ghost" size="sm" className="-ml-3 mb-4">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Customer & Event Master
      </Button>
      <PageHeader
        eyebrow="Customer record"
        title={c.full_name || c.email}
        description={`${count} · registered ${formatDate(c.created_at)}. Read-only.`}
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6 lg:order-2">
          <Card>
            <CardHeader title="Customer details" action={c.role === 'admin' && <Badge className="self-start">Owner account</Badge>} />
            <CardBody>
              <DetailList
                items={[
                  ['Email', c.email, true],
                  ['Phone', c.phone || '—', true],
                  ['Company', c.company_name, true],
                  ['GST number', c.gst_number, true],
                  ['Address', c.address, true],
                  ['Profile updated', formatDateTime(c.updated_at), true],
                ]}
              />
            </CardBody>
          </Card>
          <WhatsappCard customer={c} />
        </div>

        <div className="min-w-0 space-y-4">
          {enquiries.length === 0 ? (
            <EmptyState icon={CalendarDays} title="No events yet" message="This customer has registered but hasn't sent an enquiry." />
          ) : (
            enquiries.map((e) => (
              <EventRecord key={e.id} enquiry={e} open={selected ? selected === e.id : enquiries.length === 1} target={selected === e.id} />
            ))
          )}
        </div>
      </div>
    </>
  )
}
