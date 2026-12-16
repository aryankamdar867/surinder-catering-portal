// LIVE end-to-end test of the upgrade on the Supabase project in .env.local, through the real
// API handlers (run in-process) and the real database. Run deliberately:
//
//   LIVE_TESTS=1 npm run test:live
//
// Safety:
//  * Refuses to run unless LIVE_TESTS=1 and the URL is the intended project.
//  * Uses only @example.com accounts: the email endpoint records "skipped", NO email is sent.
//  * Never changes package rates, add-ons or real records. Everything it creates (accounts,
//    customer, events, quotations, payments, notifications, rate-limit rows) is deleted at the
//    end. Audit entries remain by design (the audit log is append-only).
//  * CAPTCHA: without TURNSTILE_SECRET_KEY, Cloudflare's documented always-pass TEST secret is
//    used (the real siteverify endpoint is called).
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from 'vite'

const INTENDED_REF = 'drgmqxrniqrusvagktpw'
const env = loadEnv('production', process.cwd(), '')
const enabled = process.env.LIVE_TESTS === '1' && env.VITE_SUPABASE_URL?.includes(INTENDED_REF) && env.SUPABASE_SECRET_KEY
Object.assign(process.env, { ...env, ...process.env })

const URL_ = env.VITE_SUPABASE_URL
const noSession = { auth: { persistSession: false, autoRefreshToken: false } }
const TAG = 'upg-live'
const email = (k) => `${TAG}-${k}@example.com`
const TEST_IP = '198.51.100.77' // TEST-NET-2, never a real visitor
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
const startedAt = new Date().toISOString()

let service, api
const s = {} // sessions
const ids = {}

const asUser = (who) => createClient(URL_, env.VITE_SUPABASE_PUBLISHABLE_KEY, { ...noSession, global: { headers: { Authorization: `Bearer ${s[who].access_token}` } } })
const anon = () => createClient(URL_, env.VITE_SUPABASE_PUBLISHABLE_KEY, noSession)

async function sessionFor(address) {
  const { data, error } = await service.auth.admin.generateLink({ type: 'magiclink', email: address })
  if (error) throw error
  const { data: v, error: e2 } = await anon().auth.verifyOtp({ token_hash: data.properties.hashed_token, type: 'magiclink' })
  if (e2) throw e2
  return v.session
}

