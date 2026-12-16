import { createClient as supabaseCreateClient } from '@supabase/supabase-js'

// POST /api/staff – staff account management for active admins.
//
//   { "action": "create",     "email": "...", "full_name": "...", "password": "..." }
//   { "action": "set_active", "user_id": "<uuid>", "active": true|false, "reason": "..." }
//
// Guarantees:
//  * The caller's Supabase session is verified here, and is_admin() is checked WITH THE
//    CALLER'S TOKEN before anything privileged happens. A salesperson, customer, deactivated
//    admin or anonymous caller never reaches the secret-key client.
//  * SUPABASE_SECRET_KEY (service role) is read only here, on the server, and is used only for
//    the two things the database can't do itself: creating the auth user and banning /
//    unbanning its login. It is never logged or returned.
//  * The role change and (de)activation happen in admin_register_staff() /
//    admin_set_staff_active(), called with the ADMIN'S token, so the database re-checks the
//    admin and the audit log records the real admin as the actor.
//  * The admin sets the salesperson's initial password. It is passed straight to Supabase Auth
//    (which stores only a bcrypt hash) and is never written to our tables, the audit log, a log
//    line or a response. NO EMAIL IS SENT.
//  * Only salespersons are created here. Admins are still promoted in the SQL editor.
//  * Deactivation is enforced by the database at once (every RLS policy and function), even
//    for a session that is still open. The login ban additionally stops new sign-ins and
//    token refreshes.

const MAX_BODY_BYTES = 4_000
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
// Long enough to mean "until reactivated"; Supabase takes a Go duration.
const BAN_FOREVER = '876000h'

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
const fail = (status, error) => json(status, { error })

const noSession = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }

/** Same rules as validatePassword() in src/utils/validation.js. */
function validateInitialPassword(value) {
  if (typeof value !== 'string' || !value) return 'Set an initial password for the salesperson.'
  if (value.length < 8) return 'The initial password must be at least 8 characters.'
  if (value.length > 72) return 'The initial password must be 72 characters or fewer.'
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) return 'The initial password must include at least one letter and one number.'
  return undefined
}

/** Validated input for each action, or { error }. Exported for the unit tests. */
export function parseStaffRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Invalid request.' }

  if (body.action === 'create') {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const fullName = typeof body.full_name === 'string' ? body.full_name.trim().replace(/\s+/g, ' ') : ''
    if (!EMAIL_RE.test(email) || email.length > 254) return { error: 'Enter a valid email address.' }
    // eslint-disable-next-line no-control-regex
    if (fullName.length < 2 || fullName.length > 120 || /[\u0000-\u001f\u007f<>]/.test(fullName)) {
      return { error: "Enter the salesperson's full name (2 to 120 characters)." }
    }
    const passwordError = validateInitialPassword(body.password)
    if (passwordError) return { error: passwordError }
    return { action: 'create', email, fullName, password: body.password }
  }

  if (body.action === 'set_active') {
    const userId = typeof body.user_id === 'string' ? body.user_id : ''
    if (!UUID_RE.test(userId)) return { error: 'Invalid staff account.' }
    if (typeof body.active !== 'boolean') return { error: 'Choose whether to activate or deactivate.' }
    const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
    if (reason.length > 500) return { error: 'Keep the reason under 500 characters.' }
    return { action: 'set_active', userId, active: body.active, reason: reason || null }
  }

  return { error: 'Unknown action.' }
}

/** Database errors the admin can act on are shown as-is; anything else is generic. */
function dbFailure(error, fallback) {
  if (error?.code === '42501') return fail(403, error.message || 'You do not have permission to do that.')
  if (error?.code === 'P0002') return fail(404, error.message || 'Not found.')
  if (error?.code === '22023') return fail(400, error.message)
  console.error('staff: database error', error?.code, error?.message)
  return fail(502, fallback)
}

const isDuplicateUser = (error) =>
  ['email_exists', 'user_already_exists'].includes(error?.code) || /already (been )?registered|already exists/i.test(error?.message ?? '')

/**
 * Builds the handler. `createClient` and `env` are injectable so the unit tests can run it
 * without a network or real keys.
 */
export function createStaffHandler({ createClient = supabaseCreateClient, env = process.env } = {}) {
  return async function handle(request) {
    const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL
    const publishableKey = env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY
    const secretKey = env.SUPABASE_SECRET_KEY
    if (!supabaseUrl || !publishableKey || !secretKey || secretKey === publishableKey || secretKey.startsWith('sb_publishable_')) {
      console.error('staff: Supabase server settings are missing or invalid')
      return fail(503, "Staff management isn't available right now.")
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
    const input = parseStaffRequest(body)
    if (input.error) return fail(400, input.error)

    // 1. Who is asking? Everything below uses the caller's own token, so RLS and the
    //    database's own admin checks apply.
    const caller = createClient(supabaseUrl, publishableKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: noSession,
    })
    const { data: auth, error: authError } = await caller.auth.getUser(token)
    if (authError || !auth?.user) return fail(401, 'Your session has expired. Please sign in again.')

    const { data: isAdmin, error: adminError } = await caller.rpc('is_admin')
    if (adminError) return dbFailure(adminError, "We couldn't check your access. Please try again.")
    if (isAdmin !== true) return fail(403, 'Only an active admin can manage staff.')

    // 2. Only now is the secret-key client created.
    const service = createClient(supabaseUrl, secretKey, { auth: noSession })

    if (input.action === 'create') {
      const { data: created, error: createError } = await service.auth.admin.createUser({
        email: input.email,
        // Supabase Auth hashes this; it is never stored or logged by us.
        password: input.password,
        // The admin vouches for the address, so the salesperson can sign in straight away.
        email_confirm: true,
        user_metadata: { full_name: input.fullName },
      })
      if (createError || !created?.user) {
        if (isDuplicateUser(createError)) return fail(409, 'An account with this email already exists.')
        if (createError?.code === 'weak_password') return fail(400, 'That password is too weak. Choose a longer or less common one.')
        console.error('staff: createUser failed', createError?.status, createError?.code)
        return fail(502, "We couldn't create the account. Please try again.")
      }

      const { data: staff, error: registerError } = await caller.rpc('admin_register_staff', {
        p_user_id: created.user.id,
        p_full_name: input.fullName,
      })
      if (registerError) {
        // Don't leave a half-made account behind.
        const { error: cleanupError } = await service.auth.admin.deleteUser(created.user.id)
        if (cleanupError) console.error('staff: could not remove incomplete account', created.user.id, cleanupError.code)
        return dbFailure(registerError, "We couldn't finish creating the account. Please try again.")
      }
      return json(201, { staff, invitation: 'not_sent' })
    }

    // set_active: the database first (authoritative and immediate), then the login ban.
    const { data: staff, error: setError } = await caller.rpc('admin_set_staff_active', {
      p_user_id: input.userId,
      p_active: input.active,
      p_reason: input.reason,
    })
    if (setError) return dbFailure(setError, "We couldn't update the account. Please try again.")

    const { error: banError } = await service.auth.admin.updateUserById(input.userId, {
      ban_duration: input.active ? 'none' : BAN_FOREVER,
    })
    if (banError) {
      console.error('staff: login ban update failed', input.userId, banError.status, banError.code)
      return json(200, {
        staff,
        loginBlocked: null,
        warning: input.active
          ? 'The account is active again, but its sign-in could not be re-enabled. Try again.'
          : 'The account is deactivated and has lost all access, but new sign-ins could not be blocked. Try again.',
      })
    }
    return json(200, { staff, loginBlocked: !input.active })
  }
}

export const POST = (request) => createStaffHandler()(request)
