import { supabase } from '@/lib/supabase.js'

// Quotation tables are read-only through the API (even for admins). Every change goes
// through the validated functions in supabase/migrations/20261126090000_quotation_workflow.sql,
// and all totals are computed by the database.

const VERSION_COLUMNS =
  'id, version_number, status, pricing_mode, guest_count, per_person_rate, items_total, subtotal, ' +
  'additional_charges, additional_charges_total, discount_type, discount_value, discount_amount, ' +
  'taxable_amount, gst_rate, gst_amount, total_amount, advance_amount, balance_amount, terms, ' +
  'notes_to_customer, valid_until, sent_at, created_at, updated_at, pricing_pending, ' +
  'items:quotation_items(id, dish_id, dish_name, description, category_name, cuisine_name, unit_price, ' +
  'pricing_unit, quantity, line_total, sort_order)'

// quotations ↔ quotation_versions has two foreign keys, so the embed names the one to use.
const QUOTATION_COLUMNS =
  'id, quotation_number, enquiry_id, customer_id, status, approval_status, submitted_at, review_message, current_version_id, customer_response_note, responded_at, created_at, ' +
  'reviews:quotation_reviews(id, action, message, total_amount, created_at, actor:profiles(full_name)), ' +
  'enquiry:enquiries(id, enquiry_number, status, source, contact_name, contact_phone, contact_email, company_name, ' +
  'gst_number, address, total_budget, per_person_budget, budget_flexibility, ' +
  'event:event_details(event_type, event_type_other, event_date, event_time, venue_name, venue_address, ' +
  'guest_count, service_type, dietary_requirements)), ' +
  // Customers can't read the owner's profile, so `actor` is null for them on the owner's entries.
  'negotiations:quotation_negotiations(id, version_id, actor_role, kind, request_types, amount, guest_count, message, ' +
  'created_at, actor:profiles(full_name)), ' +
  `versions:quotation_versions!quotation_versions_quotation_id_fkey(${VERSION_COLUMNS})`

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function run(query) {
  const { data, error } = await query
  if (error) throw error
  return data
}

/**
 * Admins get every version (including the draft); customers only see sent versions
 * of their own quotations (RLS). Versions are newest first, items in saved order.
 */
export async function getQuotation(id) {
  const notFound = Object.assign(new Error('Quotation not found.'), { code: 'PGRST116' })
  if (!UUID_RE.test(id)) throw notFound
  const data = await run(supabase.from('quotations').select(QUOTATION_COLUMNS).eq('id', id).maybeSingle())
  if (!data) throw notFound
  data.versions.sort((a, b) => b.version_number - a.version_number)
  for (const v of data.versions) v.items.sort((a, b) => a.sort_order - b.sort_order)
  return data
}

/** Returns the quotation id (an existing one if the enquiry already has a quotation). */
export function createQuotation(enquiryId) {
  return run(supabase.rpc('create_quotation', { p_enquiry_id: enquiryId }))
}

/** `draft` is the builder's form state; values are validated again by the database. */
export function saveQuotationDraft(quotationId, draft) {
  return run(
    supabase.rpc('save_quotation_draft', {
      p_quotation_id: quotationId,
      p_draft: {
        pricing_mode: draft.pricing_mode,
        guest_count: draft.guest_count,
        per_person_rate: draft.per_person_rate,
        additional_charges: draft.additional_charges.map(({ label, amount }) => ({ label, amount })),
        discount_type: draft.discount_type,
        discount_value: draft.discount_value,
        gst_rate: draft.gst_rate,
        advance_amount: draft.advance_amount,
        valid_until: draft.valid_until,
        terms: draft.terms,
        notes_to_customer: draft.notes_to_customer,
        items: draft.items.map((i) => ({
          dish_id: i.dish_id,
          dish_name: i.dish_name,
          description: i.description,
          category_name: i.category_name,
          cuisine_name: i.cuisine_name,
          unit_price: i.unit_price,
          pricing_unit: i.pricing_unit,
          quantity: i.quantity,
        })),
      },
    }),
  )
}

