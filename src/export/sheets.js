import { ALLERGENS, DIETARY_LABELS, PRICING_UNITS, QUANTITY_UNITS, TIERS } from '../constants/catalogue.js'
import { BUDGET_FLEXIBILITY, ENQUIRY_STATUS, EVENT_TYPES, SERVICE_TYPES } from '../constants/enquiry.js'
import { DISCOUNT_TYPES, NEGOTIATION_KINDS, NEGOTIATION_STATUS, PRICING_MODES, QUOTATION_STATUS, REQUEST_TYPES } from '../constants/quotation.js'
import { WHATSAPP_SOURCES, whatsappStatus } from '../constants/whatsapp.js'
import { PAYMENT_STATUS, buildMasterRows } from './master.js'
import { latestEntry, negotiationStatus } from '../utils/negotiation.js'

// Turns the raw database rows fetched by dataExportService into worksheet definitions
// ({ name, columns, rows }) for src/export/xlsx.js. Pure functions: no network, no DOM.
//
// `data` = { profiles, enquiries, eventDetails, menuSelections, statusHistory, adminNotes,
//            quotations, quotationVersions, quotationItems, quotationNegotiations,
//            dishes, categories, cuisines }
// Every record of every status is exported; nothing is filtered out.

const label = (map, key) => (key == null ? null : (map[key]?.label ?? map[key] ?? key))
const labels = (map, keys) => (keys ?? []).map((k) => map[k] ?? k)
const VERSION_STATUS = { draft: 'Draft', sent: 'Sent', superseded: 'Superseded' }
const SOURCE = { customer: 'Customer', ai: 'AI suggestion' }

const col = (header, value, type = 'text') => ({ header, value, type })
const byKey = (rows, key = 'id') => new Map(rows.map((r) => [r[key], r]))
function groupBy(rows, key) {
  const map = new Map()
  for (const r of rows) {
    const list = map.get(r[key])
    if (list) list.push(r)
    else map.set(r[key], [r])
  }
  return map
}
const asc = (key) => (a, b) => String(a[key] ?? '').localeCompare(String(b[key] ?? ''))
const desc = (key) => (a, b) => String(b[key] ?? '').localeCompare(String(a[key] ?? ''))
const latest = (rows, key) => rows.reduce((best, r) => (r[key] && (!best || r[key] > best) ? r[key] : best), null)

/** Lookup tables shared by every sheet. */
export function indexData(data) {
  const profiles = byKey(data.profiles)
  const enquiries = byKey(data.enquiries)
  const events = byKey(data.eventDetails, 'enquiry_id')
  const versions = byKey(data.quotationVersions)
  const quotations = byKey(data.quotations)
  const quotationsByEnquiry = groupBy([...data.quotations].sort(asc('created_at')), 'enquiry_id')
  const versionsByQuotation = groupBy(data.quotationVersions, 'quotation_id')
  const selectionsByEnquiry = groupBy(data.menuSelections, 'enquiry_id')
  const enquiriesByCustomer = groupBy(data.enquiries, 'customer_id')
  const negotiationsByQuotation = groupBy([...data.quotationNegotiations].sort((a, b) => a.id - b.id), 'quotation_id')
  const itemsByVersion = groupBy(data.quotationItems, 'version_id')
  // There is one quotation per enquiry (create_quotation()); if that ever changes, the latest is used.
  const quotationOf = (enquiryId) => quotationsByEnquiry.get(enquiryId)?.at(-1) ?? null
  const currentVersion = (q) => (q?.current_version_id ? versions.get(q.current_version_id) : null)
  const person = (id) => {
    const p = id ? profiles.get(id) : null
    return p ? p.full_name || p.email : null
  }
  return {
    profiles, enquiries, events, versions, quotations, quotationsByEnquiry, versionsByQuotation,
    selectionsByEnquiry, enquiriesByCustomer, itemsByVersion, negotiationsByQuotation, quotationOf, currentVersion, person,
  }
}

const customerRows = (data) => data.profiles.filter((p) => p.role === 'customer').sort(asc('created_at'))

