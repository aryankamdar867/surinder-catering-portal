// Unit tests for the quotation email (api/_lib/quotationEmail.js, api/quotation-email.js).
// No network: Resend is replaced by a fake fetch. Run with `npm run test:unit`.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { buildQuotationEmail, EMAIL_FROM, EMAIL_SUBJECT, isTestRecipient, quotationFacts, sendWithResend } from '../../api/_lib/quotationEmail.js'
import { renderQuotationPdf } from '../../api/_lib/quotationPdf.js'
import { POST } from '../../api/quotation-email.js'

const quotation = { id: 'q', quotation_number: 'SCQ-2026-0007', status: 'sent', current_version_id: 'v' }
const version = {
  id: 'v', version_number: 1, status: 'sent', pricing_mode: 'itemised', guest_count: 250, subtotal: 100000,
  total_amount: '118000.00', advance_amount: 0, balance_amount: 118000, valid_until: '2027-01-15', sent_at: '2026-12-08T06:30:00Z',
  items: [{ dish_name: 'Paneer Tikka', category_name: 'Starters', unit_price: 400, pricing_unit: 'per_person', quantity: 250, line_total: 100000, sort_order: 0 }],
}
const enquiry = { contact_name: 'Priya Sharma' }
const event = { event_type: 'wedding', event_date: '2027-02-14', event_time: '19:00:00', venue_name: 'Royal Lawns', venue_address: 'Pune' }

describe('email content', () => {
  test('fixed sender and subject', () => {
    assert.equal(EMAIL_FROM, 'Surinder Caterers <noreply@sphl.in>')
    assert.equal(EMAIL_SUBJECT, 'Your Catering Quotation – Surinder Caterers')
  })

  test('includes name, event details and amount', () => {
    const { subject, html, text } = buildQuotationEmail({ quotation, version, enquiry, event, portalUrl: 'https://x.test/account/quotations/q' })
    assert.equal(subject, EMAIL_SUBJECT)
    for (const part of ['Dear Priya Sharma,', 'SCQ-2026-0007', 'Wedding', '14 February 2027, 7:00 pm', 'Royal Lawns, Pune', '250', '₹1,18,000.00', '15 January 2027', 'https://x.test/account/quotations/q']) {
      assert.ok(text.includes(part), `text has ${part}`)
      assert.ok(html.includes(part), `html has ${part}`)
    }
  })

  test('leaves out what is unknown', () => {
    const facts = quotationFacts({ quotation, version: { ...version, valid_until: null, total_amount: null }, event: null })
    assert.deepEqual(facts.map(([label]) => label), ['Quotation', 'Guests'])
    const { text } = buildQuotationEmail({ quotation, version, enquiry: { contact_name: '  ' }, event: null })
    assert.ok(text.startsWith('Dear Customer,'))
    assert.ok(!text.includes('View your quotation'))
  })

  test('mentions a revision', () => {
    const { text } = buildQuotationEmail({ quotation, version: { ...version, version_number: 3 }, enquiry, event })
    assert.ok(text.includes('SCQ-2026-0007 (revision 3)'))
    assert.ok(text.includes('updated quotation'))
  })

  test('escapes customer-entered text in HTML', () => {
    const { html } = buildQuotationEmail({
      quotation, version, enquiry: { contact_name: '<script>alert(1)</script>' },
      event: { ...event, event_type: 'other', event_type_other: '"><img src=x onerror=alert(1)>' },
    })
    assert.ok(!html.includes('<script>'))
    assert.ok(!html.includes('<img'))
    assert.ok(html.includes('&lt;script&gt;'))
  })
})