/** `answer` ({ decision: 'accept' | 'counter', message }) is needed when the customer has an open request. */
export function sendQuotation(quotationId, answer = null) {
  return run(
    supabase.rpc('send_quotation', {
      p_quotation_id: quotationId,
      ...(answer && { p_decision: answer.decision, p_message: answer.message.trim() || null }),
    }),
  )
}

/** Owner: turn down the customer's open request. The quotation stays as it is. */
export function rejectQuotationRequest(quotationId, message) {
  return run(supabase.rpc('reject_quotation_request', { p_quotation_id: quotationId, p_message: message.trim() || null }))
}

/** Customer: ask for changes to the version they were shown. This never changes the quotation. */
export function requestQuotationChange(quotationId, versionId, { types, amount, guests, message }) {
  return run(
    supabase.rpc('request_quotation_change', {
      p_quotation_id: quotationId,
      p_version_id: versionId,
      p_types: types,
      p_message: message.trim(),
      p_amount: amount.trim() || null,
      p_guest_count: types.includes('guests') ? guests.trim() : null,
    }),
  )
}

export function createRevision(quotationId) {
  return run(supabase.rpc('create_quotation_revision', { p_quotation_id: quotationId }))
}

export function withdrawQuotation(quotationId, message) {
  return run(supabase.rpc('withdraw_quotation', { p_quotation_id: quotationId, p_message: message || null }))
}

/** Resolves to true when the whole quotation was deleted (it had never been sent). */
export function discardDraft(quotationId) {
  return run(supabase.rpc('discard_quotation_draft', { p_quotation_id: quotationId }))
}

/**
 * One version as a PDF from /api/quotation-pdf (built on the server with the caller's own
 * session, so RLS decides access): { blob, filename }. Nothing is uploaded or made public.
 */
export async function fetchQuotationPdf(quotationId, versionId) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Your session has expired. Please sign in again.')

  const params = new URLSearchParams({ quotation: quotationId, version: versionId })
  let response
  try {
    response = await fetch(`/api/quotation-pdf?${params}`, { headers: { authorization: `Bearer ${token}` } })
  } catch (err) {
    throw new Error('Network error. Check your internet connection and try again.', { cause: err })
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new Error(body?.error ?? "We couldn't create the PDF. Please try again.")
  }

  const blob = await response.blob()
  const filename =
    /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? 'quotation.pdf'
  return { blob, filename }
}

/** Saves a blob to the device's downloads under `filename`. */
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Downloads one version as a PDF, saved with the server's filename. */
export async function downloadQuotationPdf(quotationId, versionId) {
  const { blob, filename } = await fetchQuotationPdf(quotationId, versionId)
  saveBlob(blob, filename)
}

/**
 * Owner: emails the current sent version's PDF to the customer's registered address
 * (/api/quotation-email, through Resend). Never throws: resolves to
 * { status: 'sent' | 'sending' | 'failed' | 'skipped', recipient?, messageId?, alreadySent?, error? }.
 * 'skipped' means a test address (@example.com): nothing was sent.
 * Calling it again for a version that was already emailed sends nothing.
 */
export async function emailQuotation(quotationId) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { status: 'failed', error: 'Your session has expired. Please sign in again.' }
  try {
    const response = await fetch('/api/quotation-email', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ quotation: quotationId }),
    })
    const body = await response.json().catch(() => null)
    if (body?.status) return body
    return { status: 'failed', error: `The email service returned an error (${response.status}).` }
  } catch {
    return { status: 'failed', error: 'Network error. Check your internet connection and retry the email.' }
  }
}