export function customersSheet(data, ix = indexData(data), rows = customerRows(data)) {
  const quotationsByCustomer = groupBy(data.quotations, 'customer_id')
  const stats = (p) => {
    const enquiries = ix.enquiriesByCustomer.get(p.id) ?? []
    const quotes = quotationsByCustomer.get(p.id) ?? []
    const accepted = quotes.filter((q) => q.status === 'accepted')
    return {
      enquiries: enquiries.length,
      events: enquiries.filter((e) => ['confirmed', 'completed'].includes(e.status)).length,
      quotes: quotes.length,
      accepted: accepted.length,
      acceptedValue: accepted.reduce((sum, q) => sum + Number(ix.currentVersion(q)?.total_amount ?? 0), 0),
      lastEnquiry: latest(enquiries, 'submitted_at'),
    }
  }
  const s = new Map(rows.map((p) => [p.id, stats(p)]))
  return {
    name: 'Customers',
    rows,
    columns: [
      col('Full name', (p) => p.full_name),
      col('Email', (p) => p.email),
      col('Phone', (p) => p.phone),
      col('WhatsApp consent', (p) => whatsappStatus(p).label),
      col('WhatsApp consent given (IST)', (p) => p.whatsapp_consent_at, 'datetime'),
      col('WhatsApp consent source', (p) => label(WHATSAPP_SOURCES, p.whatsapp_consent_source)),
      col('WhatsApp consent withdrawn (IST)', (p) => p.whatsapp_withdrawn_at, 'datetime'),
      col('Address', (p) => p.address),
      col('Company', (p) => p.company_name),
      col('GSTIN', (p) => p.gst_number),
      col('Registered (IST)', (p) => p.created_at, 'datetime'),
      col('Profile updated (IST)', (p) => p.updated_at, 'datetime'),
      col('Enquiries', (p) => s.get(p.id).enquiries, 'integer'),
      col('Confirmed / completed events', (p) => s.get(p.id).events, 'integer'),
      col('Quotations received', (p) => s.get(p.id).quotes, 'integer'),
      col('Quotations accepted', (p) => s.get(p.id).accepted, 'integer'),
      col('Accepted value (₹)', (p) => s.get(p.id).acceptedValue, 'money'),
      col('Last enquiry (IST)', (p) => s.get(p.id).lastEnquiry, 'datetime'),
      col('Customer ID', (p) => p.id),
    ],
  }
}

export function enquiriesSheet(data, ix = indexData(data)) {
  const rows = [...data.enquiries].sort(desc('submitted_at'))
  const ev = (e) => ix.events.get(e.id) ?? {}
  const quote = (e) => ix.quotationOf(e.id)
  return {
    name: 'Enquiries & Events',
    rows,
    columns: [
      col('Enquiry no.', (e) => e.enquiry_number),
      col('Status', (e) => label(ENQUIRY_STATUS, e.status)),
      col('Submitted (IST)', (e) => e.submitted_at, 'datetime'),
      col('Last updated (IST)', (e) => e.updated_at, 'datetime'),
      col('Account name', (e) => ix.profiles.get(e.customer_id)?.full_name),
      col('Account email', (e) => ix.profiles.get(e.customer_id)?.email),
      col('Contact name', (e) => e.contact_name),
      col('Contact phone', (e) => e.contact_phone),
      col('Contact email', (e) => e.contact_email),
      col('Address', (e) => e.address),
      col('Company', (e) => e.company_name),
      col('GSTIN', (e) => e.gst_number),
      col('Event type', (e) => (ev(e).event_type === 'other' ? `Other: ${ev(e).event_type_other ?? ''}` : label(EVENT_TYPES, ev(e).event_type))),
      col('Event date', (e) => ev(e).event_date, 'date'),
      col('Event time', (e) => ev(e).event_time?.slice(0, 5)),
      col('Venue', (e) => ev(e).venue_name),
      col('Venue address', (e) => ev(e).venue_address),
      col('Guests', (e) => ev(e).guest_count, 'integer'),
      col('Service style', (e) => label(SERVICE_TYPES, ev(e).service_type)),
      col('Cuisine preferences', (e) => ev(e).cuisine_preferences),
      col('Dietary requirements', (e) => ev(e).dietary_requirements),
      col('Special instructions', (e) => ev(e).special_instructions),
      col('Total budget (₹)', (e) => e.total_budget, 'money'),
      col('Per-person budget (₹)', (e) => e.per_person_budget, 'money'),
      col('Budget flexibility', (e) => label(BUDGET_FLEXIBILITY, e.budget_flexibility)),
      col('Dishes selected', (e) => (ix.selectionsByEnquiry.get(e.id) ?? []).length, 'integer'),
      col('Estimated menu total (₹)', (e) => e.estimated_menu_total, 'money'),
      col('Quotation no.', (e) => quote(e)?.quotation_number),
      col('Quotation status', (e) => label(QUOTATION_STATUS, quote(e)?.status)),
      col('Quoted total (₹)', (e) => ix.currentVersion(quote(e))?.total_amount, 'money'),
      col('Enquiry ID', (e) => e.id),
      col('Customer ID', (e) => e.customer_id),
    ],
  }
}