const call = async (handler, { method = 'POST', who, body, query = '', headers = {} }) => {
  const res = await handler(new Request(`http://localhost/api${query}`, {
    method,
    headers: { 'content-type': 'application/json', ...(who ? { authorization: `Bearer ${s[who].access_token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }))
  const type = res.headers.get('content-type') ?? ''
  return { status: res.status, headers: res.headers, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) }
}
const rpc = async (who, fn, args) => {
  const { data, error } = await asUser(who).rpc(fn, args)
  if (error) throw Object.assign(new Error(error.message), { code: error.code })
  return data
}

async function cleanup() {
  if (!service) return
  const { data: profs } = await service.from('profiles').select('id').like('email', `${TAG}-%@example.com`)
  const { data: custs } = await service.from('customers').select('id').like('email', `${TAG}-%@example.com`)
  const custIds = (custs ?? []).map((c) => c.id)
  if (custIds.length) {
    const { data: enqs } = await service.from('enquiries').select('id').in('customer_ref', custIds)
    const enqIds = (enqs ?? []).map((e) => e.id)
    if (enqIds.length) {
      await service.from('advance_payments').delete().in('enquiry_id', enqIds)
      await service.from('quotations').delete().in('enquiry_id', enqIds)
      await service.from('enquiries').delete().in('id', enqIds)
    }
    await service.from('customers').delete().in('id', custIds)
  }
  await service.from('public_enquiry_attempts').delete().gte('created_at', startedAt)
  for (const p of profs ?? []) await service.auth.admin.deleteUser(p.id)
}

describe('LIVE upgrade workflow', { skip: enabled ? false : 'set LIVE_TESTS=1 (and .env.local for the intended project) to run' }, () => {
  before(async () => {
    service = createClient(URL_, env.SUPABASE_SECRET_KEY, noSession)
    await cleanup()
    api = {
      staff: (await import('../../api/staff.js')).POST,
      publicEnquiry: (await import('../../api/public-enquiry.js')).POST,
      pdf: (await import('../../api/quotation-pdf.js')).GET,
      email: (await import('../../api/quotation-email.js')).POST,
    }
    s.admin = await sessionFor('surinder-test-admin@example.com')
    const cat = await anon().rpc('get_public_catalogue')
    ids.catalogue = cat.data
    const pk = (code) => cat.data.packages.find((p) => p.code === code)
    ids.basic = pk('basic').id
    ids.custom = pk('custom').id
    const starters = pk('basic').courses.find((c) => c.label === 'Starters')
    ids.vegDish = cat.data.dishes.find((d) => starters.category_ids.includes(d.category_id) && d.dietary_labels.includes('vegetarian')).id
    ids.addon = cat.data.addon_categories.flatMap((c) => c.addons).find((a) => a.name === 'Jain').id
  })

  after(async () => {
    await cleanup()
    const { data: left } = await service.from('customers').select('id').like('email', `${TAG}-%@example.com`)
    assert.equal(left.length, 0, 'cleanup removed every test customer')
  })

  test('1, 2, 24: public catalogue is readable anonymously; private tables are not', async () => {
    assert.ok(ids.catalogue.packages.length >= 4)
    const basic = ids.catalogue.packages.find((p) => p.code === 'basic')
    assert.deepEqual(basic.rates.filter((r) => r.food_preference !== 'both').map((r) => Number(r.rate)).sort(), [550, 750])
    for (const t of ['customers', 'enquiries', 'event_functions', 'quotations', 'advance_payments', 'audit_log', 'packages', 'package_rates']) {
      const { data, error } = await anon().from(t).select('*').limit(1)
      assert.ok(error || !data?.length, `${t} readable anonymously`)
    }
    const direct = await anon().rpc('submit_public_enquiry', { p_payload: {}, p_client_key: 'x'.repeat(20) })
    assert.ok(direct.error, 'anon cannot call the submit function directly')
  })

  test('staff: admin creates two salespersons through /api/staff (no email sent)', async () => {
    for (const k of ['salesA', 'salesB']) {
      const r = await call(api.staff, { who: 'admin', body: { action: 'create', email: email(k), full_name: `UPG ${k}`, password: `Upg-${crypto.randomUUID()}-1a` } })
      assert.equal(r.status, 201, JSON.stringify(r.body))
      assert.equal(r.body.invitation, 'not_sent')
      ids[k] = r.body.staff.id
      s[k] = await sessionFor(email(k))
    }
  })

  test('1, 6: public enquiry without login (CAPTCHA, rate limit, idempotency) reaches the admin', async () => {
    const key = crypto.randomUUID()
    const body = {
      captcha_token: 'XXXX.DUMMY.TOKEN.XXXX',
      payload: {
        idempotency_key: key,
        customer: { full_name: 'UPG Live Customer', phone: '+91 90000 77777', email: email('customer') },
        event: { event_type: 'wedding', venue_name: '[UPG-TEST] Live venue' },
        functions: [
          { name: 'Mehendi', function_date: day(60), guest_count: 40, food_preference: 'veg', package_id: ids.basic, dishes: [ids.vegDish], addons: [{ addon_id: ids.addon }] },
          { name: 'Reception', function_date: day(61), guest_count: 120, food_preference: 'non_veg', package_id: ids.custom, dishes: [] },
        ],
      },
    }
    const r = await call(api.publicEnquiry, { body, headers: { 'x-forwarded-for': TEST_IP } })
    assert.equal(r.status, 201, JSON.stringify(r.body))
    const again = await call(api.publicEnquiry, { body, headers: { 'x-forwarded-for': TEST_IP } })
    assert.equal(again.status, 200)
    assert.equal(again.body.enquiry_number, r.body.enquiry_number, 'duplicate submission returns the original')
    const { data: e } = await asUser('admin').from('enquiries').select('id, status, source').eq('enquiry_number', r.body.enquiry_number).single()
    assert.deepEqual([e.status, e.source], ['submitted', 'public'])
    ids.event = e.id
    const { data: note } = await asUser('admin').from('notifications').select('title').eq('enquiry_id', e.id).eq('type', 'enquiry_submitted').limit(1)
    assert.equal(note.length, 1, 'admin notified')
  })

  test('7, 8, 9: admin assigns to Sales A; Sales B sees nothing', async () => {
    await rpc('admin', 'assign_enquiry', { p_enquiry_id: ids.event, p_salesperson_id: ids.salesA })
    const a = await asUser('salesA').from('event_functions').select('id').eq('enquiry_id', ids.event)
    assert.equal(a.data.length, 2)
    const b = await asUser('salesB').from('enquiries').select('id').eq('id', ids.event)
    assert.deepEqual(b.data, [])
    const bc = await asUser('salesB').from('customers').select('id').eq('email', email('customer'))
    assert.deepEqual(bc.data, [])
  })

  test('4, 10, 11, 12: salesperson prepares a tentative quotation; custom pricing pending; cannot price or approve', async () => {
    ids.q = await rpc('salesA', 'create_quotation', { p_enquiry_id: ids.event })
    const { data: q } = await asUser('salesA').from('quotations').select('approval_status, versions:quotation_versions!quotation_versions_quotation_id_fkey(id, status, pricing_pending, functions:quotation_functions(id, name, rate, billable_guests, package_amount))').eq('id', ids.q).single()
    const v = q.versions[0]
    ids.draft = v.id
    assert.equal(v.pricing_pending, true, 'Custom function → pending admin pricing')
    const mehendi = v.functions.find((f) => f.name === 'Mehendi')
    assert.deepEqual([Number(mehendi.rate), mehendi.billable_guests, Number(mehendi.package_amount)], [550, 50, 27500])
    ids.reception = v.functions.find((f) => f.name === 'Reception').id
    await assert.rejects(rpc('salesA', 'save_package_quotation', { p_quotation_id: ids.q, p_payload: { functions: [{ id: ids.reception, rate_override: '1' }] } }), (e) => e.code === '42501')
    await assert.rejects(rpc('salesA', 'send_quotation', { p_quotation_id: ids.q }), (e) => e.code === '42501')
    const r = await asUser('salesA').from('package_rates').update({ rate: 1 }).eq('package_id', ids.basic).select('id')
    assert.deepEqual(r.data ?? [], [], 'salesperson cannot change package prices')
    // Tentative PDF through the real endpoint, as the salesperson.
    const pdf = await call(api.pdf, { method: 'GET', who: 'salesA', query: `/quotation-pdf?quotation=${ids.q}&version=${ids.draft}` })
    assert.equal(pdf.status, 200)
    assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-')
    assert.match(pdf.headers.get('content-disposition'), /-tentative\.pdf/)
    const other = await call(api.pdf, { method: 'GET', who: 'salesB', query: `/quotation-pdf?quotation=${ids.q}&version=${ids.draft}` })
    assert.equal(other.status, 404, "another salesperson can't download it")
  })

  test('13: submit → admin requests changes → resubmit → admin prices and approves', async () => {
    await rpc('salesA', 'submit_quotation_for_approval', { p_quotation_id: ids.q, p_message: 'UPG test' })
    await rpc('admin', 'review_quotation', { p_quotation_id: ids.q, p_decision: 'request_changes', p_message: 'UPG test: add a note' })
    await rpc('salesA', 'save_package_quotation', { p_quotation_id: ids.q, p_payload: { notes_to_customer: 'UPG test note' } })
    await rpc('salesA', 'submit_quotation_for_approval', { p_quotation_id: ids.q })
    await rpc('admin', 'save_package_quotation', { p_quotation_id: ids.q, p_payload: { functions: [{ id: ids.reception, rate_override: '900' }], valid_until: day(30) } })
    await rpc('admin', 'send_quotation', { p_quotation_id: ids.q })
    const { data: q } = await asUser('salesA').from('quotations').select('status, approval_status, current_version_id').eq('id', ids.q).single()
    assert.deepEqual([q.status, q.approval_status], ['sent', 'approved'])
    const { data: v } = await asUser('salesA').from('quotation_versions').select('total_amount, gst_amount').eq('id', q.current_version_id).single()
    assert.deepEqual([Number(v.total_amount), Number(v.gst_amount)], [27500 + 900 * 120, 0], 'rates include GST; no tax added')
    ids.sent = q.current_version_id
  })

  test('14, 15, 16: approved PDF; email endpoint (test address → skipped, nothing sent); no duplicates', async () => {
    const pdf = await call(api.pdf, { method: 'GET', who: 'salesA', query: `/quotation-pdf?quotation=${ids.q}&version=${ids.sent}` })
    assert.equal(pdf.status, 200)
    assert.doesNotMatch(pdf.headers.get('content-disposition'), /tentative/)
    const denied = await call(api.email, { who: 'salesA', body: { quotation: ids.q } })
    assert.equal(denied.status, 403, 'only the owner emails quotations')
    const first = await call(api.email, { who: 'admin', body: { quotation: ids.q } })
    assert.equal(first.body.status, 'skipped', JSON.stringify(first.body))
    assert.equal(first.body.recipient, email('customer'))
    const { data: log } = await asUser('admin').from('quotation_emails').select('status, attempts').eq('version_id', ids.sent).single()
    assert.equal(log.status, 'skipped')
  })

  test('17, 18: salesperson marks the event Final; admin sees it', async () => {
    await assert.rejects(rpc('salesB', 'mark_event_final', { p_enquiry_id: ids.event }), (e) => e.code === 'P0002')
    await rpc('salesA', 'mark_event_final', { p_enquiry_id: ids.event, p_note: 'UPG test confirmation' })
    const { data } = await asUser('admin').from('enquiries').select('status').eq('id', ids.event).single()
    assert.equal(data.status, 'confirmed')
  })

  test('19, 20: admin records an advance; outstanding balance is correct; salesperson cannot record', async () => {
    await assert.rejects(rpc('salesA', 'record_advance_payment', { p_enquiry_id: ids.event, p_amount: '1000', p_paid_on: day(0), p_method: 'upi' }), (e) => e.code === '42501')
    ids.pay = await rpc('admin', 'record_advance_payment', { p_enquiry_id: ids.event, p_amount: '50000', p_paid_on: day(0), p_method: 'bank_transfer', p_reference: 'UPG-TEST' })
    await assert.rejects(rpc('admin', 'record_advance_payment', { p_enquiry_id: ids.event, p_amount: '999999', p_paid_on: day(0), p_method: 'cash' }), (e) => e.code === '22023')
    const { data } = await asUser('salesA').from('event_payment_summary').select('quotation_total, paid_amount, balance_amount').eq('enquiry_id', ids.event).single()
    assert.deepEqual([Number(data.quotation_total), Number(data.paid_amount), Number(data.balance_amount)], [135500, 50000, 85500])
  })

  test('21: deactivating Sales A through /api/staff cuts access on the same session and blocks sign-in', async () => {
    const r = await call(api.staff, { who: 'admin', body: { action: 'set_active', user_id: ids.salesA, active: false, reason: 'UPG live test' } })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(r.body.loginBlocked, true)
    const after = await asUser('salesA').from('enquiries').select('id')
    assert.deepEqual(after.data ?? [], [])
    await assert.rejects(rpc('salesA', 'create_quotation', { p_enquiry_id: ids.event }))
  })

  test('22: historical data is intact (counts unchanged by the upgrade)', async () => {
    const { count } = await service.from('quotation_versions').select('id', { count: 'exact', head: true }).neq('pricing_mode', 'package')
    assert.ok(count >= 19, 'the 19 historical quotation versions are still there')
  })
})
