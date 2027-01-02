import { supabase } from '@/lib/supabase.js'
import { fetchAllRows } from '@/export/fetchAll.js'
import { fetchProfile } from '@/services/profileService.js'
import { FUNCTION_COLUMNS } from '@/services/eventService.js'

// Owner-side enquiry reads and actions. RLS lets admins read every enquiry; status
// changes go through set_enquiry_status() (direct status updates are blocked by a trigger).

// WhatsApp consent belongs to the customer's account and covers the account's phone number,
// which can differ from the enquiry's contact_phone.
const CONSENT_COLUMNS =
  'customer:profiles!enquiries_customer_id_fkey(phone, whatsapp_opt_in, whatsapp_consent_at, whatsapp_consent_source, whatsapp_withdrawn_at)'

// Salesperson the enquiry / event is assigned to (Phase 2 staff roles).
const ASSIGNEE_COLUMNS = 'assigned_to, assigned_at, assignee:profiles!enquiries_assigned_to_fkey(full_name, email, is_active)'

const LIST_COLUMNS =
  'id, enquiry_number, customer_ref, status, source, contact_name, contact_phone, company_name, estimated_menu_total, submitted_at, ' +
  `${ASSIGNEE_COLUMNS}, ` +
  'event:event_details(event_type, event_type_other, event_date, guest_count, venue_name), ' +
  `${CONSENT_COLUMNS}, ` +
  'quotations(id, quotation_number, status, approval_status, current_version_id, negotiations:quotation_negotiations(id, kind), versions:quotation_versions!quotation_versions_quotation_id_fkey(id, version_number, status, total_amount, valid_until, pricing_pending))'

const detailColumns = (versionExtras = '') =>
  'id, enquiry_number, customer_id, customer_ref, status, contact_name, contact_phone, contact_email, address, company_name, ' +
  'gst_number, total_budget, per_person_budget, budget_flexibility, estimated_menu_total, submitted_at, updated_at, ' +
  `${CONSENT_COLUMNS}, ${ASSIGNEE_COLUMNS}, source, ${FUNCTION_COLUMNS}, ` +
  'event:event_details(*), ' +
  'menu:menu_selections(id, dish_id, dish_name, category_name, cuisine_name, unit_price, pricing_unit, ' +
  'dietary_labels, tier, quantity, line_total, source, created_at), ' +
  'history:enquiry_status_history(id, from_status, to_status, created_at, by:profiles(full_name, role)), ' +
  'notes:admin_notes(id, body, author_id, created_at, updated_at, author:profiles(full_name, email)), ' +
  'quotations(id, quotation_number, status, approval_status, current_version_id, responded_at, customer_response_note, created_at, ' +
  'reviews:quotation_reviews(id, action, message, total_amount, created_at, actor:profiles(full_name)), ' +
  'negotiations:quotation_negotiations(id, version_id, actor_role, kind, request_types, amount, guest_count, message, ' +
  'created_at, actor:profiles(full_name)), ' +
  'versions:quotation_versions!quotation_versions_quotation_id_fkey(id, version_number, status, pricing_mode, per_person_rate, total_amount, valid_until, sent_at, ' +
  'functions:quotation_functions(id, function_id, name, package_name, food_preference, rate, sort_order)' +
  `${versionExtras}))`

const DETAIL_COLUMNS = detailColumns()
// The customer record also shows what was quoted.
const RECORD_COLUMNS = detailColumns(
  ', advance_amount, balance_amount, items:quotation_items(id, dish_name, category_name, unit_price, pricing_unit, quantity, line_total, sort_order)',
)

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function run(query) {
  const { data, error } = await query
  if (error) throw error
  return data
}

const byDate = (key, dir = 1) => (a, b) => dir * (new Date(a[key]) - new Date(b[key]))

/** Every enquiry, newest first. Read in pages, so none is missed once there are over 1,000. */
export async function listAllEnquiries() {
  const enquiries = await fetchAllRows(supabase, 'enquiries', { select: LIST_COLUMNS })
  return enquiries.sort(byDate('submitted_at', -1))
}

export async function getAdminEnquiry(id) {
  const notFound = Object.assign(new Error('Enquiry not found.'), { code: 'PGRST116' })
  if (!UUID_RE.test(id)) throw notFound
  const data = await run(supabase.from('enquiries').select(DETAIL_COLUMNS).eq('id', id).maybeSingle())
  if (!data) throw notFound
  if (data.customer_ref) {
    const { data: siblings } = await supabase
      .from('enquiries')
      .select('id, enquiry_number, status, submitted_at, event:event_details(event_type, event_type_other, event_date)')
      .eq('customer_ref', data.customer_ref)
      .neq('id', data.id)
      .order('submitted_at', { ascending: false })
      .limit(5)
    data.other_enquiries = siblings ?? []
  } else {
    data.other_enquiries = []
  }
  return sortDetail(data)
}

function sortDetail(data) {
  data.menu.sort(byDate('created_at'))
  data.history.sort(byDate('created_at'))
  data.notes.sort(byDate('created_at', -1))
  data.functions?.sort((a, b) => a.sort_order - b.sort_order)
  for (const q of data.quotations) q.versions.sort((a, b) => b.version_number - a.version_number)
  return data
}

/** One customer's account and every enquiry they ever made, in full, newest first. Read-only. */
export async function getCustomerRecord(customerId) {
  const notFound = Object.assign(new Error('Customer not found.'), { code: 'PGRST116' })
  if (!UUID_RE.test(customerId)) throw notFound
  const [customer, enquiries] = await Promise.all([
    fetchProfile(customerId),
    fetchAllRows(supabase, 'enquiries', { select: RECORD_COLUMNS, filter: (q) => q.eq('customer_id', customerId) }),
  ])
  for (const e of enquiries) {
    sortDetail(e)
    for (const v of e.quotations.flatMap((q) => q.versions)) v.items.sort((a, b) => a.sort_order - b.sort_order)
  }
  return { customer, enquiries: enquiries.sort(byDate('submitted_at', -1)) }
}

export function setEnquiryStatus(id, status, message) {
  return run(
    supabase.rpc('set_enquiry_status', { p_enquiry_id: id, p_status: status, p_message: message?.trim() || null }),
  )
}

export async function deleteEnquiry(id) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Your session has expired. Please sign in again.')
  let response
  try {
    response = await fetch('/api/admin-enquiry-delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ enquiry_id: id }),
    })
  } catch {
    throw new Error('Network error. Check your internet connection and try again.')
  }
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.error || "We couldn't delete this enquiry. Please try again.")
  return result
}

// --- Internal notes (admins only; authors edit/delete their own) ------------

const NOTE_COLUMNS = 'id, body, author_id, created_at, updated_at, author:profiles(full_name, email)'

export function addNote(enquiryId, body, authorId) {
  return run(
    supabase
      .from('admin_notes')
      .insert({ enquiry_id: enquiryId, body: body.trim(), author_id: authorId })
      .select(NOTE_COLUMNS)
      .single(),
  )
}

export function updateNote(id, body) {
  return run(supabase.from('admin_notes').update({ body: body.trim() }).eq('id', id).select(NOTE_COLUMNS).single())
}

export function deleteNote(id) {
  return run(supabase.from('admin_notes').delete().eq('id', id))
}
