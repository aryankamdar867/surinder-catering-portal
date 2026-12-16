import { supabase } from '@/lib/supabase.js'

// Admin-side staff management, enquiry assignment and audit history.
// Creating and (de)activating accounts goes through /api/staff (server, secret key); the
// database re-checks that the caller is an active admin and records the change in audit_log.

const STAFF_COLUMNS = 'id, email, full_name, role, is_active, deactivated_at, created_at, created_by'

async function run(query) {
  const { data, error } = await query
  if (error) throw error
  return data
}

/** Every staff account (admins and salespersons), admins first, then by name. */
export async function listStaff() {
  const rows = await run(supabase.from('profiles').select(STAFF_COLUMNS).in('role', ['admin', 'salesperson']))
  return rows.sort((a, b) => (a.role === b.role ? (a.full_name || a.email).localeCompare(b.full_name || b.email) : a.role === 'admin' ? -1 : 1))
}

/** Active salespersons, for the assignment picker. */
export function listActiveSalespersons() {
  return run(
    supabase.from('profiles').select('id, email, full_name').eq('role', 'salesperson').eq('is_active', true).order('full_name'),
  )
}

/** Open enquiries per salesperson id (submitted, under review, quoted, confirmed). */
export async function countOpenAssignments() {
  const rows = await run(
    supabase.from('enquiries').select('assigned_to').not('assigned_to', 'is', null).in('status', ['submitted', 'under_review', 'quoted', 'confirmed']),
  )
  return rows.reduce((acc, r) => ({ ...acc, [r.assigned_to]: (acc[r.assigned_to] ?? 0) + 1 }), {})
}

async function callStaffApi(body) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Please sign in again.')
  let response
  try {
    response = await fetch('/api/staff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error('Network error. Check your internet connection and try again.')
  }
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.error || 'Something went wrong. Please try again.')
  return result
}

/** Creates a salesperson account with the admin-chosen initial password. No email is sent. */
export function createSalesperson({ email, fullName, password }) {
  return callStaffApi({ action: 'create', email, full_name: fullName, password })
}

/** Returns { staff, loginBlocked, warning? }. */
export function setStaffActive(userId, active, reason) {
  return callStaffApi({ action: 'set_active', user_id: userId, active, reason: reason?.trim() || undefined })
}

/** Assign an enquiry to a salesperson, or pass null to unassign. */
export function assignEnquiry(enquiryId, salespersonId) {
  return run(supabase.rpc('assign_enquiry', { p_enquiry_id: enquiryId, p_salesperson_id: salespersonId }))
}

export const AUDIT_PAGE_SIZE = 50

/** One page of the audit log, newest first. `before` is the last id of the previous page. */
export function listAuditLog({ before = null, actionPrefix = '' } = {}) {
  let query = supabase
    .from('audit_log')
    .select('id, occurred_at, actor_id, actor_email, actor_role, action, entity_table, entity_id, before_data, after_data, metadata')
    .order('id', { ascending: false })
    .limit(AUDIT_PAGE_SIZE)
  if (before) query = query.lt('id', before)
  if (actionPrefix) query = query.like('action', `${actionPrefix}.%`)
  return run(query)
}