describe('Resend client', () => {
  const fakeFetch = (status, body, seen = {}) => async (url, init) => {
    Object.assign(seen, { url, init })
    return new Response(body === undefined ? 'oops' : JSON.stringify(body), { status })
  }

  test('sends with auth and idempotency headers and returns the message id', async () => {
    const seen = {}
    const result = await sendWithResend({ apiKey: 're_test', idempotencyKey: 'quotation-email/v/1', payload: { to: ['a@b.c'] }, fetchImpl: fakeFetch(200, { id: 'msg_1' }, seen) })
    assert.deepEqual(result, { ok: true, id: 'msg_1' })
    assert.equal(seen.url, 'https://api.resend.com/emails')
    assert.equal(seen.init.headers.Authorization, 'Bearer re_test')
    assert.equal(seen.init.headers['Idempotency-Key'], 'quotation-email/v/1')
  })

  test('a validation error is a definite failure', async () => {
    const r = await sendWithResend({ apiKey: 'k', idempotencyKey: 'x', payload: {}, fetchImpl: fakeFetch(422, { name: 'validation_error', message: 'Invalid `to` field.' }) })
    assert.deepEqual(r, { ok: false, definite: true, error: 'Invalid `to` field.' })
  })

  test('a server error or network failure is not definite (retry reuses the key)', async () => {
    const r1 = await sendWithResend({ apiKey: 'k', idempotencyKey: 'x', payload: {}, fetchImpl: fakeFetch(500) })
    assert.equal(r1.ok, false)
    assert.equal(r1.definite, false)
    const r2 = await sendWithResend({ apiKey: 'k', idempotencyKey: 'x', payload: {}, fetchImpl: async () => { throw new TypeError('fetch failed') } })
    assert.equal(r2.definite, false)
  })

  test('409 responses', async () => {
    const busy = await sendWithResend({ apiKey: 'k', idempotencyKey: 'x', payload: {}, fetchImpl: fakeFetch(409, { name: 'concurrent_idempotent_requests' }) })
    assert.equal(busy.inProgress, true)
    const reused = await sendWithResend({ apiKey: 'k', idempotencyKey: 'x', payload: {}, fetchImpl: fakeFetch(409, { name: 'invalid_idempotent_request' }) })
    assert.equal(reused.definite, true)
    assert.match(reused.error, /Resend dashboard/)
  })
})

test('the PDF is byte-identical for the same render time (safe Resend retries)', async () => {
  const now = new Date(version.sent_at)
  const a = await renderQuotationPdf({ quotation, version, enquiry, event }, { now })
  const b = await renderQuotationPdf({ quotation, version, enquiry, event }, { now })
  assert.ok(a.equals(b))
})