export function menuSelectionsSheet(data, ix = indexData(data)) {
  const enquiryOf = (m) => ix.enquiries.get(m.enquiry_id) ?? {}
  const rows = [...data.menuSelections].sort(
    (a, b) =>
      String(enquiryOf(b).submitted_at ?? '').localeCompare(String(enquiryOf(a).submitted_at ?? '')) ||
      asc('created_at')(a, b) ||
      asc('dish_name')(a, b),
  )
  return {
    name: 'Selected Dishes',
    rows,
    columns: [
      col('Enquiry no.', (m) => enquiryOf(m).enquiry_number),
      col('Enquiry status', (m) => label(ENQUIRY_STATUS, enquiryOf(m).status)),
      col('Event date', (m) => ix.events.get(m.enquiry_id)?.event_date, 'date'),
      col('Guests', (m) => ix.events.get(m.enquiry_id)?.guest_count, 'integer'),
      col('Contact name', (m) => enquiryOf(m).contact_name),
      col('Dish', (m) => m.dish_name),
      col('Category', (m) => m.category_name),
      col('Cuisine', (m) => m.cuisine_name),
      col('Dietary', (m) => labels(DIETARY_LABELS, m.dietary_labels)),
      col('Tier', (m) => label(TIERS, m.tier)),
      col('Pricing unit', (m) => label(PRICING_UNITS, m.pricing_unit)),
      col('Quantity', (m) => m.quantity, 'number'),
      col('Unit price (₹)', (m) => m.unit_price, 'money'),
      col('Line total (₹)', (m) => m.line_total, 'money'),
      col('Added by', (m) => label(SOURCE, m.source)),
      col('Added (IST)', (m) => m.created_at, 'datetime'),
      col('Dish ID', (m) => m.dish_id),
      col('Enquiry ID', (m) => m.enquiry_id),
    ],
  }
}

export function statusHistorySheet(data, ix = indexData(data)) {
  const rows = [...data.statusHistory].sort(
    (a, b) =>
      String(ix.enquiries.get(a.enquiry_id)?.enquiry_number ?? '').localeCompare(String(ix.enquiries.get(b.enquiry_id)?.enquiry_number ?? '')) ||
      asc('created_at')(a, b),
  )
  return {
    name: 'Status History',
    rows,
    columns: [
      col('Enquiry no.', (h) => ix.enquiries.get(h.enquiry_id)?.enquiry_number),
      col('From', (h) => label(ENQUIRY_STATUS, h.from_status) ?? '(new)'),
      col('To', (h) => label(ENQUIRY_STATUS, h.to_status)),
      col('Changed by', (h) => ix.person(h.changed_by) ?? 'System'),
      col('Changed (IST)', (h) => h.created_at, 'datetime'),
      col('Enquiry ID', (h) => h.enquiry_id),
    ],
  }
}

export function adminNotesSheet(data, ix = indexData(data)) {
  const rows = [...data.adminNotes].sort(asc('created_at'))
  return {
    name: 'Internal Notes',
    rows,
    columns: [
      col('Enquiry no.', (n) => ix.enquiries.get(n.enquiry_id)?.enquiry_number),
      col('Note', (n) => n.body),
      col('Author', (n) => ix.person(n.author_id) ?? 'System'),
      col('Written (IST)', (n) => n.created_at, 'datetime'),
      col('Edited (IST)', (n) => (n.updated_at !== n.created_at ? n.updated_at : null), 'datetime'),
      col('Enquiry ID', (n) => n.enquiry_id),
    ],
  }
}

