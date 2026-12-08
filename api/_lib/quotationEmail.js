import { BUSINESS } from '../../src/constants/business.js'
import { EVENT_TYPES } from '../../src/constants/enquiry.js'
import { formatINR, formatIsoDate, formatTime } from './quotationPdf.js'

// The quotation email sent through Resend by /api/quotation-email. Pure helpers, so they
// can be unit tested without the network. RESEND_API_KEY is only ever read on the server.

export const EMAIL_FROM = 'Surinder Caterers <noreply@sphl.in>'
export const EMAIL_SUBJECT = 'Your Catering Quotation – Surinder Caterers'
const RESEND_URL = 'https://api.resend.com/emails'

// Test accounts (E2E customer, test admin) use @example.com, a reserved domain that can't
// receive mail. Emailing them would only bounce and hurt sphl.in's sending reputation.
const TEST_DOMAIN = '@example.com'

/** True for addresses that must never be emailed (anything ending in @example.com). */
export const isTestRecipient = (email) => String(email ?? '').trim().toLowerCase().endsWith(TEST_DOMAIN)

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** [label, value] rows for the event and the quotation, skipping anything not known. */
export function quotationFacts({ quotation, version, event }) {
  const eventName = event ? (event.event_type === 'other' ? event.event_type_other : EVENT_TYPES[event.event_type]) : null
  const date = event?.event_date
    ? `${formatIsoDate(event.event_date)}${event.event_time ? `, ${formatTime(event.event_time)}` : ''}`
    : null
  const venue = [event?.venue_name, event?.venue_address].filter(Boolean).join(', ')
  const total = Number.isFinite(Number(version.total_amount)) && version.total_amount !== null ? formatINR(version.total_amount) : null
  return [
    ['Quotation', `${quotation.quotation_number}${version.version_number > 1 ? ` (revision ${version.version_number})` : ''}`],
    ['Event', eventName],
    ['Date', date],
    ['Venue', venue || null],
    ['Guests', version.guest_count ? Number(version.guest_count).toLocaleString('en-IN') : null],
    ['Quotation amount', total],
    ['Valid until', version.valid_until ? formatIsoDate(version.valid_until) : null],
  ].filter(([, value]) => value)
}

/** { subject, html, text } for one sent quotation version. */
export function buildQuotationEmail({ quotation, version, enquiry, event, portalUrl }) {
  const name = String(enquiry?.contact_name ?? '').trim()
  const greeting = name ? `Dear ${name},` : 'Dear Customer,'
  const facts = quotationFacts({ quotation, version, event })
  const intro =
    version.version_number > 1
      ? 'Thank you for your patience. Please find attached the updated quotation for your event.'
      : 'Thank you for choosing Surinder Caterers. Please find attached our quotation for your event.'
  const outro =
    'You can review the quotation, accept it or ask for changes in your Surinder Caterers account. ' +
    'If you have any questions, just get in touch with us.'
  const contact = [BUSINESS.phone && `Phone: ${BUSINESS.phone}`, BUSINESS.email && `Email: ${BUSINESS.email}`].filter(Boolean)

  const text = [
    greeting,
    '',
    intro,
    '',
    ...facts.map(([label, value]) => `${label}: ${value}`),
    '',
    outro,
    portalUrl ? `View your quotation: ${portalUrl}` : null,
    '',
    'Warm regards,',
    BUSINESS.name,
    ...contact,
    '',
    'This is an automated email. Please do not reply to it.',
  ]
    .filter((line) => line !== null)
    .join('\n')

  const rows = facts
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 16px 6px 0;color:#6b6b6b;white-space:nowrap;vertical-align:top">${escapeHtml(label)}</td>` +
        `<td style="padding:6px 0;color:#1f1f1f;font-weight:600">${escapeHtml(value)}</td></tr>`,
    )
    .join('')
  const button = portalUrl
    ? `<p style="margin:24px 0"><a href="${escapeHtml(portalUrl)}" style="background:#1f5130;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;display:inline-block">View your quotation</a></p>`
    : ''
  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#f7f4ee">
<div style="max-width:600px;margin:0 auto;padding:24px 16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1f1f1f">
<div style="background:#ffffff;border-radius:12px;padding:28px 24px">
<h1 style="margin:0 0 20px;font-size:20px;color:#1f5130">${escapeHtml(BUSINESS.name)}</h1>
<p style="margin:0 0 12px">${escapeHtml(greeting)}</p>
<p style="margin:0 0 16px">${escapeHtml(intro)}</p>
<table role="presentation" style="border-collapse:collapse;margin:0 0 16px;font-size:14px">${rows}</table>
<p style="margin:0 0 12px">${escapeHtml(outro)}</p>
${button}
<p style="margin:24px 0 0">Warm regards,<br><strong>${escapeHtml(BUSINESS.name)}</strong>${contact.map((c) => `<br>${escapeHtml(c)}`).join('')}</p>
</div>
<p style="margin:16px 0 0;font-size:12px;color:#8a8a8a;text-align:center">This is an automated email. Please do not reply to it.</p>
</div>
</body></html>`

  return { subject: EMAIL_SUBJECT, html, text }
}

/**
 * Sends one email through the Resend REST API.
 * Resolves to { ok: true, id } or { ok: false, definite, error }:
 *   definite = true  → Resend refused it, so it was certainly not sent (retry with a new key).
 *   definite = false → outcome unknown (timeout, network, 5xx); retry with the SAME key so
 *                      Resend drops the duplicate if the first one got through.
 */
export async function sendWithResend({ apiKey, idempotencyKey, payload, fetchImpl = fetch, timeoutMs = 20_000 }) {
  // Backstop for the check in api/quotation-email.js: never hand a test address to Resend.
  const recipients = [payload?.to, payload?.cc, payload?.bcc].flat().filter(Boolean)
  if (recipients.some(isTestRecipient)) {
    return { ok: false, definite: true, error: 'Refused to email a test address (@example.com).' }
  }
  let response
  try {
    response = await fetchImpl(RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (err) {
    return { ok: false, definite: false, error: err?.name === 'TimeoutError' ? 'Email service timed out.' : 'Could not reach the email service.' }
  }

  const body = await response.json().catch(() => null)
  if (response.ok && body?.id) return { ok: true, id: String(body.id) }

  const reason = String(body?.message ?? body?.name ?? `HTTP ${response.status}`).slice(0, 300)
  if (response.status === 409 && body?.name === 'concurrent_idempotent_requests') {
    return { ok: false, definite: false, inProgress: true, error: 'The email is already being sent.' }
  }
  if (response.status === 409) {
    // The key was already used with a different payload: an earlier attempt reached Resend.
    // Don't guess. The owner can check the Resend dashboard; a retry uses a fresh key.
    return { ok: false, definite: true, error: `An earlier attempt may already have been delivered (${reason}). Check the Resend dashboard before retrying.` }
  }
  return { ok: false, definite: response.status >= 400 && response.status < 500, error: reason }
}