describe('endpoint guards', () => {
  const call = (headers = {}, body = { quotation: '00000000-0000-4000-8000-000000000000' }) =>
    POST(new Request('http://localhost/api/quotation-email', { method: 'POST', headers, body: JSON.stringify(body) }))

  test('refuses to run without RESEND_API_KEY', async () => {
    const saved = { ...process.env }
    Object.assign(process.env, { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' })
    delete process.env.RESEND_API_KEY
    try {
      const res = await call({ authorization: 'Bearer t' })
      assert.equal(res.status, 503)
      assert.equal((await res.json()).status, 'failed')
    } finally {
      process.env = saved
    }
  })

  test('needs a session and a valid quotation id', async () => {
    const saved = { ...process.env }
    Object.assign(process.env, { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x', RESEND_API_KEY: 're_x' })
    try {
      assert.equal((await call()).status, 401)
      assert.equal((await call({ authorization: 'Bearer t' }, { quotation: 'nope' })).status, 400)
    } finally {
      process.env = saved
    }
  })
})

describe('test addresses are never emailed', () => {
  test('recognises @example.com addresses only', () => {
    for (const email of ['e2e.customer@example.com', 'surinder-test-admin@example.com', '  Someone@EXAMPLE.COM ']) {
      assert.equal(isTestRecipient(email), true, email)
    }
    for (const email of ['priya@gmail.com', 'owner@sphl.in', 'me@example.co', 'me@notexample.com.in', 'example.com@gmail.com', '', null]) {
      assert.equal(isTestRecipient(email), false, String(email))
    }
  })

  test('the Resend client refuses a test address without making a request', async () => {
    for (const payload of [{ to: ['e2e.customer@example.com'] }, { to: 'x@gmail.com', bcc: ['y@example.com'] }]) {
      let called = false
      const r = await sendWithResend({ apiKey: 'k', idempotencyKey: 'x', payload, fetchImpl: async () => { called = true } })
      assert.equal(called, false)
      assert.equal(r.ok, false)
      assert.match(r.error, /test address/)
    }
  })
})

// Runs the real POST handler with a fake network: Supabase (auth, RPCs, rows) and Resend.
async function runHandler(recipient) {
  const calls = { resend: [], rpc: [] }
  const quotationId = '11111111-1111-4111-8111-111111111111'
  const versionId = '22222222-2222-4222-8222-222222222222'
  const realFetch = globalThis.fetch
  const savedEnv = { ...process.env }
  Object.assign(process.env, { SUPABASE_URL: 'https://fake.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x', RESEND_API_KEY: 're_test' })
  delete process.env.PUBLIC_SITE_URL

  const reply = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url)
    const wantsObject = (new Headers(init.headers).get('accept') ?? '').includes('vnd.pgrst.object')
    const rows = (row) => reply(wantsObject ? row : [row])
    if (url.hostname === 'api.resend.com') {
      calls.resend.push({ headers: init.headers, body: JSON.parse(init.body) })
      return reply({ id: 'msg_123' })
    }
    if (url.pathname === '/auth/v1/user') return reply({ id: 'admin-user', aud: 'authenticated', role: 'authenticated', email: 'owner@sphl.in' })
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const name = url.pathname.split('/').pop()
      calls.rpc.push({ name, args: JSON.parse(init.body) })
      if (name === 'begin_quotation_email') {
        return reply({ action: 'send', version_id: versionId, recipient, idempotency_key: `quotation-email/${versionId}/1` })
      }
      return reply(null, 204)
    }
    if (url.pathname === '/rest/v1/quotations') {
      return rows({ ...quotation, id: quotationId, current_version_id: versionId, enquiry: { ...enquiry, event } })
    }
    if (url.pathname === '/rest/v1/quotation_versions') return rows({ ...version, id: versionId, quotation_id: quotationId })
    throw new Error(`Unexpected request: ${url}`)
  }

  try {
    const response = await POST(
      new Request('https://portal.test/api/quotation-email', {
        method: 'POST',
        headers: { authorization: 'Bearer token', 'content-type': 'application/json' },
        body: JSON.stringify({ quotation: quotationId }),
      }),
    )
    return { response, body: await response.json(), calls }
  } finally {
    globalThis.fetch = realFetch
    process.env = savedEnv
  }
}

describe('endpoint: test addresses vs real customers', () => {
  test('an @example.com customer is logged as skipped and Resend is never called', async () => {
    const { response, body, calls } = await runHandler('e2e.customer@example.com')
    assert.equal(response.status, 200)
    assert.equal(body.status, 'skipped')
    assert.equal(calls.resend.length, 0)
    const finish = calls.rpc.find((c) => c.name === 'finish_quotation_email')
    assert.equal(finish.args.p_status, 'skipped')
  })

  test('a real customer still gets the email with the PDF attached', async () => {
    const { response, body, calls } = await runHandler('priya.sharma@gmail.com')
    assert.equal(response.status, 200)
    assert.deepEqual(body, { status: 'sent', recipient: 'priya.sharma@gmail.com', messageId: 'msg_123' })
    assert.equal(calls.resend.length, 1)
    const sent = calls.resend[0]
    assert.deepEqual(sent.body.to, ['priya.sharma@gmail.com'])
    assert.equal(sent.body.from, EMAIL_FROM)
    assert.equal(sent.body.subject, EMAIL_SUBJECT)
    assert.equal(sent.headers['Idempotency-Key'], 'quotation-email/22222222-2222-4222-8222-222222222222/1')
    assert.equal(sent.body.attachments[0].filename, 'SCQ-2026-0007.pdf')
    assert.equal(Buffer.from(sent.body.attachments[0].content, 'base64').subarray(0, 5).toString(), '%PDF-')
    const finish = calls.rpc.find((c) => c.name === 'finish_quotation_email')
    assert.equal(finish.args.p_status, 'sent')
    assert.equal(finish.args.p_message_id, 'msg_123')
  })
})
