import { EVENT_TYPES, ENQUIRY_STATUS, eventTitle } from '../constants/enquiry.js'
import { todayInIndia } from '../utils/dates.js'

// Customer & Event Master: one row per enquiry/event, plus one row for each customer who has
// none, so nobody is missing. The page and the Excel file are built from these same rows.
// Pure functions: no network, no DOM. `ix` comes from indexData() in sheets.js.

/**
 * The portal doesn't record payments, so "paid" is never guessed. An accepted quotation has an
 * advance and balance payable, whose receipt is unknown.
 */
export const PAYMENT_STATUS = {
  not_recorded: { label: 'Not recorded', tone: 'neutral' },
  none: { label: 'No accepted quotation', tone: 'neutral' },
}
export const paymentStatus = (quotation) => (quotation?.status === 'accepted' ? 'not_recorded' : 'none')

/** Status as shown elsewhere in the app: a sent quotation past its date counts as expired. */
const quotationStatus = (quotation, version, today) =>
  quotation?.status === 'sent' && version?.valid_until && version.valid_until < today ? 'expired' : (quotation?.status ?? null)

const compare = (a, b) => String(a ?? '').localeCompare(String(b ?? ''))
const digits = (v) => String(v ?? '').replace(/\D/g, '')

/**
 * Every customer account, plus any other account that has enquiries (for example a customer who
 * was later made an owner). If an enquiry's account wasn't in the profiles read (it registered
 * while the data was loading), the enquiry's own contact details stand in for it.
 */
function masterCustomers(data, ix) {
  const people = data.profiles.filter((p) => p.role === 'customer' || ix.enquiriesByCustomer.has(p.id))
  for (const [id, [first]] of ix.enquiriesByCustomer) {
    if (ix.profiles.has(id)) continue
    people.push({ id, role: 'customer', full_name: first.contact_name, email: first.contact_email, phone: first.contact_phone, created_at: null })
  }
  return people.sort((a, b) => compare(a.created_at ?? '9999', b.created_at ?? '9999') || compare(a.id, b.id))
}

/** Rows grouped by customer (oldest registration first), each customer's events in date order. */
export function buildMasterRows(data, ix, today = todayInIndia()) {
  return masterCustomers(data, ix).flatMap((customer) => {
    const enquiries = ix.enquiriesByCustomer.get(customer.id) ?? []
    if (!enquiries.length) return [toRow({ customer, eventCount: 0 })]
    return enquiries
      .map((enquiry) => {
        const quotation = ix.quotationOf(enquiry.id)
        const version = ix.currentVersion(quotation) ?? null
        return toRow({
          customer,
          eventCount: enquiries.length,
          enquiry,
          event: ix.events.get(enquiry.id) ?? null,
          menu: [...(ix.selectionsByEnquiry.get(enquiry.id) ?? [])].sort(
            (a, b) => compare(a.category_name, b.category_name) || compare(a.dish_name, b.dish_name),
          ),
          quotation,
          version,
          quotedItems: version ? [...(ix.itemsByVersion.get(version.id) ?? [])].sort((a, b) => a.sort_order - b.sort_order) : [],
          quotationStatus: quotationStatus(quotation, version, today),
          negotiations: (quotation && ix.negotiationsByQuotation.get(quotation.id)) ?? [],
        })
      })
      .sort((a, b) => compare(a.event?.event_date, b.event?.event_date) || compare(a.enquiry.submitted_at, b.enquiry.submitted_at))
  })
}

function toRow({ customer, eventCount, enquiry = null, event = null, menu = [], quotation = null, version = null, quotedItems = [], quotationStatus: status = null, negotiations = [] }) {
  const row = {
    id: enquiry?.id ?? `customer-${customer.id}`,
    customer, eventCount, enquiry, event, menu, quotation, version, quotedItems, negotiations,
    quotationStatus: status,
    payment: enquiry ? paymentStatus(quotation) : null,
  }
  row.searchText = [
    customer.full_name, customer.email, customer.phone, customer.company_name, customer.gst_number,
    enquiry?.enquiry_number, enquiry?.contact_name, enquiry?.contact_email, enquiry?.contact_phone, enquiry?.company_name,
    event && eventTitle(event), event && EVENT_TYPES[event.event_type], event?.venue_name, event?.venue_address,
    quotation?.quotation_number, ...menu.map((m) => m.dish_name), ...quotedItems.map((i) => i.dish_name),
  ].filter(Boolean).join('\n').toLowerCase()
  row.phoneDigits = [customer.phone, enquiry?.contact_phone].map(digits).join(' ')
  return row
}

// --- Search, filters and sorting ---------------------------------------------

/** Every word must match somewhere. A typed phone number matches however it was formatted. */
function matchesSearch(row, words) {
  return words.every(
    (w) => row.searchText.includes(w) || (/^\+?[\d()-]+$/.test(w) && digits(w).length >= 4 && row.phoneDigits.includes(digits(w))),
  )
}

/**
 * `status`: an enquiry status, or 'none' for customers without an event. `quote`: a quotation
 * status, or 'none' for events without one. `from`/`to`: event dates (YYYY-MM-DD, inclusive).
 * Empty filters match everything, including customers without events.
 */
export function filterRows(rows, { q = '', status = '', type = '', quote = '', from = '', to = '' } = {}) {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return rows.filter((r) => {
    if (status && (status === 'none' ? r.enquiry : r.enquiry?.status !== status)) return false
    if (type && r.event?.event_type !== type) return false
    if (quote && (quote === 'none' ? !r.enquiry || r.quotation : r.quotationStatus !== quote)) return false
    if ((from || to) && !r.event?.event_date) return false
    if (from && r.event.event_date < from) return false
    if (to && r.event.event_date > to) return false
    return matchesSearch(r, words)
  })
}

const STATUS_ORDER = Object.keys(ENQUIRY_STATUS)
const numberOrNull = (v) => (v === null || v === undefined ? null : Number(v))

export const SORTS = {
  customer: (r) => (r.customer.full_name || r.customer.email || '').toLowerCase() || null,
  event: (r) => (r.event ? eventTitle(r.event)?.toLowerCase() : null),
  received: (r) => r.enquiry?.submitted_at,
  date: (r) => r.event?.event_date,
  guests: (r) => numberOrNull(r.event?.guest_count),
  status: (r) => (r.enquiry ? STATUS_ORDER.indexOf(r.enquiry.status) : null),
  quotation: (r) => r.quotation?.quotation_number,
  total: (r) => numberOrNull(r.version?.total_amount),
}

/** Rows with no value for the sorted column (such as customers without events) always come last. */
export function sortRows(rows, key, dir = 'asc') {
  const value = SORTS[key] ?? SORTS.received
  const sign = dir === 'desc' ? -1 : 1
  return rows
    .map((row) => [value(row) ?? null, row])
    .sort(([a, rowA], [b, rowB]) => {
      if (a === null || b === null) {
        if (a !== b) return a === null ? 1 : -1
      } else {
        const order = typeof a === 'number' ? a - b : a.localeCompare(b)
        if (order) return sign * order
      }
      return compare(rowA.customer.full_name, rowB.customer.full_name) || compare(rowA.id, rowB.id)
    })
    .map(([, row]) => row)
}
