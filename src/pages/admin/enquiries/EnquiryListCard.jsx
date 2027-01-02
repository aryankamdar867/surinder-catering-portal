import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, ChevronRight, FileText, MessageCircle, Phone, Send, UserPlus, Users } from 'lucide-react'
import { toast } from 'sonner'
import { NegotiationStatusBadge } from '@/components/quotation/NegotiationHistory.jsx'
import { QuotationStatusBadge } from '@/components/quotation/QuotationDocument.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import { eventTitle } from '@/constants/enquiry.js'
import { APPROVAL_STATUS } from '@/constants/packages.js'
import { whatsappStatus } from '@/constants/whatsapp.js'
import EnquiryStatusBadge from '@/pages/customer/enquiry/EnquiryStatusBadge.jsx'
import { assignEnquiry } from '@/services/staffService.js'
import { cn } from '@/utils/cn.js'
import { formatEventDate, formatRelativeEventDate } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatPrice, formatRelativeTime } from '@/utils/format.js'
import { isExpired, latestVersion } from '@/utils/quotation.js'
import { WHATSAPP_LINK_ATTRS, buildWhatsAppLink, normaliseIndianMobile } from '@/utils/whatsapp.js'
import EnquiryActionsMenu from './EnquiryActionsMenu.jsx'

const STAGE_BORDER = {
  submitted: 'border-l-maroon-800',
  under_review: 'border-l-maroon-800',
  quoted: 'border-l-gold-500',
  confirmed: 'border-l-success-600',
  completed: 'border-l-ivory-300',
  cancelled: 'border-l-ivory-300',
  declined: 'border-l-ivory-300',
}

const formatPersonName = (value) => {
  if (!value || value.includes('@')) return value ?? ''
  return value.trim().replace(/\S+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1))
}

