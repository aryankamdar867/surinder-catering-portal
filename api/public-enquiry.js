import { createHmac } from 'node:crypto'
import { createClient as supabaseCreateClient } from '@supabase/supabase-js'

// POST /api/public-enquiry – an enquiry from the public website, without login.
//
//   { "captcha_token": "...", "payload": { idempotency_key, customer, event, functions } }
//
// Guarantees:
//  * CAPTCHA first: the Cloudflare Turnstile token is verified with Cloudflare (with the
//    visitor's IP) before anything touches the database. On any Vercel deployment a missing
//    TURNSTILE_SECRET_KEY or RATE_LIMIT_SALT means it refuses everything (fails closed).
//  * The visitor's IP is never stored: only an HMAC of it (RATE_LIMIT_SALT) is passed on.
//  * Rate limit (3 per 10 minutes, 10 per day per IP hash) is claimed in its own call, so
//    invalid submissions count too. Duplicate submissions (same idempotency key) return the
//    original enquiry.
//  * The database function that writes the enquiry is executable by the service role only,
//    and validates everything again (dates, packages, dishes, add-ons, contact details).
//    Anonymous visitors have no table access at all.
//  * SUPABASE_SECRET_KEY and TURNSTILE_SECRET_KEY stay on the server and are never logged.

const MAX_BODY_BYTES = 60_000
const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
// Cloudflare's documented test secret: accepts the test site key's tokens. Local development only.
const TURNSTILE_TEST_SECRET = '1x0000000000000000000000000000000AA'

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
const fail = (status, error, extra = {}) => json(status, { error, ...extra })

export function clientIp(request) {
  const forwarded = request.headers.get('x-forwarded-for')
  return (forwarded ? forwarded.split(',')[0] : request.headers.get('x-real-ip') ?? '').trim() || 'unknown'
}

export const clientKey = (ip, salt) => `ip_${createHmac('sha256', salt).update(ip).digest('hex').slice(0, 48)}`

// Every Vercel deployment (production AND preview) is publicly reachable, so it must have the
// real CAPTCHA secret and salt. Only a local machine falls back to Cloudflare's test secret.
const isDeployed = (env) => env.VERCEL === '1' || Boolean(env.VERCEL_ENV)

export function createPublicEnquiryHandler({ createClient = supabaseCreateClient, env = process.env, fetchImpl = fetch } = {}) {
  return async function handle(request) {
    const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL
    const secretKey = env.SUPABASE_SECRET_KEY
    const turnstileSecret = env.TURNSTILE_SECRET_KEY || (isDeployed(env) ? null : TURNSTILE_TEST_SECRET)
    const salt = env.RATE_LIMIT_SALT || (isDeployed(env) ? null : 'local-development-salt')
    if (!supabaseUrl || !secretKey || !turnstileSecret || !salt) {
      console.error('public-enquiry: server settings missing (SUPABASE_SECRET_KEY, TURNSTILE_SECRET_KEY or RATE_LIMIT_SALT)')
      return fail(503, 'Online enquiries are unavailable right now. Please call us.')
    }

    const raw = await request.text().catch(() => '')
    if (raw.length > MAX_BODY_BYTES) return fail(413, 'Your enquiry is too large. Please remove some items.')
    let body
    try {
      body = JSON.parse(raw)
    } catch {
      return fail(400, 'Invalid request.')
    }
    const token = typeof body?.captcha_token === 'string' ? body.captcha_token : ''
    const payload = body?.payload
    if (!token || token.length > 4096) return fail(400, 'Please complete the security check.')
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return fail(400, 'Invalid request.')

    // 1. CAPTCHA
    const ip = clientIp(request)
    let verified
    try {
      const form = new URLSearchParams({ secret: turnstileSecret, response: token })
      if (ip !== 'unknown') form.set('remoteip', ip)
      const res = await fetchImpl(SITEVERIFY_URL, { method: 'POST', body: form, signal: AbortSignal.timeout(8000) })
      const result = await res.json().catch(() => ({}))
      verified = result.success === true
    } catch (err) {
      console.error('public-enquiry: CAPTCHA check failed', err?.name)
      return fail(503, "We couldn't check the security test. Please try again.")
    }
    if (!verified) return fail(400, 'The security check failed. Please try again.', { captcha: true })

    const service = createClient(supabaseUrl, secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const key = clientKey(ip, salt)

    // 2. Rate limit (committed on its own)
    const { data: allowed, error: slotError } = await service.rpc('claim_public_enquiry_slot', { p_client_key: key })
    if (slotError) {
      console.error('public-enquiry: rate-limit check failed', slotError.code)
      return fail(502, "We couldn't send your enquiry. Please try again.")
    }
    if (allowed !== true) return fail(429, 'You have sent several enquiries. Please call us, or try again later.')

    // 3. Submit
    const { data, error } = await service.rpc('submit_public_enquiry', { p_payload: payload, p_client_key: key })
    if (error) {
      if (error.code === '22023') return fail(400, error.message)
      console.error('public-enquiry: submit failed', error.code, error.message)
      return fail(502, "We couldn't send your enquiry. Please try again.")
    }
    return json(data.duplicate ? 200 : 201, { enquiry_number: data.enquiry_number, duplicate: data.duplicate })
  }
}

export const POST = (request) => createPublicEnquiryHandler()(request)
