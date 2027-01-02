import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  ChefHat,
  CheckCircle2,
  FilePlus2,
  FileQuestion,
  FileText,
  Mail,
  MapPin,
  MessageCircle,
  Package,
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
import Field from '@/components/ui/Field.jsx'
import PageHeader from '@/components/ui/PageHeader.jsx'
import { QUANTITY_UNITS } from '@/constants/catalogue.js'
import { BUDGET_FLEXIBILITY, ENQUIRY_STATUS, SERVICE_TYPES, eventTitle } from '@/constants/enquiry.js'
import { APPROVAL_STATUS, EVENT_SOURCES, FOOD_PREFERENCES, PAYMENT_METHODS, REVIEW_ACTIONS } from '@/constants/packages.js'
import { ENQUIRY_ACTION_COPY, NEGOTIATION_KINDS } from '@/constants/quotation.js'
import { whatsappStatus } from '@/constants/whatsapp.js'
import { useAsync } from '@/hooks/useAsync.js'
import EnquiryStatusBadge from '@/pages/customer/enquiry/EnquiryStatusBadge.jsx'
import { DetailList } from '@/pages/customer/enquiry/ReviewStep.jsx'
import { getAdminEnquiry, setEnquiryStatus } from '@/services/adminEnquiryService.js'
import { getPublicCatalogue } from '@/services/packageService.js'
import { createQuotation, markEventFinal } from '@/services/quotationService.js'
import { priceLabel } from '@/utils/catalogue.js'
import { cn } from '@/utils/cn.js'
import { formatEventDate, formatRelativeEventDate, formatTime, todayInIndia } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatCurrency, formatDate, formatPrice } from '@/utils/format.js'
import { packageRate } from '@/utils/pricing.js'
import { isExpired } from '@/utils/quotation.js'
import { WHATSAPP_LINK_ATTRS, buildWhatsAppLink, normaliseIndianMobile } from '@/utils/whatsapp.js'
import AdminNotes from './AdminNotes.jsx'
import AssignmentCard from './AssignmentCard.jsx'
import EnquiryActionsMenu from './EnquiryActionsMenu.jsx'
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