export default function EnquiryListCard({ enq, clientCount, today, salespersons, onAssigned, onSelectClient }) {
  const [assignOpen, setAssignOpen] = useState(false)
  const [choice, setChoice] = useState(enq.assigned_to ?? '')
  const [saving, setSaving] = useState(false)

  const quote = enq.quotations?.[0]
  const activeVersion = latestVersion(quote)
  const quoteTotal = activeVersion?.total_amount
  const whatsapp = whatsappStatus(enq.customer)
  const eventDate = enq.event?.event_date
  const isActiveStage = ['submitted', 'under_review', 'quoted'].includes(enq.status)
  const past = Boolean(eventDate && eventDate < today)
  const relativeDate = formatRelativeEventDate(eventDate, today)
  const waPhone = normaliseIndianMobile(enq.contact_phone)
  const waHref = waPhone ? buildWhatsAppLink(waPhone) : null
  const quoteStatus = quote?.status === 'sent' && isExpired(activeVersion) ? 'expired' : quote?.status
  const showApprovedPill = quote?.approval_status === 'approved' && quote?.status === 'sent'

  async function saveAssignment() {
    setSaving(true)
    try {
      await assignEnquiry(enq.id, choice || null)
      toast.success(choice ? 'Enquiry assigned.' : 'Enquiry unassigned.')
      setAssignOpen(false)
      onAssigned?.()
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <li
      className={cn(
        'rounded-2xl border border-ivory-200 border-l-4 bg-ivory-50 p-3.5 shadow-card transition hover:border-maroon-600/50 hover:shadow-card-hover sm:p-4',
        STAGE_BORDER[enq.status] ?? 'border-l-ivory-300',
      )}
    >
      <Link to={`/admin/enquiries/${enq.id}`} className="group flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-ink-900 group-hover:text-maroon-800">{enq.contact_name}</span>
              <span className="text-ink-400">·</span>
              <span className="text-ink-700">{eventTitle(enq.event)}</span>
              {clientCount > 1 && (
                <span className="rounded-full border border-ivory-300 bg-ivory-100 px-2 py-0.5 text-xs font-semibold text-ink-700">
                  {clientCount} enquiries
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <EnquiryStatusBadge
                status={enq.status}
                className={enq.status === 'quoted' ? 'border-ivory-300 bg-ivory-50 text-ink-700' : undefined}
              />
              {showApprovedPill && (
                <Badge tone="success" className="border-success-600 bg-success-600 text-ivory-50">
                  {APPROVAL_STATUS.approved.label}
                </Badge>
              )}
              {quote?.approval_status === 'pending_approval' && (
                <Badge tone={APPROVAL_STATUS.pending_approval.tone}>{APPROVAL_STATUS.pending_approval.label}</Badge>
              )}
              {quote && !showApprovedPill && <QuotationStatusBadge status={quoteStatus} />}
              {quote && <NegotiationStatusBadge entries={quote.negotiations} />}
            </div>
          </div>

          <p className="mt-0.5 text-xs text-ink-500">
            {enq.enquiry_number}
            {quote?.quotation_number && ` · ${quote.quotation_number}`}
            {` · received ${formatRelativeTime(enq.submitted_at)}`}
            {enq.company_name && ` · ${enq.company_name}`}
          </p>

          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-ink-700">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="size-4 text-ink-500" aria-hidden="true" />
              <span>{formatEventDate(eventDate)}</span>
              {past && isActiveStage && relativeDate && (
                <Badge tone="danger">
                  {relativeDate === 'yesterday' ? 'Event passed yesterday' : `Event passed ${relativeDate}`}
                </Badge>
              )}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Users className="size-4 text-ink-500" aria-hidden="true" />
              <strong className="font-bold text-ink-900 tabular-nums">{enq.event?.guest_count?.toLocaleString('en-IN')} guests</strong>
            </span>
            {quoteTotal !== null && quoteTotal !== undefined && (
              <span className="font-bold text-maroon-800 tabular-nums">{formatPrice(quoteTotal)}</span>
            )}
            <span className="inline-flex items-center gap-1.5 text-ink-700">
              <Phone className="size-4 text-ink-500" aria-hidden="true" />
              {enq.contact_phone}
            </span>
            <Badge tone={whatsapp.tone}>WhatsApp: {whatsapp.label}</Badge>
          </div>
        </div>

        <ChevronRight
          className="mt-1 size-5 shrink-0 text-ink-400 transition group-hover:translate-x-0.5 group-hover:text-maroon-700"
          aria-hidden="true"
        />
      </Link>

      <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-ivory-200/80 pt-2.5">
        {enq.assignee ? (
          <span className="inline-flex items-center rounded-full border border-ivory-200 bg-ivory-100 px-2.5 py-1 text-xs font-semibold text-ink-700">
            Salesperson: {formatPersonName(enq.assignee.full_name) || enq.assignee.email}
          </span>
        ) : (
          <Badge tone="gold" className="border-amber-700/35 bg-amber-50 text-[#7c3f00]">
            Unassigned
          </Badge>
        )}

        {assignOpen ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <label className="sr-only" htmlFor={`assign-${enq.id}`}>
              Assign salesperson
            </label>
            <select
              id={`assign-${enq.id}`}
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
              className="h-9 rounded-full border border-ivory-300 bg-ivory-50 px-3 text-xs font-medium text-ink-900 focus:border-maroon-600 focus:outline-none"
            >
              <option value="">{enq.assignee ? 'Unassign' : 'Select salesperson'}</option>
              {(salespersons ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {formatPersonName(s.full_name) || s.email}
                </option>
              ))}
            </select>
            <Button size="sm" onClick={saveAssignment} loading={saving} disabled={choice === (enq.assigned_to ?? '')}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAssignOpen(false)} disabled={saving}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setChoice(enq.assigned_to ?? '')
              setAssignOpen(true)
            }}
          >
            <UserPlus className="size-3.5" aria-hidden="true" />
            {enq.assignee ? 'Reassign' : 'Assign'}
          </Button>
        )}

        <Button as="a" href={`tel:${enq.contact_phone.replace(/[^\d+]/g, '')}`} size="sm" variant="secondary">
          <Phone className="size-3.5" aria-hidden="true" />
          Call
        </Button>

        {waHref && (
          <Button as="a" href={waHref} {...WHATSAPP_LINK_ATTRS} size="sm" variant="secondary">
            <MessageCircle className="size-3.5" aria-hidden="true" />
            WhatsApp
          </Button>
        )}

        {quote && (
          <Button to={`/admin/quotations/${quote.id}`} size="sm" variant="secondary">
            {showApprovedPill ? <Send className="size-3.5" aria-hidden="true" /> : <FileText className="size-3.5" aria-hidden="true" />}
            {showApprovedPill ? 'Resend quote' : 'View quote'}
          </Button>
        )}

        {clientCount > 1 && onSelectClient && (
          <Button size="sm" variant="ghost" onClick={() => onSelectClient(enq.customer_ref || enq.contact_phone, enq.contact_name)}>
            Filter client ({clientCount})
          </Button>
        )}

        <EnquiryActionsMenu
          enquiry={enq}
          onStatusChanged={onAssigned}
          onDeleted={onAssigned}
          buttonClassName="ml-auto"
        />
      </div>
    </li>
  )
}
