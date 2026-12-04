import { REQUEST_TYPES } from '../constants/quotation.js'
import { formatCurrency } from './format.js'
import { computeTotals, round2 } from './quotation.js'

// Reads the negotiation log (public.quotation_negotiations, append-only) and helps the owner
// prepare an answer. The database decides what is allowed
// (supabase/migrations/20261204090000_quotation_negotiation.sql). Pure functions.

const STATUS_OF = {
  request: 'pending',
  accept: 'agreed',
  counter: 'countered',
  reject: 'rejected',
  customer_accepted: 'closed_accepted',
  customer_declined: 'closed_declined',
  withdrawn: 'closed_withdrawn',
}

/** `id` is the order in which things happened. */
export const latestEntry = (entries) => (entries ?? []).reduce((last, e) => (!last || Number(e.id) > Number(last.id) ? e : last), null)

/** Key of NEGOTIATION_STATUS, or null when nothing was ever negotiated. */
export const negotiationStatus = (entries) => STATUS_OF[latestEntry(entries)?.kind] ?? null

/** The customer's request still waiting for the owner, or null. */
export function openRequest(entries) {
  const last = latestEntry(entries)
  return last?.kind === 'request' ? last : null
}

/**
 * Everything that happened, oldest first: the log, plus each version sent. A version sent as the
 * answer to a request is already in the log (accept / counter), so it isn't listed twice.
 */
export function negotiationTimeline({ negotiations, versions }) {
  if (!negotiations?.length) return []
  const answered = new Set(negotiations.filter((e) => ['accept', 'counter'].includes(e.kind)).map((e) => e.version_id))
  const numbers = new Map(versions.map((v) => [v.id, v.version_number]))
  const sent = versions
    .filter((v) => v.sent_at && !answered.has(v.id))
    .map((v) => ({ id: `version-${v.id}`, kind: 'sent', actor_role: 'admin', amount: v.total_amount, version_number: v.version_number, created_at: v.sent_at }))
  const log = [...negotiations].sort((a, b) => a.id - b.id).map((e) => ({ ...e, version_number: numbers.get(e.version_id) }))
  return [...sent, ...log].sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
}

/** What the customer asked for: "Better price · Budget ₹90,000.00 · 80 guests". */
export function requestSummary(entry) {
  return [
    entry.request_types.map((t) => REQUEST_TYPES[t]?.label ?? t).join(', '),
    entry.amount !== null && `budget ${formatCurrency(entry.amount)}`,
    entry.guest_count !== null && `${entry.guest_count.toLocaleString('en-IN')} guests`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Does this draft give the customer what they asked for? (Menu changes are the owner's judgement.) */
export function meetsRequest(form, request) {
  const total = computeTotals(form).total_amount
  return (
    (request.amount === null || total <= Number(request.amount)) &&
    (request.guest_count === null || Number(form.guest_count) === Number(request.guest_count))
  )
}

/** The largest amount before tax whose total, with GST, is not above `target`. */
function taxableFor(target, gstRate) {
  let taxable = round2(target / (1 + gstRate / 100))
  while (taxable > 0 && round2(taxable + round2((taxable * gstRate) / 100)) > target) taxable = round2(taxable - 0.01)
  return taxable
}

/**
 * The editor's form with the customer's guest count and budget filled in. Item quantities that
 * were one per guest follow the new count, and the budget is reached with a fixed discount.
 * Only the form changes: the owner still reviews, edits and sends it.
 */
export function applyRequest(form, request) {
  let next = form
  if (request.guest_count !== null) {
    const guests = String(request.guest_count)
    next = {
      ...next,
      guest_count: guests,
      items: next.items.map((i) =>
        ['per_person', 'per_plate'].includes(i.pricing_unit) && Number(i.quantity) === Number(form.guest_count) ? { ...i, quantity: guests } : i,
      ),
    }
  }
  if (request.amount !== null && computeTotals(next).total_amount > Number(request.amount)) {
    const discount = round2(computeTotals(next).gross - taxableFor(Number(request.amount), Number(next.gst_rate) || 0))
    next = { ...next, discount_type: 'amount', discount_value: String(discount) }
  }
  return next
}
