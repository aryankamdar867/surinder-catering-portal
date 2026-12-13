import { createClient } from '@supabase/supabase-js'
import { loadQuotationVersion, UUID_RE } from './_lib/quotationData.js'
import { buildQuotationEmail, EMAIL_FROM, isTestRecipient, sendWithResend } from './_lib/quotationEmail.js'
import { pdfFilename, renderQuotationPdf } from './_lib/quotationPdf.js'

// POST /api/quotation-email  { "quotation": "<uuid>" }
// Emails the current sent version of a quotation, as a PDF attachment, to the customer's
// registered email address (profiles.email). Called by the owner's app right after
// send_quotation() succeeds, and by the "Retry email" button.
//
// Guarantees:
//  * Owner only. Rows are read and the log is written WITH THE CALLER'S TOKEN; the
//    begin/finish functions check is_admin(). No Supabase secret key is used.
//  * Portal delivery is untouched: this runs after the send is committed, and a failure here
//    only records an email failure.
//  * No duplicate emails: begin_quotation_email() locks one log row per version and refuses
//    a version already emailed or being emailed; Resend's Idempotency-Key covers a retry
//    after a timeout. The PDF is rendered from the saved rows exactly like the portal
//    download, with the version's sent time as its date, so retries send the same bytes.
//  * RESEND_API_KEY is read only here, on the server.
//  * Test addresses (ending in @example.com, used by the E2E accounts) are never emailed:
//    the attempt is logged as 'skipped' and Resend is not contacted.

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
const fail = (status, error) => json(status, { status: 'failed', error })

export async function POST(request) {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  const resendKey = process.env.RESEND_API_KEY
  if (!supabaseUrl || !supabaseKey) {
    console.error('quotation-email: Supabase settings are missing')
    return fail(503, "Email isn't available right now.")
  }
  if (!resendKey) {
    console.error('quotation-email: RESEND_API_KEY is not set')
    return fail(503, "Email isn't set up yet (RESEND_API_KEY is missing on the server).")
  }

  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return fail(401, 'Please sign in again.')

  const body = await request.json().catch(() => null)
  const quotationId = typeof body?.quotation === 'string' ? body.quotation : ''
  if (!UUID_RE.test(quotationId)) return fail(400, 'Invalid quotation.')

  const supabase = createClient(supabaseUrl, supabaseKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const { data: auth, error: authError } = await supabase.auth.getUser(token)
  if (authError || !auth?.user) return fail(401, 'Your session has expired. Please sign in again.')

  // 1. Claim the send (owner check, current sent version, recipient, duplicate guard).
  // `resend: true` is the owner's deliberate "Resend email" (a new copy, new idempotency key).
  const resend = body?.resend === true
  const { data: claim, error: claimError } = await supabase.rpc('begin_quotation_email', { p_quotation_id: quotationId, p_resend: resend })
  if (claimError) {
    const known = ['42501', 'P0002', '22023'].includes(claimError.code)
    if (!known) console.error('quotation-email: begin failed', claimError.code, claimError.message)
    return fail(claimError.code === '42501' ? 403 : known ? 400 : 502, known ? claimError.message : "We couldn't start the email. Please try again.")
  }
  if (claim.action === 'already_sent') {
    return json(200, { status: 'sent', alreadySent: true, recipient: claim.recipient, messageId: claim.message_id })
  }
  if (claim.action === 'in_progress') {
    return json(202, { status: 'sending', recipient: claim.recipient })
  }

  const versionId = claim.version_id
  const finish = async (status, { messageId = null, error = null, definite = false } = {}) => {
    const { error: logError } = await supabase.rpc('finish_quotation_email', {
      p_version_id: versionId,
      p_status: status,
      p_message_id: messageId,
      p_error: error,
      p_definite_failure: definite,
    })
    if (logError) console.error('quotation-email: could not record result', status, messageId, logError.code, logError.message)
  }

  if (isTestRecipient(claim.recipient)) {
    await finish('skipped')
    return json(200, { status: 'skipped', recipient: claim.recipient, reason: 'Test address (@example.com): no email was sent.' })
  }

  // 2. Build the same PDF the customer downloads from the portal.
  let loaded
  let pdf
  try {
    loaded = await loadQuotationVersion(supabase, quotationId, versionId)
    if (!loaded) throw new Error('Quotation version not visible')
    const sentAt = loaded.version.sent_at ? new Date(loaded.version.sent_at) : new Date()
    pdf = await renderQuotationPdf(loaded, { now: sentAt })
  } catch (err) {
    console.error('quotation-email: PDF failed', err?.stack ?? err)
    await finish('failed', { error: "Couldn't create the PDF.", definite: true })
    return fail(500, "We couldn't create the PDF for the email. Please try again.")
  }

  // 3. Send it.
  const origin = (process.env.PUBLIC_SITE_URL || new URL(request.url).origin).replace(/\/+$/, '')
  // Only customers with a portal account get a "View your quotation" link.
  const portalUrl = loaded.quotation.customer_id ? `${origin}/account/quotations/${quotationId}` : null
  const email = buildQuotationEmail({ ...loaded, portalUrl })
  const result = await sendWithResend({
    apiKey: resendKey,
    idempotencyKey: claim.idempotency_key,
    payload: {
      from: EMAIL_FROM,
      to: [claim.recipient],
      subject: email.subject,
      html: email.html,
      text: email.text,
      attachments: [{ filename: pdfFilename(loaded.quotation, loaded.version), content: pdf.toString('base64') }],
      tags: [{ name: 'type', value: 'quotation' }],
    },
  })

  if (result.ok) {
    await finish('sent', { messageId: result.id })
    return json(200, { status: 'sent', recipient: claim.recipient, messageId: result.id })
  }
  console.error('quotation-email: Resend failed', result.error)
  if (result.inProgress) return json(202, { status: 'sending', recipient: claim.recipient })
  await finish('failed', { error: result.error, definite: result.definite })
  return json(502, { status: 'failed', recipient: claim.recipient, error: result.error })
}
