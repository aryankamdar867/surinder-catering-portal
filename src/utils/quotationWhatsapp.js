// "Send via WhatsApp" for the admin quotation page: who may receive it, and the message text.
// Only builds a wa.me link; the admin reviews the text in WhatsApp and presses Send themselves.
import { eventTitle } from '../constants/enquiry.js'
import { formatEventDate } from './dates.js'
import { formatPrice } from './format.js'
import { currentVersion, isExpired } from './quotation.js'
import { buildWhatsAppLink, firstValidMobile } from './whatsapp.js'

export const NO_VALID_NUMBER = 'No valid WhatsApp number'

/**
 * Whether the customer's current quotation may be shared: { ok: true } or { ok: false, reason }.
 * Shareable as soon as the admin approves it: approval is the only way a version becomes "sent"
 * and current. It stays shareable while a revision is being drafted, since the customer still sees
 * the approved version. Drafts, tentative (pending-pricing) versions, declined, withdrawn and
 * expired quotations are never shareable.
 */
export function quotationShareStatus(quotation, version = currentVersion(quotation)) {
  if (!quotation || !version || version.status !== 'sent' || version.id !== quotation.current_version_id) {
    return { ok: false, reason: 'No admin-approved version has been sent yet' }
  }
  if (!['sent', 'accepted'].includes(quotation.status)) return { ok: false, reason: 'This quotation is no longer valid' }
  if (version.pricing_pending) return { ok: false, reason: 'Tentative: some prices are still pending' }
  if (quotation.status === 'sent' && isExpired(version)) return { ok: false, reason: 'This quotation has expired' }
  const total = Number(version.total_amount)
  if (version.total_amount === null || version.total_amount === undefined || !Number.isFinite(total)) {
    return { ok: false, reason: 'The quotation has no total yet' }
  }
  return { ok: true }
}

const guestsText = (n) => {
  const g = Number(n)
  return Number.isFinite(g) && g > 0 ? `${g.toLocaleString('en-IN')} guest${g === 1 ? '' : 's'}` : null
}

/** One function line: "Haldi – Sat, 13 February 2027 – 150 guests – ₹1,20,000". */
function functionLine(f, i) {
  const total = f.total === null || f.total === undefined ? null : formatPrice(f.total)
  const parts = [
    f.name || `Function ${i + 1}`,
    f.function_date ? formatEventDate(f.function_date) : null,
    guestsText(f.guest_count),
    total && total !== '—' ? total : null,
  ].filter(Boolean)
  return `${i + 1}. ${parts.join(' – ')}`
}

/**
 * The message text. `functions` (package quotations, sorted) switches to a function-wise
 * breakdown when there is more than one; `quotationUrl` adds the "View your quotation" line.
 */
export function buildQuotationMessage({ customerName, eventType, eventDate, guestCount, totalAmount, functions = [], quotationUrl = null }) {
  const name = String(customerName ?? '').trim()
  const lines = [name ? `Hi ${name},` : 'Hi,', '', 'Your quotation from Surinder Caterers is ready.', '']

  lines.push(`Event: ${eventType || 'Event'}`)
  if (functions.length > 1) {
    lines.push('Functions:', ...functions.map(functionLine))
    lines.push(`Combined Estimated Total: ${formatPrice(totalAmount)}`)
  } else {
    lines.push(`Date: ${eventDate ? formatEventDate(eventDate) : 'To be confirmed'}`)
    lines.push(`Guests: ${Number.isFinite(Number(guestCount)) && guestCount !== null ? Number(guestCount).toLocaleString('en-IN') : 'To be confirmed'}`)
    lines.push(`Estimated Total: ${formatPrice(totalAmount)}`)
  }

  if (quotationUrl) lines.push('', `View your quotation: ${quotationUrl}`)
  lines.push('', 'Please let us know if you require any changes.', '', 'Thank you,', 'Surinder Caterers')
  return lines.join('\n')
}

/**
 * Everything the button needs: { href, message, phone, reason }. `href` is null (with a `reason`)
 * when the quotation can't be shared or there is no valid number.
 *  - `customer`: the customer's profile ({ phone }), or null for guests.
 *  - `functions`: package functions of `version`, if any.
 *  - `origin`: the site origin; the link is only added for customers with a portal account,
 *    where it opens the sign-in-protected quotation page (the same link the email uses).
 */
export function quotationWhatsapp({ quotation, version = currentVersion(quotation), customer = null, functions = [], origin = '' }) {
  const share = quotationShareStatus(quotation, version)
  if (!share.ok) return { href: null, message: null, phone: null, reason: share.reason }
  const phone = firstValidMobile(customer?.phone, quotation.enquiry?.contact_phone)
  if (!phone) return { href: null, message: null, phone: null, reason: NO_VALID_NUMBER }

  const event = quotation.enquiry?.event
  const single = functions.length === 1 ? functions[0] : null
  const base = String(origin ?? '').replace(/\/+$/, '')
  const message = buildQuotationMessage({
    customerName: quotation.enquiry?.contact_name,
    eventType: eventTitle(event),
    eventDate: single?.function_date ?? event?.event_date,
    guestCount: single?.guest_count ?? version.guest_count ?? event?.guest_count,
    totalAmount: version.total_amount,
    functions,
    quotationUrl: quotation.customer_id && base ? `${base}/account/quotations/${quotation.id}` : null,
  })
  return { href: buildWhatsAppLink(phone, message), message, phone, reason: null }
}
