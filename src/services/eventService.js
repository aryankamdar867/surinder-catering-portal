import { supabase } from '@/lib/supabase.js'

// Events (enquiries) with their functions. Staff write only through staff_save_event()
// (validated in the database); the public website writes through /api/public-enquiry.

async function run(query) {
  const { data, error } = await query
  if (error) throw error
  return data
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const FUNCTION_COLUMNS =
  'functions:event_functions(id, name, function_date, function_time, guest_count, food_preference, segment, package_id, notes, sort_order, ' +
  'package:packages(name, code, is_custom), dishes:function_dishes(id, dish_id, dish_name, category_name, dietary_labels, sort_order), ' +
  'addons:function_addons(id, addon_id, addon_name, quantity, notes, sort_order))'

const EVENT_COLUMNS =
  'id, enquiry_number, status, source, created_by, assigned_to, assigned_at, submitted_at, contact_name, contact_phone, contact_email, company_name, ' +
  'customer:customers!enquiries_customer_ref_fkey(id, full_name, phone, email, company_name, address, gst_number, source), ' +
  'event:event_details(event_type, event_type_other, event_date, event_time, venue_name, venue_address, guest_count, service_type, dietary_requirements, special_instructions), ' +
  `${FUNCTION_COLUMNS}, ` +
  'quotations(id, quotation_number, status, approval_status, current_version_id, review_message, submitted_at, reviewed_at, ' +
  'versions:quotation_versions!quotation_versions_quotation_id_fkey(id, version_number, status, pricing_mode, pricing_pending, total_amount, valid_until, sent_at, updated_at), ' +
  'reviews:quotation_reviews(id, action, message, total_amount, created_at, actor:profiles(full_name)))'

export function sortFunctions(e) {
  e.functions?.sort((a, b) => a.sort_order - b.sort_order)
  for (const f of e.functions ?? []) {
    f.dishes?.sort((a, b) => a.sort_order - b.sort_order)
    f.addons?.sort((a, b) => a.sort_order - b.sort_order)
  }
  for (const q of e.quotations ?? []) {
    q.versions?.sort((a, b) => b.version_number - a.version_number)
    q.reviews?.sort((a, b) => b.id - a.id)
  }
  return e
}

export async function getEvent(id) {
  const notFound = Object.assign(new Error('Event not found.'), { code: 'PGRST116' })
  if (!UUID_RE.test(id)) throw notFound
  const data = await run(supabase.from('enquiries').select(EVENT_COLUMNS).eq('id', id).maybeSingle())
  if (!data) throw notFound
  return sortFunctions(data)
}

/** The salesperson's (or, for admins, every) event with quotation state, newest first. */
export function listEvents({ assignedTo } = {}) {
  let q = supabase
    .from('enquiries')
    .select('id, enquiry_number, status, source, contact_name, submitted_at, assigned_at, event:event_details(event_type, event_type_other, event_date, guest_count, venue_name), ' +
      'functions:event_functions(id), quotations(id, quotation_number, status, approval_status, review_message, versions:quotation_versions!quotation_versions_quotation_id_fkey(status, pricing_pending, total_amount))')
    .order('submitted_at', { ascending: false })
  if (assignedTo) q = q.eq('assigned_to', assignedTo)
  return run(q)
}

/** Customers the caller may see (salesperson: own and assigned; admin: all). */
export function searchCustomers(term) {
  let q = supabase.from('customers').select('id, full_name, phone, email, company_name').order('created_at', { ascending: false }).limit(20)
  const t = term.trim().replace(/[%,()]/g, '')
  if (t) q = q.or(`full_name.ilike.%${t}%,phone.ilike.%${t}%,email.ilike.%${t}%`)
  return run(q)
}

/** Builder state → staff_save_event payload. */
export function toFunctionsPayload(functions) {
  return functions.map((f) => ({
    name: f.name.trim(),
    function_date: f.function_date,
    function_time: f.function_time || null,
    guest_count: f.guest_count,
    food_preference: f.food_preference,
    segment: f.segment || 'standard',
    package_id: f.package_id,
    notes: f.notes?.trim() || null,
    dishes: f.dishes ?? [],
    addons: (f.addons ?? []).map((a) => ({ addon_id: a.addon_id, quantity: a.quantity ?? 1 })),
  }))
}

/** Saved event → builder state. */
export function toBuilderFunctions(event) {
  return (event.functions ?? []).map((f) => ({
    key: f.id,
    name: f.name,
    function_date: f.function_date,
    function_time: f.function_time?.slice(0, 5) ?? '',
    guest_count: String(f.guest_count),
    food_preference: f.food_preference ?? 'veg',
    segment: f.segment ?? 'standard',
    package_id: f.package_id ?? '',
    notes: f.notes ?? '',
    dishes: f.dishes.map((d) => d.dish_id).filter(Boolean),
    addons: f.addons.filter((a) => a.addon_id).map((a) => ({ addon_id: a.addon_id, quantity: Number(a.quantity) })),
  }))
}

export function saveEvent(enquiryId, payload) {
  return run(supabase.rpc('staff_save_event', { p_enquiry_id: enquiryId ?? null, p_payload: payload }))
}
