import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  ChefHat,
  FilePlus2,
  FileQuestion,
  FileText,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Scale,
  StickyNote,
  TriangleAlert,
  Users,
  UtensilsCrossed,
} from 'lucide-react'
import { toast } from 'sonner'
import DietMark from '@/components/catalogue/DietMark.jsx'
import DishClusters from '@/components/events/DishClusters.jsx'
import FunctionsSummary from '@/components/events/FunctionsSummary.jsx'
import Alert from '@/components/feedback/Alert.jsx'
import ConfirmDialog from '@/components/feedback/ConfirmDialog.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import StatusScreen from '@/components/feedback/StatusScreen.jsx'
import PaymentsCard from '@/components/payments/PaymentsCard.jsx'
import { NegotiationStatusBadge } from '@/components/quotation/NegotiationHistory.jsx'
import { QuotationStatusBadge } from '@/components/quotation/QuotationDocument.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import PageHeader from '@/components/ui/PageHeader.jsx'
import { QUANTITY_UNITS } from '@/constants/catalogue.js'
import { BUDGET_FLEXIBILITY, ENQUIRY_STATUS, SERVICE_TYPES, eventTitle } from '@/constants/enquiry.js'
import { APPROVAL_STATUS, EVENT_SOURCES } from '@/constants/packages.js'
import { ENQUIRY_ACTIONS, ENQUIRY_ACTION_COPY } from '@/constants/quotation.js'
import { useAsync } from '@/hooks/useAsync.js'
import EnquiryStatusBadge from '@/pages/customer/enquiry/EnquiryStatusBadge.jsx'
import { DetailList } from '@/pages/customer/enquiry/ReviewStep.jsx'
import { getAdminEnquiry, setEnquiryStatus } from '@/services/adminEnquiryService.js'
import { createQuotation } from '@/services/quotationService.js'
import { priceLabel } from '@/utils/catalogue.js'
import { cn } from '@/utils/cn.js'
import { formatEventDate, formatTime, todayInIndia } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatCurrency, formatDate } from '@/utils/format.js'
import { isExpired } from '@/utils/quotation.js'
import { WHATSAPP_LINK_ATTRS, buildWhatsAppLink, normaliseIndianMobile } from '@/utils/whatsapp.js'
import AdminNotes from './AdminNotes.jsx'
import AssignmentCard from './AssignmentCard.jsx'
import WhatsappCard from './WhatsappCard.jsx'

const timestamp = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const QUOTABLE = ['submitted', 'under_review']

function ExpiryUrgencyBadge({ quoteStatus, validUntil }) {
  if (!validUntil || quoteStatus === 'accepted') return null
  const today = todayInIndia()
  if (validUntil < today) return <Badge tone="danger">Expired</Badge>
  if (validUntil === today) {
    return (
      <Badge tone="gold" className="border-amber-700/40 bg-amber-50 text-[#7c3f00]">
        Expires today
      </Badge>
    )
  }
  return null
}

