// Phase 2 checks against the STAGING Supabase project's real API (PostgREST, Auth, RLS, grants)
// and the real /api/staff handler. Run with `npm run test:staging` once:
//   1. env/staging/.env.staging.local exists (see env/staging/.env.staging.example), and
//   2. every migration in supabase/migrations has been applied to the staging project.
//
// Safety: settings are read ONLY from env/staging/ (never .env.local); the run stops before
// any request if they point at the production project or reuse the production secret key.
// Every account it creates is on example.com and tagged p2-staging; everything except the
// append-only audit entries is removed at the end.
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from 'vite'
import { assertStagingEnv, STAGING_ENV_DIR } from '../../config/supabaseProjects.js'
import { createStaffHandler } from '../../api/staff.js'

const stagingFile = `${STAGING_ENV_DIR}/.env.staging.local`
const configured = existsSync(stagingFile)
const env = configured ? loadEnv('staging', STAGING_ENV_DIR, '') : {}
if (configured) assertStagingEnv(env, { productionSecret: loadEnv('production', process.cwd(), '').SUPABASE_SECRET_KEY })

const URL_ = env.VITE_SUPABASE_URL
const PUBLISHABLE = env.VITE_SUPABASE_PUBLISHABLE_KEY
const SECRET = env.SUPABASE_SECRET_KEY
const noSession = { auth: { persistSession: false, autoRefreshToken: false } }
const TAG = 'p2-staging'
const email = (name) => `${TAG}-${name}@example.com`
const futureDate = new Date(Date.now() + 40 * 86400000).toISOString().slice(0, 10)

let service
const users = {}
const sessions = {}
const ids = {}

const anonDb = () => createClient(URL_, PUBLISHABLE, noSession)
const as = (who) =>
  createClient(URL_, PUBLISHABLE, { ...noSession, global: { headers: { Authorization: `Bearer ${sessions[who].access_token}` } } })

async function sessionFor(address) {
  const { data, error } = await service.auth.admin.generateLink({ type: 'magiclink', email: address })
  if (error) throw error
  const { data: verified, error: verifyError } = await anonDb().auth.verifyOtp({ token_hash: data.properties.hashed_token, type: 'magiclink' })
  if (verifyError) throw verifyError
  return verified.session
}

async function makeUser(key, { role = null, fullName = key } = {}) {
  const { data, error } = await service.auth.admin.createUser({ email: email(key), email_confirm: true, user_metadata: { full_name: fullName } })
  if (error) throw error
  users[key] = data.user.id
  if (role) {
    const { error: roleError } = await service.from('profiles').update({ role }).eq('id', data.user.id)
    if (roleError) throw roleError
  }
  sessions[key] = await sessionFor(email(key))
}