function QuotationCard({ enquiry, onCreate, creating, isPrimaryAction }) {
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
              <Button onClick={onCreate} loading={creating} variant={isPrimaryAction ? 'primary' : 'secondary'}>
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
  const shown = current ?? draft ?? quote.versions[0]
  const status = quote.status === 'sent' && isExpired(current) ? 'expired' : quote.status

  return (
    <Card>
      <CardHeader
        title="Quotation"
        action={
          <Button to={`/admin/quotations/${quote.id}`} size="sm" variant={isPrimaryAction ? 'primary' : 'secondary'}>
            <FileText className="size-4" aria-hidden="true" />
            View / edit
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

        {shown ? (
          <dl className="grid gap-3 rounded-xl border border-ivory-200 bg-ivory-100/70 p-3.5 sm:grid-cols-3">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-700">Version</dt>
              <dd className="mt-0.5 font-semibold text-ink-900">
                v{shown.version_number}
                {shown.sent_at ? ` · sent ${formatDate(shown.sent_at)}` : ' · draft'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-700">Total</dt>
              <dd className="mt-0.5 font-bold text-ink-900 tabular-nums">
                {shown.total_amount !== null && shown.total_amount !== undefined ? formatPrice(shown.total_amount) : 'Pending pricing'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-700">Valid until</dt>
              <dd className="mt-0.5 flex flex-wrap items-center gap-1.5 font-semibold text-ink-900">
                <span>{shown.valid_until ? formatEventDate(shown.valid_until) : '—'}</span>
                <ExpiryUrgencyBadge quoteStatus={quote.status} validUntil={shown.valid_until} />
              </dd>
            </div>
          </dl>
        ) : (
          <p className="text-ink-500">No quotation version prepared yet.</p>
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

/** One unified bordered fact box inside Event details (consistent typography for all values). */
function Fact({ icon: Icon, label, children, className }) {
  return (
    <div className={cn('rounded-xl border border-ivory-200 bg-ivory-100/70 px-4 py-3', className)}>
      <dt className="flex items-center gap-1.5 text-[13px] font-semibold uppercase tracking-[0.12em] text-ink-700">
        {Icon && <Icon className="size-3.5 shrink-0 text-gold-600" aria-hidden="true" />}
        {label}
      </dt>
      <dd className="mt-1.5 whitespace-pre-line break-words text-base font-bold text-ink-900">{children}</dd>
    </div>
  )
}

function summarizePackageSelection(enquiry, catalogue) {
  const quote = enquiry.quotations?.[0]
  const current = quote?.versions?.find((v) => v.id === quote.current_version_id) ?? quote?.versions?.[0]
  const qFuncs = current?.functions ?? []
  const funcs = enquiry.functions ?? []

  if (funcs.length === 0) {
    if (current?.pricing_mode === 'per_person' && current.per_person_rate) {
      return `Per-person quote · ${formatPrice(current.per_person_rate)} / guest`
    }
    return null
  }

  return funcs
    .map((f) => {
      const qf = qFuncs.find((x) => x.function_id === f.id)
      const pkgName = qf?.package_name ?? f.package?.name
      const prefLabel = FOOD_PREFERENCES[f.food_preference]?.short
      const catPkg = catalogue?.packages?.find((p) => p.id === f.package_id)
      const rate = qf?.rate ?? (catPkg && f.food_preference ? packageRate(catPkg, f.food_preference).rate : null)
      const title = [pkgName, prefLabel].filter(Boolean).join(' · ') || 'Custom'
      const rateText = rate !== null && rate !== undefined ? `${formatPrice(rate)} / guest` : f.package?.is_custom ? 'Custom quote' : null
      const prefix = funcs.length > 1 ? `${f.name}: ` : ''
      return `${prefix}${title}${rateText ? ` — ${rateText}` : ''}`
    })
    .join('\n')
}

/** Event details: unified boxes with consistent value styling, darker labels, package & relative date. */
function EventDetailsCard({ enquiry, event: e, catalogue }) {
  const venue = [e?.venue_name, e?.venue_address].filter(Boolean).join('\n')
  const cuisines = e?.cuisine_preferences?.join(', ')
  const dietary = e?.dietary_requirements
  const flexibility = BUDGET_FLEXIBILITY[enquiry.budget_flexibility]?.label
  const instructions = e?.special_instructions
  const packageSummary = summarizePackageSelection(enquiry, catalogue)
  const relativeDate = formatRelativeEventDate(e?.event_date)
  const hasSecondary = Boolean(packageSummary || venue || cuisines || dietary || flexibility || instructions)

  return (
    <Card>
      <CardHeader
        title="Event details"
        description={eventTitle(e)}
        action={
          EDITABLE.includes(enquiry.status) && (
            <Button to={`/admin/enquiries/${enquiry.id}/edit`} size="sm" variant="secondary">
              <Pencil className="size-4" aria-hidden="true" />
              Edit event
            </Button>
          )
        }
      />
      <CardBody className="space-y-3">
        <dl className="grid gap-3 sm:grid-cols-3">
          <Fact icon={CalendarDays} label="Date">
            <span className="flex flex-wrap items-center gap-2">
              <span>{formatEventDate(e?.event_date)}</span>
              {relativeDate && <Badge tone="neutral">{relativeDate}</Badge>}
            </span>
            {e?.event_time && <span className="mt-0.5 block text-sm font-medium text-ink-500">{formatTime(e.event_time)}</span>}
          </Fact>
          <Fact icon={Users} label="Guests">
            {e?.guest_count?.toLocaleString('en-IN') ?? '—'}
          </Fact>
          <Fact icon={UtensilsCrossed} label="Service">
            {SERVICE_TYPES[e?.service_type]?.label ?? '—'}
          </Fact>
        </dl>

        {hasSecondary && (
          <dl className="grid gap-3 sm:grid-cols-2">
            {packageSummary && (
              <Fact icon={Package} label="Package & menu" className="sm:col-span-2">
                {packageSummary}
              </Fact>
            )}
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
              <Fact icon={Scale} label="Budget flexibility (internal)">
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

function buildActivityTimeline(enquiry, payments = []) {
  const items = []
  const actorLabel = (by) =>
    by ? (by.role === 'admin' ? by.full_name || 'Owner' : by.role === 'salesperson' ? by.full_name || 'Salesperson' : 'Customer') : null

  for (const h of enquiry.history ?? []) {
    items.push({
      id: `status-${h.id}`,
      at: h.created_at,
      title: `Status: ${ENQUIRY_STATUS[h.to_status]?.label ?? h.to_status}`,
      actor: actorLabel(h.by),
      tone: h.to_status === 'confirmed' ? 'success' : 'maroon',
    })
  }

  for (const q of enquiry.quotations ?? []) {
    for (const v of q.versions ?? []) {
      if (v.sent_at) {
        items.push({
          id: `qsent-${v.id}`,
          at: v.sent_at,
          title: `Quotation ${q.quotation_number} v${v.version_number} sent (${v.total_amount !== null ? formatPrice(v.total_amount) : 'priced'})`,
          actor: null,
          tone: 'gold',
        })
      }
    }
    for (const r of q.reviews ?? []) {
      items.push({
        id: `qrev-${r.id}`,
        at: r.created_at,
        title: `${REVIEW_ACTIONS[r.action] ?? r.action}${r.message ? ` — “${r.message}”` : ''}`,
        actor: r.actor?.full_name || null,
        tone: r.action === 'approved' || r.action === 'marked_final' ? 'success' : 'neutral',
      })
    }
    for (const n of q.negotiations ?? []) {
      items.push({
        id: `qneg-${n.id}`,
        at: n.created_at,
        title: `${NEGOTIATION_KINDS[n.kind] ?? n.kind}${n.message ? ` — “${n.message}”` : ''}`,
        actor: n.actor?.full_name || (n.actor_role === 'customer' ? 'Customer' : 'Team'),
        tone: 'neutral',
      })
    }
    if (q.responded_at && ['accepted', 'rejected'].includes(q.status)) {
      items.push({
        id: `qresp-${q.id}`,
        at: q.responded_at,
        title: `Customer ${q.status === 'accepted' ? 'accepted' : 'declined'} quotation ${q.quotation_number}`,
        actor: enquiry.contact_name,
        tone: q.status === 'accepted' ? 'success' : 'danger',
      })
    }
  }

  for (const p of payments ?? []) {
    if (p.recorded_at || p.paid_on) {
      items.push({
        id: `pay-${p.id}`,
        at: p.recorded_at ?? `${p.paid_on}T00:00:00Z`,
        title: `Payment recorded: ${formatPrice(p.amount)} via ${PAYMENT_METHODS[p.method] ?? p.method}`,
        actor: p.recorder?.full_name || 'Admin',
        tone: 'success',
      })
    }
    if (p.voided_at) {
      items.push({
        id: `pay-void-${p.id}`,
        at: p.voided_at,
        title: `Payment voided (${formatPrice(p.amount)})${p.void_reason ? ` — ${p.void_reason}` : ''}`,
        actor: null,
        tone: 'danger',
      })
    }
  }

  return items.sort((a, b) => new Date(b.at) - new Date(a.at))
}

function ActivityTimelineCard({ enquiry, payments }) {
  const events = useMemo(() => buildActivityTimeline(enquiry, payments), [enquiry, payments])
  const dotColor = {
    maroon: 'bg-maroon-700',
    success: 'bg-success-600',
    gold: 'bg-gold-600',
    danger: 'bg-danger-600',
    neutral: 'bg-ivory-300',
  }

  return (
    <Card>
      <CardHeader title="Activity timeline" />
      <CardBody>
        {events.length === 0 ? (
          <p className="text-sm text-ink-500">No activity recorded yet.</p>
        ) : (
          <ol className="relative space-y-4 border-l border-ivory-300 pl-5" aria-label="Activity timeline">
            {events.map((ev) => (
              <li key={ev.id} className="relative">
                <span className={cn('absolute -left-[1.6rem] top-1.5 size-2.5 rounded-full ring-4 ring-white', dotColor[ev.tone] ?? 'bg-ivory-300')} aria-hidden="true" />
                <p className="text-sm font-semibold text-ink-900">{ev.title}</p>
                <p className="text-xs text-ink-500">
                  {timestamp.format(new Date(ev.at))}
                  {ev.actor && ` · ${ev.actor}`}
                </p>
              </li>
            ))}
          </ol>
        )}
      </CardBody>
    </Card>
  )
}

export default function AdminEnquiryDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data: enquiry, error, loading, reload, setData } = useAsync(() => getAdminEnquiry(id), [id])
  const { data: catalogue } = useAsync(() => getPublicCatalogue().catch(() => null), [])
  const [paymentState, setPaymentState] = useState({ payments: [], summary: null })
  const [action, setAction] = useState(null) // 'under_review' | 'completed' | 'confirm_booking'
  const [confirmNote, setConfirmNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [creating, setCreating] = useState(false)
  const [activeTab, setActiveTab] = useState('section-event')

  const hasMenuSection = Boolean(enquiry && (enquiry.functions?.length > 0 || enquiry.source === 'account' || enquiry.menu.length > 0))
  const tabs = useMemo(() => {
    const list = [
      { id: 'section-event', label: 'Event' },
      { id: 'section-quotation', label: 'Quotation' },
    ]
    if (hasMenuSection) list.push({ id: 'section-menu', label: 'Menu' })
    list.push({ id: 'section-payments', label: 'Payments' }, { id: 'section-notes', label: 'Notes' }, { id: 'section-activity', label: 'Activity' })
    return list
  }, [hasMenuSection])

  useEffect(() => {
    if (!enquiry) return undefined
    const ids = tabs.map((t) => t.id)
    const els = ids.map((sId) => document.getElementById(sId)).filter(Boolean)
    if (els.length === 0) return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]?.target?.id) setActiveTab(visible[0].target.id)
      },
      { rootMargin: '-25% 0px -60% 0px', threshold: 0 },
    )
    for (const el of els) observer.observe(el)
    return () => observer.disconnect()
  }, [enquiry, tabs])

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
              Enquiries
            </Button>
          </>
        }
      />
    )
  }

  const e = enquiry.event
  const quote = enquiry.quotations?.[0]
  const currentVersion = quote?.versions?.find((v) => v.id === quote.current_version_id)
  const paidAmount = Number(paymentState.summary?.paid_amount) || 0
  const eventPassed = e?.event_date && e.event_date <= todayInIndia()
  const waPhone = normaliseIndianMobile(enquiry.contact_phone)
  const waHref = waPhone ? buildWhatsAppLink(waPhone) : null
  const waFollowUpHref = waPhone
    ? buildWhatsAppLink(waPhone, `Hi ${enquiry.contact_name}, following up on quotation ${quote?.quotation_number ?? ''} for your ${eventTitle(e)} with Surinder Caterers.`)
    : null
  const waConsent = enquiry.customer ? whatsappStatus(enquiry.customer) : null

  const canConfirmBooking = Boolean(
    enquiry.status === 'quoted' &&
      quote?.status === 'sent' &&
      quote?.approval_status === 'approved' &&
      currentVersion &&
      !isExpired(currentVersion) &&
      paidAmount > 0,
  )

  const quoteNeedsAction = Boolean(!quote || quote.versions?.some((v) => v.status === 'draft') || quote.approval_status !== 'approved' || isExpired(currentVersion))
  const headerPrimaryAction =
    enquiry.status === 'submitted'
      ? { type: 'status', status: 'under_review', label: ENQUIRY_ACTION_COPY.under_review.label }
      : canConfirmBooking
        ? { type: 'confirm', label: 'Confirm booking' }
        : enquiry.status === 'quoted' && quote?.status === 'sent' && !isExpired(currentVersion) && waFollowUpHref
          ? { type: 'followup', label: 'Follow up', href: waFollowUpHref }
          : enquiry.status === 'confirmed'
            ? { type: 'status', status: 'completed', label: ENQUIRY_ACTION_COPY.completed.label, disabled: !eventPassed }
            : null

  const quoteButtonIsPrimary = !headerPrimaryAction && quoteNeedsAction

  const billingBudgetItems = [
    ['Company', enquiry.company_name],
    ['GST number', enquiry.gst_number],
    ['Billing address', enquiry.address, true],
    ['Total budget', enquiry.total_budget !== null ? formatCurrency(enquiry.total_budget) : null],
    ['Per-person budget', enquiry.per_person_budget !== null ? formatCurrency(enquiry.per_person_budget) : null],
  ].filter(([, value]) => value !== null && value !== undefined && value !== '')
  const hasLeftBottom = billingBudgetItems.length > 0 || Boolean(enquiry.customer)

  async function applyAction() {
    setBusy(true)
    try {
      if (action === 'confirm_booking') {
        await markEventFinal(enquiry.id, confirmNote)
        toast.success(`${enquiry.enquiry_number} booking confirmed.`)
        setConfirmNote('')
      } else {
        await setEnquiryStatus(enquiry.id, action, null)
        toast.success(`${enquiry.enquiry_number} is now ${ENQUIRY_STATUS[action].label.toLowerCase()}.`)
      }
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

  const copy =
    action === 'confirm_booking'
      ? {
          title: 'Confirm this booking?',
          tone: 'primary',
          confirm: 'Confirm booking',
          message: (
            <>
              <p>Marks the quotation accepted and moves this enquiry to Confirmed (Final).</p>
              <Field className="mt-4" label="Confirmation note" optional maxLength={500} value={confirmNote} onChange={(ev) => setConfirmNote(ev.target.value)} />
            </>
          ),
        }
      : action
        ? ENQUIRY_ACTION_COPY[action]
        : null

  return (
    <>
      <Button to="/admin/enquiries" variant="ghost" size="sm" className="-ml-3 mb-4">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Enquiries
      </Button>

      <PageHeader
        eyebrow={enquiry.enquiry_number}
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            <span>{enquiry.contact_name} · {eventTitle(e)}</span>
            <EnquiryStatusBadge status={enquiry.status} />
            {enquiry.status === 'confirmed' && <Badge tone="success">Final</Badge>}
            <Badge>{EVENT_SOURCES[enquiry.source] ?? enquiry.source}</Badge>
          </span>
        }
        description={
          <>
            <strong className="font-bold text-ink-900">{e?.guest_count?.toLocaleString('en-IN')} guests</strong> · received{' '}
            {formatDate(enquiry.submitted_at)}
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {headerPrimaryAction &&
              (headerPrimaryAction.type === 'followup' ? (
                <Button as="a" href={headerPrimaryAction.href} {...WHATSAPP_LINK_ATTRS} size="sm" variant="primary">
                  <MessageCircle className="size-4" aria-hidden="true" />
                  {headerPrimaryAction.label}
                </Button>
              ) : headerPrimaryAction.type === 'confirm' ? (
                <Button size="sm" variant="primary" onClick={() => setAction('confirm_booking')}>
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                  {headerPrimaryAction.label}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant={headerPrimaryAction.disabled ? 'secondary' : 'primary'}
                  onClick={() => setAction(headerPrimaryAction.status)}
                  disabled={headerPrimaryAction.disabled}
                  title={headerPrimaryAction.disabled ? 'Available on or after the event date' : undefined}
                >
                  {headerPrimaryAction.label}
                </Button>
              ))}
            <EnquiryActionsMenu
              enquiry={enquiry}
              onStatusChanged={async () => setData(await getAdminEnquiry(enquiry.id))}
              onDeleted={() => navigate('/admin/enquiries', { replace: true })}
            />
          </div>
        }
      />

      {enquiry.other_enquiries?.length > 0 && (
        <Alert tone="warning" className="mb-5" title={`This customer has ${enquiry.other_enquiries.length} other ${enquiry.other_enquiries.length === 1 ? 'enquiry' : 'enquiries'}`}>
          <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
            {enquiry.other_enquiries.map((other) => (
              <li key={other.id}>
                <Link to={`/admin/enquiries/${other.id}`} className="font-semibold underline underline-offset-2 hover:text-maroon-800">
                  {other.enquiry_number}
                </Link>{' '}
                ({eventTitle(other.event)} · {ENQUIRY_STATUS[other.status]?.label ?? other.status})
              </li>
            ))}
          </ul>
        </Alert>
      )}

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Button as="a" href={`tel:${enquiry.contact_phone.replace(/[^\d+]/g, '')}`} variant="secondary" size="sm">
          <Phone className="size-4" aria-hidden="true" />
          Call {enquiry.contact_phone}
        </Button>
        {waHref && (
          <Button as="a" href={waHref} {...WHATSAPP_LINK_ATTRS} variant="secondary" size="sm" aria-label={`Message ${enquiry.contact_name} on WhatsApp`}>
            <MessageCircle className="size-4" aria-hidden="true" />
            WhatsApp
          </Button>
        )}
        {enquiry.contact_email && (
          <Button as="a" href={`mailto:${enquiry.contact_email}`} variant="secondary" size="sm">
            <Mail className="size-4" aria-hidden="true" />
            Email
          </Button>
        )}
        {waConsent && (
          <Badge tone={waConsent.tone}>
            WhatsApp: {waConsent.label.toLowerCase()}
          </Badge>
        )}
      </div>

      {/* Sticky section tabs: left-aligned, full-sized, highlighted on scroll. */}
      <nav
        aria-label="Enquiry sections"
        className="sticky top-16 z-20 mb-6 flex items-center gap-1 overflow-x-auto rounded-2xl border border-ivory-200 bg-ivory-50/95 p-1.5 shadow-card backdrop-blur lg:top-3"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id
          return (
            <a
              key={tab.id}
              href={`#${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              aria-current={active ? 'location' : undefined}
              className={cn(
                'shrink-0 rounded-xl px-3.5 py-2 text-sm font-semibold transition pointer-coarse:min-h-11',
                active ? 'bg-maroon-800 text-ivory-50 shadow-sm' : 'text-ink-700 hover:bg-maroon-50 hover:text-maroon-800',
              )}
            >
              {tab.label}
            </a>
          )
        })}
      </nav>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <div id="section-event" className="scroll-mt-32 lg:scroll-mt-20">
            <EventDetailsCard enquiry={enquiry} event={e} catalogue={catalogue} />
          </div>

          <div id="section-quotation" className="scroll-mt-32 lg:scroll-mt-20">
            <QuotationCard enquiry={enquiry} onCreate={startQuotation} creating={creating} isPrimaryAction={quoteButtonIsPrimary} />
          </div>
        </div>

        <div className="space-y-6">
          <AssignmentCard
            key={enquiry.assigned_to ?? 'none'}
            enquiry={enquiry}
            onChange={async () => setData(await getAdminEnquiry(enquiry.id))}
          />

          <div id="section-payments" className="scroll-mt-32 lg:scroll-mt-20">
            <PaymentsCard
              enquiryId={enquiry.id}
              canRecord
              customerPhone={enquiry.contact_phone}
              customerName={enquiry.contact_name}
              enquiryNumber={enquiry.enquiry_number}
              onDataChange={setPaymentState}
            />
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

        <div className={cn(hasLeftBottom ? 'space-y-6' : 'contents')}>
          <div id="section-notes" className="scroll-mt-32 lg:scroll-mt-20">
            <AdminNotes
              enquiryId={enquiry.id}
              notes={enquiry.notes}
              onChange={(notes) => setData((prev) => ({ ...prev, notes }))}
            />
          </div>

          <div id="section-activity" className="scroll-mt-32 lg:scroll-mt-20">
            <ActivityTimelineCard enquiry={enquiry} payments={paymentState.payments} />
          </div>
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
        onConfirm={applyAction}
        onCancel={() => {
          setAction(null)
          setConfirmNote('')
        }}
      />
    </>
  )
}