function QuotationCard({ enquiry, onCreate, creating }) {
  const quote = enquiry.quotations[0]

  if (!quote) {
    return (
      <Card>
        <CardHeader title="Quotation" />
        <CardBody>
          {QUOTABLE.includes(enquiry.status) ? (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-ink-500">
                Start a quotation from this enquiry. {enquiry.menu.length > 0 ? 'The requested dishes are added for you.' : 'The customer did not choose dishes, so you will build the menu.'}
              </p>
              <Button onClick={onCreate} loading={creating}>
                <FilePlus2 className="size-4" aria-hidden="true" />
                Create quotation
              </Button>
            </div>
          ) : (
            <p className="text-sm text-ink-500">No quotation was prepared for this enquiry.</p>
          )}
        </CardBody>
      </Card>
    )
  }

  const current = quote.versions.find((v) => v.id === quote.current_version_id)
  const draft = quote.versions.find((v) => v.status === 'draft')
  const status = quote.status === 'sent' && isExpired(current) ? 'expired' : quote.status

  return (
    <Card>
      <CardHeader
        title="Quotation"
        action={
          <Button to={`/admin/quotations/${quote.id}`} size="sm">
            <FileText className="size-4" aria-hidden="true" />
            {draft ? 'Continue editing' : 'Open quotation'}
          </Button>
        }
      />
      <CardBody className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-ink-900">{quote.quotation_number}</span>
          <QuotationStatusBadge status={status} />
          {quote.approval_status && <Badge tone={APPROVAL_STATUS[quote.approval_status]?.tone}>{APPROVAL_STATUS[quote.approval_status]?.label}</Badge>}
          <NegotiationStatusBadge entries={quote.negotiations} />
          {draft && quote.status !== 'draft' && <Badge>Revision {draft.version_number} in draft</Badge>}
        </div>
        {current ? (
          <div className="flex flex-wrap items-center gap-2 text-ink-500">
            <span>
              Version {current.version_number} sent {formatDate(current.sent_at)} ·{' '}
              <span className="font-semibold text-ink-900">{formatCurrency(current.total_amount)}</span> · valid until{' '}
              {formatEventDate(current.valid_until)}
            </span>
            <ExpiryUrgencyBadge quoteStatus={quote.status} validUntil={current.valid_until} />
          </div>
        ) : (
          <p className="text-ink-500">Not sent to the customer yet.</p>
        )}
        {quote.responded_at && ['accepted', 'rejected'].includes(quote.status) && (
          <Alert tone={quote.status === 'accepted' ? 'success' : 'warning'}>
            Customer {quote.status === 'accepted' ? 'accepted' : 'declined'} on {formatDate(quote.responded_at)}.
            {quote.customer_response_note && <span className="mt-1 block italic">“{quote.customer_response_note}”</span>}
          </Alert>
        )}
      </CardBody>
    </Card>
  )
}

const EDITABLE = ['submitted', 'under_review', 'quoted']

/** One unified bordered fact box inside Event details. */
function Fact({ icon: Icon, label, children, emphasis = false, className }) {
  return (
    <div className={cn('rounded-xl border border-ivory-200 bg-ivory-100/70 px-4 py-3', className)}>
      <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-ink-400">
        {Icon && <Icon className="size-3.5 shrink-0 text-gold-600" aria-hidden="true" />}
        {label}
      </dt>
      <dd className={cn('mt-1 whitespace-pre-line break-words text-ink-900', emphasis ? 'text-2xl font-bold text-maroon-800' : 'text-sm font-semibold')}>{children}</dd>
    </div>
  )
}