export function quotationsSheet(data, ix = indexData(data)) {
  const rows = [...data.quotations].sort(desc('created_at'))
  const enquiryOf = (q) => ix.enquiries.get(q.enquiry_id) ?? {}
  const versionsOf = (q) => ix.versionsByQuotation.get(q.id) ?? []
  return {
    name: 'Quotations',
    rows,
    columns: [
      col('Quotation no.', (q) => q.quotation_number),
      col('Enquiry no.', (q) => enquiryOf(q).enquiry_number),
      col('Status', (q) => label(QUOTATION_STATUS, q.status)),
      col('Customer', (q) => ix.profiles.get(q.customer_id)?.full_name || enquiryOf(q).contact_name),
      col('Customer email', (q) => ix.profiles.get(q.customer_id)?.email),
      col('Event date', (q) => ix.events.get(q.enquiry_id)?.event_date, 'date'),
      col('Current version', (q) => ix.currentVersion(q)?.version_number, 'integer'),
      col('Versions', (q) => versionsOf(q).length, 'integer'),
      col('Current total (₹)', (q) => ix.currentVersion(q)?.total_amount, 'money'),
      col('Advance (₹)', (q) => ix.currentVersion(q)?.advance_amount, 'money'),
      col('Balance (₹)', (q) => ix.currentVersion(q)?.balance_amount, 'money'),
      col('Valid until', (q) => ix.currentVersion(q)?.valid_until, 'date'),
      col('Last sent (IST)', (q) => latest(versionsOf(q), 'sent_at'), 'datetime'),
      col('Customer replied (IST)', (q) => q.responded_at, 'datetime'),
      col('Customer note', (q) => q.customer_response_note),
      col('Created (IST)', (q) => q.created_at, 'datetime'),
      col('Last updated (IST)', (q) => q.updated_at, 'datetime'),
      col('Quotation ID', (q) => q.id),
      col('Enquiry ID', (q) => q.enquiry_id),
    ],
  }
}

const charges = (list) =>
  (Array.isArray(list) ? list : []).map((c) => `${c.label}: ${Number(c.amount).toFixed(2)}`).join('; ')

function sortVersions(rows, ix) {
  return rows.sort(
    (a, b) =>
      String(ix.quotations.get(b.quotation_id)?.created_at ?? '').localeCompare(String(ix.quotations.get(a.quotation_id)?.created_at ?? '')) ||
      a.quotation_id.localeCompare(b.quotation_id) ||
      a.version_number - b.version_number,
  )
}

export function quotationVersionsSheet(data, ix = indexData(data)) {
  const rows = sortVersions([...data.quotationVersions], ix)
  const q = (v) => ix.quotations.get(v.quotation_id) ?? {}
  return {
    name: 'Quotation Versions',
    rows,
    columns: [
      col('Quotation no.', (v) => q(v).quotation_number),
      col('Enquiry no.', (v) => ix.enquiries.get(q(v).enquiry_id)?.enquiry_number),
      col('Version', (v) => v.version_number, 'integer'),
      col('Version status', (v) => VERSION_STATUS[v.status] ?? v.status),
      col('Current version', (v) => q(v).current_version_id === v.id, 'boolean'),
      col('Quotation status', (v) => label(QUOTATION_STATUS, q(v).status)),
      col('Pricing', (v) => label(PRICING_MODES, v.pricing_mode)),
      col('Guests', (v) => v.guest_count, 'integer'),
      col('Per-person rate (₹)', (v) => v.per_person_rate, 'money'),
      col('Items total (₹)', (v) => v.items_total, 'money'),
      col('Subtotal (₹)', (v) => v.subtotal, 'money'),
      col('Additional charges', (v) => charges(v.additional_charges)),
      col('Additional charges total (₹)', (v) => v.additional_charges_total, 'money'),
      col('Discount type', (v) => label(DISCOUNT_TYPES, v.discount_type)),
      col('Discount value', (v) => v.discount_value, 'number'),
      col('Discount (₹)', (v) => v.discount_amount, 'money'),
      col('Taxable amount (₹)', (v) => v.taxable_amount, 'money'),
      col('GST rate', (v) => v.gst_rate, 'percent'),
      col('GST (₹)', (v) => v.gst_amount, 'money'),
      col('Total (₹)', (v) => v.total_amount, 'money'),
      col('Advance (₹)', (v) => v.advance_amount, 'money'),
      col('Balance (₹)', (v) => v.balance_amount, 'money'),
      col('Valid until', (v) => v.valid_until, 'date'),
      col('Sent (IST)', (v) => v.sent_at, 'datetime'),
      col('Terms', (v) => v.terms),
      col('Note to customer', (v) => v.notes_to_customer),
      col('Created (IST)', (v) => v.created_at, 'datetime'),
      col('Last updated (IST)', (v) => v.updated_at, 'datetime'),
      col('Version ID', (v) => v.id),
      col('Quotation ID', (v) => v.quotation_id),
    ],
  }
}

