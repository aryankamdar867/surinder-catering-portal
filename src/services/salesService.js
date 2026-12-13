import { supabase } from '@/lib/supabase.js'

// Salesperson reads. RLS returns only enquiries assigned to the signed-in, ACTIVE salesperson
// (and the event, menu, history and quotations under them). Nothing here writes.

const LIST_COLUMNS =
  'id, enquiry_number, status, contact_name, contact_phone, company_name, submitted_at, assigned_at, ' +
  'event:event_details(event_type, event_type_other, event_date, guest_count, venue_name), ' +
  'quotations(id, quotation_number, status)'

const DETAIL_COLUMNS =
  'id, enquiry_number, status, contact_name, contact_phone, contact_email, company_name, total_budget, ' +
  'per_person_budget, budget_flexibility, estimated_menu_total, submitted_at, assigned_at, ' +
  'event:event_details(*), ' +
  'menu:menu_selections(id, dish_name, category_name, unit_price, pricing_unit, dietary_labels, quantity, created_at), ' +
  'quotations(id, quotation_number, status, current_version_id, ' +
  'versions:quotation_versions!quotation_versions_quotation_id_fkey(id, version_number, status, total_amount, valid_until, sent_at))'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function run(query) {
  const { data, error } = await query
  if (error) throw error
  return data
}

/** The salesperson's assigned enquiries, most recently assigned first. */
export function listAssignedEnquiries(userId) {
  return run(
    supabase.from('enquiries').select(LIST_COLUMNS).eq('assigned_to', userId).order('assigned_at', { ascending: false }),
  )
}

export async function getAssignedEnquiry(id) {
  const notFound = Object.assign(new Error('Enquiry not found.'), { code: 'PGRST116' })
  if (!UUID_RE.test(id)) throw notFound
  const data = await run(supabase.from('enquiries').select(DETAIL_COLUMNS).eq('id', id).maybeSingle())
  if (!data) throw notFound
  data.menu.sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
  for (const q of data.quotations) q.versions.sort((a, b) => b.version_number - a.version_number)
  return data
}
