import { createClient as supabaseCreateClient } from '@supabase/supabase-js'

// POST /api/admin-enquiry-delete – permanent enquiry removal for active admins.
//
//   { "enquiry_id": "<uuid>" }
//
// Guarantees:
//  * Verifies the caller's Supabase JWT and checks is_admin() with the caller's own token
//    before creating the service-role client.
//  * Uses SUPABASE_SECRET_KEY (service_role) only to clear FK-restricted tables
//    (advance_payments, quotations) and the enquiry row (permitted by quotation_versions_before_delete).

const MAX_BODY_BYTES = 1_000
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const noSession = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
const fail = (status, error) => json(status, { error })

export function createDeleteEnquiryHandler({ createClient = supabaseCreateClient, env = process.env } = {}) {
  return async function handle(request) {
    if (request.method !== 'POST') return fail(405, 'Method not allowed.')

    const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL
    const publishableKey = env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY
    const secretKey = env.SUPABASE_SECRET_KEY
    if (!supabaseUrl || !publishableKey || !secretKey || secretKey === publishableKey || secretKey.startsWith('sb_publishable_')) {
      console.error('admin-enquiry-delete: Supabase server settings are missing or invalid')
      return fail(503, 'Enquiry deletion is not configured on the server.')
    }

    const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
    if (!token) return fail(401, 'Please sign in again.')

    const raw = await request.text().catch(() => '')
    if (raw.length > MAX_BODY_BYTES) return fail(413, 'Request too large.')
    let body
    try {
      body = JSON.parse(raw)
    } catch {
      return fail(400, 'Invalid request.')
    }

    const enquiryId = typeof body?.enquiry_id === 'string' ? body.enquiry_id.trim() : ''
    if (!UUID_RE.test(enquiryId)) return fail(400, 'Invalid enquiry.')

    const caller = createClient(supabaseUrl, publishableKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: noSession,
    })
    const { data: auth, error: authError } = await caller.auth.getUser(token)
    if (authError || !auth?.user) return fail(401, 'Your session has expired. Please sign in again.')

    const { data: isAdmin, error: adminError } = await caller.rpc('is_admin')
    if (adminError) {
      console.error('admin-enquiry-delete: is_admin check failed', adminError.code, adminError.message)
      return fail(502, "We couldn't check your access. Please try again.")
    }
    if (isAdmin !== true) return fail(403, 'Only an active admin can delete enquiries.')

    const service = createClient(supabaseUrl, secretKey, { auth: noSession })

    const { data: enquiry, error: fetchError } = await service
      .from('enquiries')
      .select('id, enquiry_number')
      .eq('id', enquiryId)
      .maybeSingle()
    if (fetchError) {
      console.error('admin-enquiry-delete: fetch failed', fetchError.code, fetchError.message)
      return fail(502, "We couldn't look up this enquiry.")
    }
    if (!enquiry) return fail(404, 'Enquiry not found.')

    for (const [table, col] of [
      ['advance_payments', 'enquiry_id'],
      ['quotations', 'enquiry_id'],
      ['enquiries', 'id'],
    ]) {
      const { error } = await service.from(table).delete().eq(col, enquiryId)
      if (error) {
        console.error(`admin-enquiry-delete: delete from ${table} failed`, error.code, error.message)
        return fail(502, "We couldn't delete this enquiry. Please try again.")
      }
    }

    return json(200, { deleted: true, enquiry_number: enquiry.enquiry_number })
  }
}

export const POST = (request) => createDeleteEnquiryHandler()(request)