export function quotationItemsSheet(data, ix = indexData(data)) {
  const versionOf = (i) => ix.versions.get(i.version_id) ?? {}
  const q = (i) => ix.quotations.get(versionOf(i).quotation_id) ?? {}
  const order = new Map(sortVersions([...data.quotationVersions], ix).map((v, n) => [v.id, n]))
  const rows = [...data.quotationItems].sort(
    (a, b) => (order.get(a.version_id) ?? 1e9) - (order.get(b.version_id) ?? 1e9) || a.sort_order - b.sort_order,
  )
  return {
    name: 'Quotation Items',
    rows,
    columns: [
      col('Quotation no.', (i) => q(i).quotation_number),
      col('Enquiry no.', (i) => ix.enquiries.get(q(i).enquiry_id)?.enquiry_number),
      col('Version', (i) => versionOf(i).version_number, 'integer'),
      col('Version status', (i) => VERSION_STATUS[versionOf(i).status] ?? versionOf(i).status),
      col('Line', (i) => i.sort_order, 'integer'),
      col('Item', (i) => i.dish_name),
      col('Description', (i) => i.description),
      col('Category', (i) => i.category_name),
      col('Cuisine', (i) => i.cuisine_name),
      col('Pricing unit', (i) => label(PRICING_UNITS, i.pricing_unit)),
      col('Quantity', (i) => i.quantity, 'number'),
      col('Unit price (₹)', (i) => i.unit_price, 'money'),
      col('Line total (₹)', (i) => i.line_total, 'money'),
      col('Dish ID', (i) => i.dish_id),
      col('Version ID', (i) => i.version_id),
    ],
  }
}

const BY = { customer: 'Customer', admin: 'Owner' }
const requestTypes = (n) => n.request_types.map((t) => REQUEST_TYPES[t]?.label ?? t)

/** Every request, counter-offer and answer, oldest first within each quotation. */
export function negotiationsSheet(data, ix = indexData(data)) {
  const rows = [...data.quotationNegotiations].sort(
    (a, b) =>
      String(ix.quotations.get(b.quotation_id)?.created_at ?? '').localeCompare(String(ix.quotations.get(a.quotation_id)?.created_at ?? '')) ||
      a.quotation_id.localeCompare(b.quotation_id) ||
      a.id - b.id,
  )
  const q = (n) => ix.quotations.get(n.quotation_id) ?? {}
  return {
    name: 'Quotation Negotiations',
    rows,
    columns: [
      col('Quotation no.', (n) => q(n).quotation_number),
      col('Enquiry no.', (n) => ix.enquiries.get(q(n).enquiry_id)?.enquiry_number),
      col('Date (IST)', (n) => n.created_at, 'datetime'),
      col('By', (n) => BY[n.actor_role]),
      col('User', (n) => ix.person(n.actor_id)),
      col('Action', (n) => NEGOTIATION_KINDS[n.kind] ?? n.kind),
      col('Asked for', requestTypes),
      col('Amount (₹)', (n) => n.amount, 'money'),
      col('Guests', (n) => n.guest_count, 'integer'),
      col('Message', (n) => n.message),
      col('Version', (n) => ix.versions.get(n.version_id)?.version_number, 'integer'),
      col('Version ID', (n) => n.version_id),
      col('Quotation ID', (n) => n.quotation_id),
    ],
  }
}

export function dishesSheet(data) {
  const categories = byKey(data.categories)
  const cuisines = byKey(data.cuisines)
  const rows = [...data.dishes].sort(
    (a, b) =>
      String(categories.get(a.category_id)?.name ?? '').localeCompare(String(categories.get(b.category_id)?.name ?? '')) ||
      asc('name')(a, b),
  )
  return {
    name: 'Menu Catalogue',
    rows,
    columns: [
      col('Dish', (d) => d.name),
      col('Category', (d) => categories.get(d.category_id)?.name),
      col('Cuisine', (d) => cuisines.get(d.cuisine_id)?.name),
      col('Price (₹)', (d) => d.price, 'money'),
      col('Pricing unit', (d) => label(PRICING_UNITS, d.pricing_unit)),
      col('Tier', (d) => label(TIERS, d.tier)),
      col('Dietary', (d) => labels(DIETARY_LABELS, d.dietary_labels)),
      col('Allergens', (d) => labels(ALLERGENS, d.allergens)),
      col('Available', (d) => d.is_available, 'boolean'),
      col('Description', (d) => d.description),
      col('Base ingredients', (d) => d.base_ingredients),
      col('Taste profile', (d) => d.taste_profile),
      col('Texture', (d) => d.texture),
      col('Cooking method', (d) => d.cooking_method),
      col('Region of origin', (d) => d.region_origin),
      col('Added (IST)', (d) => d.created_at, 'datetime'),
      col('Last updated (IST)', (d) => d.updated_at, 'datetime'),
      col('Dish ID', (d) => d.id),
    ],
  }
}