/** Event details: all event facts, venue, dietary needs, preferences, and flexibility in unified boxes. */
function EventDetailsCard({ enquiry, event: e }) {
  const venue = [e?.venue_name, e?.venue_address].filter(Boolean).join('\n')
  const cuisines = e?.cuisine_preferences?.join(', ')
  const dietary = e?.dietary_requirements
  const flexibility = BUDGET_FLEXIBILITY[enquiry.budget_flexibility]?.label
  const instructions = e?.special_instructions
  const hasSecondary = Boolean(venue || cuisines || dietary || flexibility || instructions)

  return (
    <Card>
      <CardHeader
        title="Event details"
        description={eventTitle(e)}
        action={
          EDITABLE.includes(enquiry.status) && (
            <Button to={`/admin/enquiries/${enquiry.id}/edit`} size="sm">
              <Pencil className="size-4" aria-hidden="true" />
              Edit event
            </Button>
          )
        }
      />
      <CardBody className="space-y-3">
        <dl className="grid gap-3 sm:grid-cols-3">
          <Fact icon={CalendarDays} label="Date">
            {formatEventDate(e?.event_date)}
            {e?.event_time && <span className="block font-medium text-ink-500">{formatTime(e.event_time)}</span>}
          </Fact>
          <Fact icon={Users} label="Guests" emphasis>
            {e?.guest_count?.toLocaleString('en-IN') ?? '—'}
          </Fact>
          <Fact icon={UtensilsCrossed} label="Service">
            {SERVICE_TYPES[e?.service_type]?.label ?? '—'}
          </Fact>
        </dl>

        {hasSecondary && (
          <dl className="grid gap-3 sm:grid-cols-2">
            {venue && (
              <Fact icon={MapPin} label="Venue" className="sm:col-span-2">
                {venue}
              </Fact>
            )}
            {dietary && (
              <Fact icon={AlertTriangle} label="Dietary requirements">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-700/35 bg-amber-50 px-2.5 py-1 text-sm font-semibold text-[#7c3f00]">
                  {dietary}
                </span>
              </Fact>
            )}
            {cuisines && (
              <Fact icon={ChefHat} label="Cuisines">
                {cuisines}
              </Fact>
            )}
            {flexibility && (
              <Fact icon={Scale} label="Budget flexibility">
                {flexibility}
              </Fact>
            )}
            {instructions && (
              <Fact icon={StickyNote} label="Special instructions" className="sm:col-span-2">
                {instructions}
              </Fact>
            )}
          </dl>
        )}
      </CardBody>
    </Card>
  )
}

export default function AdminEnquiryDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data: enquiry, error, loading, reload, setData } = useAsync(() => getAdminEnquiry(id), [id])
  const [action, setAction] = useState(null)
  const [busy, setBusy] = useState(false)
  const [creating, setCreating] = useState(false)

  if (loading && !enquiry) return <PageLoader label="Loading enquiry…" />
  if (error && !enquiry) {
    const missing = error.code === 'PGRST116'
    return (
      <StatusScreen
        icon={missing ? FileQuestion : TriangleAlert}
        tone={missing ? 'neutral' : 'error'}
        title={missing ? 'Enquiry not found' : "Couldn't load this enquiry"}
        message={missing ? 'It may have been removed, or the link is wrong.' : getErrorMessage(error)}
        actions={
          <>
            {!missing && <Button onClick={reload}>Try again</Button>}
            <Button to="/admin/enquiries" variant="secondary">
              All enquiries
            </Button>
          </>
        }
      />
    )
  }

  const e = enquiry.event
  const actions = ENQUIRY_ACTIONS[enquiry.status] ?? []
  const copy = action ? ENQUIRY_ACTION_COPY[action] : null
  const eventPassed = e?.event_date && e.event_date <= todayInIndia()
  const waPhone = normaliseIndianMobile(enquiry.contact_phone)
  const waHref = waPhone ? buildWhatsAppLink(waPhone) : null
  const hasMenuSection = enquiry.functions?.length > 0 || enquiry.source === 'account' || enquiry.menu.length > 0
  const billingBudgetItems = [
    ['Company', enquiry.company_name],
    ['GST number', enquiry.gst_number],
    ['Billing address', enquiry.address, true],
    ['Total budget', enquiry.total_budget !== null ? formatCurrency(enquiry.total_budget) : null],
    ['Per-person budget', enquiry.per_person_budget !== null ? formatCurrency(enquiry.per_person_budget) : null],
  ].filter(([, value]) => value !== null && value !== undefined && value !== '')

  const hasLeftBottom = billingBudgetItems.length > 0 || Boolean(enquiry.customer)

  async function applyStatus() {
    setBusy(true)
    try {
      await setEnquiryStatus(enquiry.id, action, null)
      toast.success(`${enquiry.enquiry_number} is now ${ENQUIRY_STATUS[action].label.toLowerCase()}.`)
      setAction(null)
      setData(await getAdminEnquiry(enquiry.id))
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function startQuotation() {
    setCreating(true)
    try {
      const quotationId = await createQuotation(enquiry.id)
      navigate(`/admin/quotations/${quotationId}`)
    } catch (err) {
      toast.error(getErrorMessage(err))
      setCreating(false)
    }
  }

  return (
    <>
      <Button to="/admin/enquiries" variant="ghost" size="sm" className="-ml-3 mb-4">
        <ArrowLeft className="size-4" aria-hidden="true" />
        All enquiries
      </Button>
      <PageHeader
        eyebrow={enquiry.enquiry_number}
        title={`${enquiry.contact_name} · ${eventTitle(e)}`}
        description={
          <>
            {formatEventDate(e?.event_date)} · <strong className="font-bold text-ink-900">{e?.guest_count?.toLocaleString('en-IN')} guests</strong> · received{' '}
            {formatDate(enquiry.submitted_at)}
          </>
        }
        actions={actions.map((a) => {
          const c = ENQUIRY_ACTION_COPY[a]
          const disabled = a === 'completed' && !eventPassed
          return (
            <Button
              key={a}
              size="sm"
              variant="secondary"
              onClick={() => setAction(a)}
              disabled={disabled}
              title={disabled ? 'Available on or after the event date' : undefined}
            >
              {c.label}
            </Button>
          )
        })}
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <EnquiryStatusBadge status={enquiry.status} />
        <a href={`tel:${enquiry.contact_phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-maroon-700 hover:underline">
          <Phone className="size-4" aria-hidden="true" />
          {enquiry.contact_phone}
        </a>
        {waHref && (
          <a
            href={waHref}
            {...WHATSAPP_LINK_ATTRS}
            className="inline-flex items-center gap-1 rounded-full border border-success-600/35 bg-success-50 px-2.5 py-0.5 text-xs font-semibold text-success-700 transition hover:bg-success-100"
            aria-label={`Message ${enquiry.contact_name} on WhatsApp`}
          >
            <MessageCircle className="size-3.5" aria-hidden="true" />
            WhatsApp
          </a>
        )}
        {enquiry.contact_email && (
          <a href={`mailto:${enquiry.contact_email}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-maroon-700 hover:underline">
            <Mail className="size-4" aria-hidden="true" />
            {enquiry.contact_email}
          </a>
        )}
        <Badge>{EVENT_SOURCES[enquiry.source] ?? enquiry.source}</Badge>
        {enquiry.status === 'confirmed' && <Badge tone="success">Final</Badge>}
      </div>

      {/* Sticky context bar with jump links (nav, not section, so first card selector stays Event details). */}
      <nav
        aria-label="Enquiry sections"
        className="sticky top-16 z-20 mb-6 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-ivory-200 bg-ivory-50/95 px-4 py-2 shadow-card backdrop-blur lg:top-3"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold text-maroon-800">{enquiry.contact_name}</span>
          <EnquiryStatusBadge status={enquiry.status} />
        </div>
        <div className="flex flex-wrap items-center gap-1 text-xs font-semibold">
          <a href="#section-event" className="rounded-full px-3 py-1.5 text-ink-700 transition hover:bg-maroon-50 hover:text-maroon-800">
            Event
          </a>
          {hasMenuSection && (
            <a href="#section-menu" className="rounded-full px-3 py-1.5 text-ink-700 transition hover:bg-maroon-50 hover:text-maroon-800">
              Menu
            </a>
          )}
          <a href="#section-payments" className="rounded-full px-3 py-1.5 text-ink-700 transition hover:bg-maroon-50 hover:text-maroon-800">
            Payments
          </a>
          <a href="#section-notes" className="rounded-full px-3 py-1.5 text-ink-700 transition hover:bg-maroon-50 hover:text-maroon-800">
            Notes
          </a>
        </div>
      </nav>

      {/* Event, quotation and the people working on it; then the menu across the full width;
          then billing/budget beside consent, notes and history. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <div id="section-event" className="scroll-mt-32 lg:scroll-mt-20">
            <EventDetailsCard enquiry={enquiry} event={e} />
          </div>

          <QuotationCard enquiry={enquiry} onCreate={startQuotation} creating={creating} />
        </div>

        <div className="space-y-6">
          <AssignmentCard
            key={enquiry.assigned_to ?? 'none'}
            enquiry={enquiry}
            onChange={async () => setData(await getAdminEnquiry(enquiry.id))}
          />

          <div id="section-payments" className="scroll-mt-32 lg:scroll-mt-20">
            <PaymentsCard enquiryId={enquiry.id} canRecord />
          </div>
        </div>
      </div>

      {hasMenuSection && (
        <div id="section-menu" className="mt-6 space-y-6 scroll-mt-32 lg:scroll-mt-20">
          {enquiry.functions?.length > 0 && <FunctionsSummary functions={enquiry.functions} />}

          {(enquiry.source === 'account' || enquiry.menu.length > 0) && (
            <Card>
              <CardHeader
                title="Requested menu"
                description={enquiry.menu.length ? `${enquiry.menu.length} dishes · prices as at submission` : undefined}
              />
              <CardBody>
                {enquiry.menu.length === 0 ? (
                  <p className="text-sm text-ink-500">The customer didn't choose any dishes.</p>
                ) : (
                  <>
                    <DishClusters
                      label="Requested dishes by category"
                      items={enquiry.menu}
                      renderItem={(m) => (
                        <div className="flex items-start gap-2.5">
                          <DietMark labels={m.dietary_labels} className="mt-0.5" />
                          <div className="min-w-0 flex-1">
                            <p className="font-medium text-ink-900">
                              {m.dish_name}
                              {m.source === 'ai' && <Badge className="ml-2 align-middle">AI suggestion</Badge>}
                            </p>
                            <p className="mt-0.5 text-xs text-ink-400">
                              {m.cuisine_name} · {Number(m.quantity).toLocaleString('en-IN')} {QUANTITY_UNITS[m.pricing_unit] ?? ''} ×{' '}
                              {priceLabel(m.unit_price, m.pricing_unit)}
                            </p>
                          </div>
                        </div>
                      )}
                    />
                    <p className="mt-4 flex justify-between border-t border-ivory-200 pt-3 text-sm">
                      <span className="font-medium text-ink-700">Customer's estimate</span>
                      <span className="font-semibold text-maroon-800">{formatCurrency(enquiry.estimated_menu_total)}</span>
                    </p>
                  </>
                )}
              </CardBody>
            </Card>
          )}
        </div>
      )}

      <div className={cn('mt-6 grid gap-6', hasLeftBottom ? 'lg:grid-cols-[minmax(0,1fr)_22rem]' : 'lg:grid-cols-2')}>
        {hasLeftBottom && (
          <div className="space-y-6">
            {billingBudgetItems.length > 0 && (
              <Card>
                <CardHeader title="Billing & budget" />
                <CardBody>
                  <DetailList items={billingBudgetItems} />
                </CardBody>
              </Card>
            )}

            {enquiry.customer && <WhatsappCard customer={enquiry.customer} />}
          </div>
        )}

        <div className={cn(!hasLeftBottom && 'contents', hasLeftBottom && 'space-y-6')}>
          <div id="section-notes" className="scroll-mt-32 lg:scroll-mt-20">
            <AdminNotes
              enquiryId={enquiry.id}
              notes={enquiry.notes}
              onChange={(notes) => setData((prev) => ({ ...prev, notes }))}
            />
          </div>

          <Card>
            <CardHeader title="History" />
            <CardBody>
              <ol className="relative space-y-4 border-l border-ivory-300 pl-5" aria-label="Status history">
                {enquiry.history.map((h, i) => {
                  const latest = i === enquiry.history.length - 1
                  return (
                    <li key={h.id} className="relative">
                      <span
                        className={cn(
                          'absolute -left-[1.6rem] top-1 size-2.5 rounded-full ring-4 ring-white',
                          latest ? 'bg-maroon-600' : 'bg-ivory-300',
                        )}
                        aria-hidden="true"
                      />
                      <p className={cn('text-sm font-semibold', latest ? 'text-maroon-800' : 'text-ink-700')}>
                        {ENQUIRY_STATUS[h.to_status]?.label ?? h.to_status}
                      </p>
                      <p className="text-xs text-ink-400">
                        {timestamp.format(new Date(h.created_at))}
                        {h.by && ` · ${h.by.role === 'admin' ? h.by.full_name || 'Owner' : h.by.role === 'salesperson' ? h.by.full_name || 'Salesperson' : 'Customer'}`}
                      </p>
                    </li>
                  )
                })}
              </ol>
            </CardBody>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(action)}
        title={copy?.title}
        tone={copy?.tone}
        message={copy?.message}
        confirmLabel={copy?.confirm}
        cancelLabel="Back"
        loading={busy}
        onConfirm={applyStatus}
        onCancel={() => setAction(null)}
      />
    </>
  )
}