const staffApi = createStaffHandler({ env })
async function callStaff(who, body) {
  const res = await staffApi(new Request('http://localhost/api/staff', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${sessions[who].access_token}` },
    body: JSON.stringify(body),
  }))
  return { status: res.status, body: await res.json() }
}

async function submitEnquiry(who) {
  const { data, error } = await as(who).rpc('submit_enquiry', {
    payload: {
      event: { event_type: 'wedding', event_date: futureDate, venue_name: `[P2] ${who}`, guest_count: 50, service_type: 'buffet' },
      contact: { contact_name: `P2 ${who}`, contact_phone: '+91 98765 43210', contact_email: email(who) },
      dishes: [{ dish_id: ids.dish, quantity: 50 }],
    },
  })
  if (error) throw error
  return data.id ?? data.enquiry_id
}

async function cleanup() {
  if (!service) return
  const { data: profiles } = await service.from('profiles').select('id').like('email', `${TAG}-%@example.com`)
  const userIds = (profiles ?? []).map((p) => p.id)
  if (userIds.length) {
    const { data: enquiries } = await service.from('enquiries').select('id').in('customer_id', userIds)
    const enquiryIds = (enquiries ?? []).map((e) => e.id)
    if (enquiryIds.length) {
      await service.from('quotations').delete().in('enquiry_id', enquiryIds)
      await service.from('enquiries').delete().in('id', enquiryIds)
    }
    for (const id of userIds) await service.auth.admin.deleteUser(id)
  }
  if (ids.dish) await service.from('dishes').delete().eq('id', ids.dish)
}

describe('Phase 2 on staging', { skip: configured ? false : `${stagingFile} not found – staging tests not run` }, () => {
  before(async () => {
    service = createClient(URL_, SECRET, noSession)
    await cleanup() // leftovers from an interrupted run
    await makeUser('admin', { role: 'admin', fullName: 'P2 Admin' })
    for (const key of ['c1', 'c2', 'salesA', 'salesB']) await makeUser(key)

    const { data: cat } = await service.from('categories').select('id').limit(1).single()
    const { data: cui } = await service.from('cuisines').select('id').limit(1).single()
    const { data: dish, error } = await service.from('dishes')
      .insert({ name: `[P2] Test dish ${Date.now()}`, category_id: cat.id, cuisine_id: cui.id, price: 250, pricing_unit: 'per_person' })
      .select('id').single()
    if (error) throw error
    ids.dish = dish.id
    ids.e1 = await submitEnquiry('c1')
    ids.e2 = await submitEnquiry('c2')
  })

  after(async () => {
    await cleanup()
  })

  test('the admin turns new accounts into salespersons through the database function', async () => {
    for (const key of ['salesA', 'salesB']) {
      const { data, error } = await as('admin').rpc('admin_register_staff', { p_user_id: users[key], p_full_name: `P2 ${key}` })
      assert.ifError(error)
      assert.equal(data.role, 'salesperson')
    }
  })

  test('/api/staff creates a salesperson without sending any email (admin only)', async () => {
    const refused = await callStaff('salesA', { action: 'create', email: email('new'), full_name: 'P2 New', password: 'P2-initial-pass-1' })
    assert.equal(refused.status, 403)
    const created = await callStaff('admin', { action: 'create', email: email('new'), full_name: 'P2 New', password: 'P2-initial-pass-1' })
    assert.equal(created.status, 201, JSON.stringify(created.body))
    assert.equal(created.body.invitation, 'not_sent')
    users.new = created.body.staff.id
    const dup = await callStaff('admin', { action: 'create', email: email('new'), full_name: 'P2 New', password: 'P2-initial-pass-1' })
    assert.equal(dup.status, 409)
  })

  test('assignment: admin assigns; each salesperson sees only their own', async () => {
    assert.ifError((await as('admin').rpc('assign_enquiry', { p_enquiry_id: ids.e1, p_salesperson_id: users.salesA })).error)
    assert.ifError((await as('admin').rpc('assign_enquiry', { p_enquiry_id: ids.e2, p_salesperson_id: users.salesB })).error)

    const a = await as('salesA').from('enquiries').select('id')
    assert.deepEqual(a.data.map((r) => r.id), [ids.e1])
    const byId = await as('salesA').from('enquiries').select('id').eq('id', ids.e2)
    assert.deepEqual(byId.data, [])
    const ev = await as('salesA').from('event_details').select('enquiry_id')
    assert.deepEqual(ev.data.map((r) => r.enquiry_id), [ids.e1])
    const otherCustomer = await as('salesA').from('profiles').select('id').eq('id', users.c2)
    assert.deepEqual(otherCustomer.data, [])
  })

  test('salesperson cannot approve quotations, assign, change roles or prices', async () => {
    const { data: q } = await as('admin').rpc('create_quotation', { p_enquiry_id: ids.e1 })
    ids.q1 = q
    for (const [fn, args] of [['send_quotation', { p_quotation_id: q }], ['create_quotation', { p_enquiry_id: ids.e1 }],
      ['assign_enquiry', { p_enquiry_id: ids.e2, p_salesperson_id: users.salesA }], ['set_enquiry_status', { p_enquiry_id: ids.e1, p_status: 'declined' }]]) {
      const { error } = await as('salesA').rpc(fn, args)
      assert.equal(error?.code, '42501', fn)
    }
    const role = await as('salesA').from('profiles').update({ role: 'admin' }).eq('id', users.salesA)
    assert.ok(role.error, 'role change refused')
    const price = await as('salesA').from('dishes').update({ price: 1 }).eq('id', ids.dish).select('id')
    assert.deepEqual(price.data ?? [], [])
  })

  test('anonymous visitors have no table access and cannot insert enquiries', async () => {
    for (const table of ['profiles', 'enquiries', 'event_details', 'quotations', 'quotation_versions', 'admin_notes', 'audit_log', 'quotation_emails', 'notifications']) {
      const { data, error } = await anonDb().from(table).select('*').limit(1)
      assert.ok(error || (data ?? []).length === 0, `${table} readable by anon`)
    }
    const ins = await anonDb().from('enquiries').insert({ customer_id: users.c1, contact_name: 'Anon', contact_phone: '+91 99999 99999', contact_email: 'a@example.com' })
    assert.ok(ins.error)
    const rpc = await anonDb().rpc('submit_enquiry', { payload: {} })
    assert.ok(rpc.error)
  })

  test('audit log: admin reads; salesperson sees nothing; nobody can change it', async () => {
    const admin = await as('admin').from('audit_log').select('id, action').in('action', ['staff.created', 'enquiry.assigned'])
    assert.ok(admin.data.length >= 3)
    const sales = await as('salesA').from('audit_log').select('id')
    assert.deepEqual(sales.data ?? [], [])
    const del = await as('admin').from('audit_log').delete().eq('id', admin.data[0].id)
    assert.ok(del.error)
    const svc = await service.from('audit_log').delete().eq('id', admin.data[0].id)
    assert.ok(svc.error, 'even the service role cannot delete audit entries')
  })

  test('/api/staff deactivation cuts access at once, with the same session, and blocks sign-in', async () => {
    const res = await callStaff('admin', { action: 'set_active', user_id: users.salesA, active: false, reason: 'P2 staging test' })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    assert.equal(res.body.loginBlocked, true)
    const after = await as('salesA').from('enquiries').select('id')
    assert.deepEqual(after.data ?? [], [])
    const { data: u } = await service.auth.admin.getUserById(users.salesA)
    assert.ok(u.user.banned_until && new Date(u.user.banned_until) > new Date())
    const reactivated = await callStaff('admin', { action: 'set_active', user_id: users.salesA, active: true })
    assert.equal(reactivated.body.loginBlocked, false)
  })

  test('existing customer flow still works', async () => {
    const own = await as('c1').from('enquiries').select('id')
    assert.deepEqual(own.data.map((r) => r.id), [ids.e1])
    const notes = await as('c1').from('admin_notes').select('id')
    assert.deepEqual(notes.data ?? [], [])
  })
})