// Excel cells hold 32,767 characters. A list that can't fit says how many entries are left out
// rather than being cut off silently.
const LIST_CELL_CHARS = 32_000
function listText(parts, separator) {
  let text = ''
  for (const [n, part] of parts.entries()) {
    if (text.length + part.length > LIST_CELL_CHARS) return `${text}${separator}… and ${parts.length - n} more (see the Data export page)`
    text += (n ? separator : '') + part
  }
  return text
}

export const menuText = (items) =>
  listText(items.map((i) => `${i.dish_name} (${[Number(i.quantity), QUANTITY_UNITS[i.pricing_unit]].filter(Boolean).join(' ')})`), '; ')

const istTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })
/** One line per step: when, who, what, how much and their message. */
export const negotiationText = (entries) =>
  listText(
    entries.map((n) =>
      [
        `${istTime.format(new Date(n.created_at))} ${BY[n.actor_role]}: ${NEGOTIATION_KINDS[n.kind] ?? n.kind}`,
        requestTypes(n).join(', '),
        n.amount !== null && rupees.format(n.amount),
        n.guest_count !== null && `${n.guest_count} guests`,
        n.message && `"${n.message}"`,
      ].filter(Boolean).join(' | '),
    ),
    '\n',
  )

/**
 * Customer & Event Master workbook. The customer and event columns are the ones from the
 * Customers and Enquiries & Events sheets, so a column added there appears here too.
 */
export function masterSheets(data, ix = indexData(data)) {
  const rows = buildMasterRows(data, ix)
  const customers = [...new Map(rows.map((r) => [r.customer.id, r.customer])).values()]
  const customerSheet = customersSheet(data, ix, customers)
  const isId = (c) => c.header.endsWith(' ID')
  const idsLast = (columns) => [...columns.filter((c) => !isId(c)), ...columns.filter(isId)]
  // Reuse a column on master rows: blank when the row has no such record.
  const on = (pick) => (c) => ({ ...c, value: (r) => (pick(r) ? c.value(pick(r)) : null) })

  const eventColumns = idsLast([
    // Replaced below: the master shows a sent quotation past its date as expired.
    ...enquiriesSheet(data, ix).columns.filter((c) => c.header !== 'Quotation status').map(on((r) => r.enquiry)),
    col('Quotation status', (r) => label(QUOTATION_STATUS, r.quotationStatus)),
    col('Quotation version', (r) => r.version?.version_number, 'integer'),
    col('Quotation valid until', (r) => r.version?.valid_until, 'date'),
    col('Customer replied (IST)', (r) => r.quotation?.responded_at, 'datetime'),
    col('Advance payable (₹)', (r) => r.version?.advance_amount, 'money'),
    col('Balance payable (₹)', (r) => r.version?.balance_amount, 'money'),
    col('Payment status', (r) => label(PAYMENT_STATUS, r.payment)),
    col('Negotiation status', (r) => label(NEGOTIATION_STATUS, negotiationStatus(r.negotiations))),
    col('Last requested budget (₹)', (r) => latestEntry(r.negotiations.filter((n) => n.amount !== null && n.kind === 'request'))?.amount, 'money'),
    col('Negotiation history', (r) => negotiationText(r.negotiations)),
    col('Selected menu', (r) => menuText(r.menu)),
    col('Quoted menu', (r) => menuText(r.quotedItems)),
  ])

  const eventHeaders = new Set(eventColumns.map((c) => c.header))
  const customerColumns = customerSheet.columns.map(on((r) => r.customer))
  const repeated = new Set(['Account name', 'Account email', 'Customer ID']) // already in the customer columns
  return [
    { ...customerSheet, name: 'Customer Master' },
    { name: 'Event Master', rows: rows.filter((r) => r.enquiry).sort((a, b) => desc('submitted_at')(a.enquiry, b.enquiry)), columns: eventColumns },
    {
      name: 'Consolidated Customer & Event', // Excel allows 31 characters
      rows,
      columns: idsLast([
        ...customerColumns.map((c) => (eventHeaders.has(c.header) && !isId(c) ? { ...c, header: `Account ${c.header}` } : c)),
        ...eventColumns.filter((c) => !repeated.has(c.header)),
      ]),
    },
  ]
}