/** Owner: the email log for a quotation (one row per emailed version). Empty if unavailable. */
export async function listQuotationEmails(quotationId) {
  const { data, error } = await supabase
    .from('quotation_emails')
    .select('id, version_id, recipient_email, status, resend_message_id, attempts, last_error, sent_at, updated_at')
    .eq('quotation_id', quotationId)
  if (error) {
    // e.g. the migration isn't applied yet: the quotation page must still work.
    console.warn('quotation emails unavailable', error.message)
    return []
  }
  return data
}

/** Customer: `decision` is 'accept' or 'reject'; `versionId` is the version they reviewed. */
export function respondToQuotation(quotationId, versionId, decision, note) {
  return run(
    supabase.rpc('respond_to_quotation', {
      p_quotation_id: quotationId,
      p_version_id: versionId,
      p_decision: decision,
      p_note: note || null,
    }),
  )
}

// --- Package quotations and approval (upgrade) ------------------------------------------
// Salespersons (on assigned events) and admins prepare; only admins approve (send).

export function refreshPackageQuotation(quotationId) {
  return run(supabase.rpc('refresh_package_quotation', { p_quotation_id: quotationId }))
}

/** Admin: prices, discount, terms; salesperson: notes only (the database enforces this). */
export function savePackageQuotation(quotationId, payload) {
  return run(supabase.rpc('save_package_quotation', { p_quotation_id: quotationId, p_payload: payload }))
}

export function submitForApproval(quotationId, message) {
  return run(supabase.rpc('submit_quotation_for_approval', { p_quotation_id: quotationId, p_message: message?.trim() || null }))
}

/** Admin: decision is 'request_changes' or 'reject'. Approval = sendQuotation(). */
export function reviewQuotation(quotationId, decision, message) {
  return run(supabase.rpc('review_quotation', { p_quotation_id: quotationId, p_decision: decision, p_message: message?.trim() || null }))
}

export function markEventFinal(enquiryId, note) {
  return run(supabase.rpc('mark_event_final', { p_enquiry_id: enquiryId, p_note: note?.trim() || null }))
}

/** Owner: deliberately email the current version again (new copy). Never throws. */
export async function resendQuotationEmail(quotationId) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { status: 'failed', error: 'Your session has expired. Please sign in again.' }
  try {
    const response = await fetch('/api/quotation-email', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ quotation: quotationId, resend: true }),
    })
    const body = await response.json().catch(() => null)
    return body?.status ? body : { status: 'failed', error: `The email service returned an error (${response.status}).` }
  } catch {
    return { status: 'failed', error: 'Network error. Check your internet connection and retry the email.' }
  }
}

export const PACKAGE_COLUMNS =
  'functions:quotation_functions(id, function_id, name, function_date, function_time, guest_count, food_preference, segment, package_name, ' +
  'catalogue_rate, rate_override, rate, min_guests, billable_guests, package_amount, addons_amount, adjustment, adjustment_note, total, pricing_pending, notes, sort_order, ' +
  'lines:quotation_addon_lines(id, name, pricing_method, is_included, catalogue_price, price_override, unit_price, quantity, amount, sort_order))'

/** Package details of one version (functions, add-on lines, dishes), sorted. */
export async function getPackageVersion(versionId) {
  const v = await run(
    supabase.from('quotation_versions')
      .select(`id, status, pricing_mode, pricing_pending, subtotal, discount_type, discount_value, discount_amount, total_amount, advance_amount, balance_amount, valid_until, terms, notes_to_customer, updated_at, ${PACKAGE_COLUMNS}, items:quotation_items(id, dish_name, category_name, quotation_function_id, sort_order)`)
      .eq('id', versionId).single(),
  )
  v.functions.sort((a, b) => a.sort_order - b.sort_order)
  for (const f of v.functions) f.lines.sort((a, b) => a.sort_order - b.sort_order)
  v.items.sort((a, b) => a.sort_order - b.sort_order)
  return v
}

/** Owner: a customer's registered phone, for "Send via WhatsApp". Read-only. */
export function getCustomerPhone(customerId) {
  return run(supabase.from('profiles').select('phone').eq('id', customerId).maybeSingle())
}