/** First sheet of the full workbook: when, who, and how many rows each sheet holds. */
export function summarySheet(sheets, { generatedAt, generatedBy }) {
  const rows = [
    { item: 'Generated (IST)', value: generatedAt, type: 'datetime' },
    { item: 'Generated by', value: generatedBy },
    { item: 'Scope', value: 'Every record of every status, including cancelled, declined, completed and draft.' },
    { item: 'Times', value: 'All dates and times are India Standard Time (IST).' },
    ...sheets.map((s) => ({ item: `${s.name} (rows)`, value: s.rows.length, type: 'integer' })),
  ]
  return {
    name: 'Summary',
    rows,
    columns: [
      col('Item', (r) => r.item),
      // Mixed types in one column: each row says how its value is written.
      { header: 'Value', value: (r) => r.value, type: 'text', typeOf: (r) => r.type ?? 'text' },
    ],
  }
}

/** The export bundles offered in the UI. */
export const EXPORTS = {
  customers: {
    title: 'Customers',
    file: 'customers',
    tables: ['profiles', 'enquiries', 'quotations', 'quotationVersions'],
    build: (data, ix) => [customersSheet(data, ix)],
  },
  enquiries: {
    title: 'Events & enquiries',
    file: 'events-and-enquiries',
    tables: ['profiles', 'enquiries', 'eventDetails', 'menuSelections', 'statusHistory', 'adminNotes', 'quotations', 'quotationVersions'],
    build: (data, ix) => [
      enquiriesSheet(data, ix),
      menuSelectionsSheet(data, ix),
      statusHistorySheet(data, ix),
      adminNotesSheet(data, ix),
    ],
  },
  quotations: {
    title: 'Quotations',
    file: 'quotations',
    tables: ['profiles', 'enquiries', 'eventDetails', 'quotations', 'quotationVersions', 'quotationItems', 'quotationNegotiations'],
    build: (data, ix) => [quotationsSheet(data, ix), quotationVersionsSheet(data, ix), quotationItemsSheet(data, ix), negotiationsSheet(data, ix)],
  },
  master: {
    title: 'Customer & Event Master',
    file: 'customer-event-master',
    tables: ['profiles', 'enquiries', 'eventDetails', 'menuSelections', 'quotations', 'quotationVersions', 'quotationItems', 'quotationNegotiations'],
    build: (data, ix) => masterSheets(data, ix),
  },
  all: {
    title: 'All data',
    file: 'all-data',
    tables: [
      'profiles', 'enquiries', 'eventDetails', 'menuSelections', 'statusHistory', 'adminNotes',
      'quotations', 'quotationVersions', 'quotationItems', 'quotationNegotiations', 'dishes', 'categories', 'cuisines',
    ],
    build: (data, ix) => [
      customersSheet(data, ix),
      enquiriesSheet(data, ix),
      menuSelectionsSheet(data, ix),
      statusHistorySheet(data, ix),
      adminNotesSheet(data, ix),
      quotationsSheet(data, ix),
      quotationVersionsSheet(data, ix),
      quotationItemsSheet(data, ix),
      negotiationsSheet(data, ix),
      dishesSheet(data),
    ],
    summary: true,
  },
}

/** Tables an export doesn't fetch are treated as empty. */
const withAllTables = (partialData) => Object.fromEntries(EXPORTS.all.tables.map((t) => [t, partialData[t] ?? []]))

/** The rows shown on the Customer & Event Master page (the same ones its Excel file is built from). */
export function masterRows(partialData) {
  const data = withAllTables(partialData)
  return buildMasterRows(data, indexData(data))
}

/** Build the sheets for one export. */
export function buildExportSheets(kind, partialData, meta) {
  const spec = EXPORTS[kind]
  if (!spec) throw new Error(`Unknown export: ${kind}`)
  const data = withAllTables(partialData)
  const ix = indexData(data)
  const sheets = spec.build(data, ix)
  return spec.summary ? [summarySheet(sheets, meta), ...sheets] : sheets
}
