// Unit tests for api/staff.js with a fake Supabase client: no network, no real keys.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createStaffHandler, parseStaffRequest } from '../../api/staff.js'

const ENV = {
  VITE_SUPABASE_URL: 'https://staging-ref.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  SUPABASE_SECRET_KEY: 'sb_secret_TEST_VALUE_DO_NOT_LEAK',
}
const NEW_ID = '11111111-1111-4111-8111-111111111111'
const STAFF_ID = '22222222-2222-4222-8222-222222222222'

/** Records every call. `opts` sets what the fake returns. */
function fakeSupabase(opts = {}) {
  const calls = []
  const createClient = (url, key) => {
    const kind = key === ENV.SUPABASE_SECRET_KEY ? 'service' : 'caller'
    return {
      auth: {
        getUser: async () => (calls.push([kind, 'getUser']), opts.user === null ? { data: { user: null }, error: { message: 'bad jwt' } } : { data: { user: { id: 'admin-id' } }, error: null }),
        admin: {
          createUser: async (args) => (calls.push([kind, 'createUser', args]), opts.createError ? { data: null, error: opts.createError } : { data: { user: { id: NEW_ID } }, error: null }),
          deleteUser: async (id) => (calls.push([kind, 'deleteUser', id]), { error: null }),
          updateUserById: async (id, args) => (calls.push([kind, 'updateUserById', id, args]), { error: opts.banError ?? null }),
        },
      },
      rpc: async (name, args) => {
        calls.push([kind, 'rpc', name, args])
        if (name === 'is_admin') return { data: opts.isAdmin ?? true, error: null }
        if (opts.rpcErrors?.[name]) return { data: null, error: opts.rpcErrors[name] }
        return { data: { id: args?.p_user_id, role: 'salesperson', is_active: args?.p_active ?? true }, error: null }
      },
    }
  }
  return { createClient, calls }
}

const post = (body, { token = 'user-jwt' } = {}) =>
  new Request('http://localhost/api/staff', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

const PASSWORD = 'Initial-Pass-9f3k'
const createBody = { action: 'create', email: '  New.Sales@Example.com ', full_name: '  Ravi   Kumar ', password: PASSWORD }

async function run(body, opts = {}, reqOpts) {
  const fake = fakeSupabase(opts)
  const handler = createStaffHandler({ createClient: fake.createClient, env: opts.env ?? ENV })
  const res = await handler(post(body, reqOpts))
  const text = await res.text()
  return { status: res.status, body: JSON.parse(text), text, calls: fake.calls }
}

const serviceCalls = (calls) => calls.filter(([kind, name]) => kind === 'service' && name !== 'getUser')

describe('input validation', () => {
  test('create: normalises email and name; rejects bad values', () => {
    assert.deepEqual(parseStaffRequest(createBody), { action: 'create', email: 'new.sales@example.com', fullName: 'Ravi Kumar', password: PASSWORD })
    assert.ok(parseStaffRequest({ ...createBody, email: 'not-an-email' }).error)
    assert.ok(parseStaffRequest({ ...createBody, full_name: 'X' }).error)
    assert.ok(parseStaffRequest({ ...createBody, full_name: '<script>alert(1)</script>' }).error)
    assert.ok(parseStaffRequest({ ...createBody, email: `${'a'.repeat(250)}@x.io` }).error)
  })

  test('create: the initial password is mandatory and must meet the rules', () => {
    for (const password of [undefined, '', 12345678, 'short1', 'lettersonly', '12345678', `a1${'x'.repeat(71)}`]) {
      assert.ok(parseStaffRequest({ ...createBody, password }).error, String(password))
    }
    assert.equal(parseStaffRequest({ ...createBody, password: 'abcdefg1' }).password, 'abcdefg1')
  })

  test('set_active: needs a uuid and a real boolean', () => {
    assert.ok(parseStaffRequest({ action: 'set_active', user_id: 'x', active: false }).error)
    assert.ok(parseStaffRequest({ action: 'set_active', user_id: STAFF_ID, active: 'false' }).error)
    assert.deepEqual(parseStaffRequest({ action: 'set_active', user_id: STAFF_ID, active: false, reason: ' Left ' }),
      { action: 'set_active', userId: STAFF_ID, active: false, reason: 'Left' })
  })

  test('unknown actions, including role changes, are refused', () => {
    assert.equal(parseStaffRequest({ action: 'set_role', user_id: STAFF_ID, role: 'admin' }).error, 'Unknown action.')
    assert.ok(parseStaffRequest(null).error)
    assert.ok(parseStaffRequest([]).error)
  })
})

describe('authorisation happens before any secret-key call', () => {
  test('no token: 401 and no Supabase call at all', async () => {
    const r = await run(createBody, {}, { token: null })
    assert.equal(r.status, 401)
    assert.deepEqual(r.calls, [])
  })

  test('invalid session: 401, secret-key client never used', async () => {
    const r = await run(createBody, { user: null })
    assert.equal(r.status, 401)
    assert.deepEqual(serviceCalls(r.calls), [])
  })

  test('salesperson / customer / deactivated admin (is_admin false): 403, secret-key client never used', async () => {
    for (const body of [createBody, { action: 'set_active', user_id: STAFF_ID, active: false }]) {
      const r = await run(body, { isAdmin: false })
      assert.equal(r.status, 403)
      assert.deepEqual(serviceCalls(r.calls), [])
      assert.ok(!r.calls.some(([, , name]) => name === 'admin_register_staff' || name === 'admin_set_staff_active'))
    }
  })

  test('bad input is refused before checking the session', async () => {
    const r = await run({ action: 'create', email: 'bad', full_name: 'Ok Name' })
    assert.equal(r.status, 400)
    assert.deepEqual(r.calls, [])
    assert.equal((await run('{not json')).status, 400)
    assert.equal((await run('x'.repeat(5000))).status, 413)
  })

  test('missing or wrong server configuration: 503', async () => {
    assert.equal((await run(createBody, { env: { ...ENV, SUPABASE_SECRET_KEY: '' } })).status, 503)
    assert.equal((await run(createBody, { env: { ...ENV, SUPABASE_SECRET_KEY: ENV.VITE_SUPABASE_PUBLISHABLE_KEY } })).status, 503)
  })
})

describe('create', () => {
  test('creates the auth user with the initial password (no email) and registers it with the ADMIN token', async () => {
    const r = await run(createBody)
    assert.equal(r.status, 201)
    assert.equal(r.body.invitation, 'not_sent')
    const create = r.calls.find(([, name]) => name === 'createUser')
    assert.equal(create[0], 'service')
    assert.deepEqual(create[2], { email: 'new.sales@example.com', password: PASSWORD, email_confirm: true, user_metadata: { full_name: 'Ravi Kumar' } })
    const register = r.calls.find(([, , name]) => name === 'admin_register_staff')
    assert.equal(register[0], 'caller', 'role change runs as the admin, so the audit log names them')
    assert.deepEqual(register[3], { p_user_id: NEW_ID, p_full_name: 'Ravi Kumar' }, 'the password never reaches the database')
    // No invitation / magic-link / reset call of any kind.
    assert.ok(!r.calls.some(([, name]) => /invite|generateLink|resetPassword/i.test(name)))
  })

  test('duplicate email: 409 and nothing else happens', async () => {
    const r = await run(createBody, { createError: { code: 'email_exists', message: 'A user with this email address has already been registered' } })
    assert.equal(r.status, 409)
    assert.ok(!r.calls.some(([, , name]) => name === 'admin_register_staff'))
  })

  test('if the database refuses, the new auth user is deleted again', async () => {
    const r = await run(createBody, { rpcErrors: { admin_register_staff: { code: '22023', message: 'This account is already a staff account.' } } })
    assert.equal(r.status, 400)
    assert.equal(r.body.error, 'This account is already a staff account.')
    assert.deepEqual(r.calls.find(([, name]) => name === 'deleteUser'), ['service', 'deleteUser', NEW_ID])
  })

  test('weak password rejected by Supabase: 400, nothing registered', async () => {
    const r = await run(createBody, { createError: { code: 'weak_password', message: 'Password is known to be weak' } })
    assert.equal(r.status, 400)
    assert.ok(!r.calls.some(([, , name]) => name === 'admin_register_staff'))
  })

  test('the password never appears in a response or a log line', async () => {
    const logged = []
    const orig = console.error
    console.error = (...args) => logged.push(args.map(String).join(' '))
    try {
      for (const opts of [{}, { createError: { code: 'x', message: 'boom' } }, { rpcErrors: { admin_register_staff: { code: 'XX000', message: 'db' } } }]) {
        const r = await run(createBody, opts)
        assert.ok(!r.text.includes(PASSWORD), JSON.stringify(opts))
      }
    } finally {
      console.error = orig
    }
    assert.ok(logged.length > 0)
    assert.ok(!logged.some((line) => line.includes(PASSWORD)))
  })

  test('the secret key never appears in any response', async () => {
    for (const opts of [{}, { isAdmin: false }, { createError: { code: 'x', message: 'boom' } }, { rpcErrors: { admin_register_staff: { code: 'XX000', message: ENV.SUPABASE_SECRET_KEY } } }]) {
      const r = await run(createBody, opts)
      assert.ok(!r.text.includes(ENV.SUPABASE_SECRET_KEY), JSON.stringify(opts))
    }
  })
})

describe('set_active', () => {
  test('deactivate: database first (admin token), then the login ban', async () => {
    const r = await run({ action: 'set_active', user_id: STAFF_ID, active: false, reason: 'Left' })
    assert.equal(r.status, 200)
    assert.equal(r.body.loginBlocked, true)
    const dbCall = r.calls.findIndex(([kind, , name]) => kind === 'caller' && name === 'admin_set_staff_active')
    const banCall = r.calls.findIndex(([kind, name]) => kind === 'service' && name === 'updateUserById')
    assert.ok(dbCall >= 0 && banCall > dbCall, 'database change happens first, with the caller token')
    assert.deepEqual(r.calls.find(([, name]) => name === 'updateUserById')[3], { ban_duration: '876000h' })
  })

  test('reactivate lifts the ban', async () => {
    const r = await run({ action: 'set_active', user_id: STAFF_ID, active: true })
    assert.equal(r.body.loginBlocked, false)
    assert.deepEqual(r.calls.find(([, name]) => name === 'updateUserById')[3], { ban_duration: 'none' })
  })

  test('database refusal (e.g. self or an admin): no ban is touched', async () => {
    const r = await run({ action: 'set_active', user_id: STAFF_ID, active: false }, { rpcErrors: { admin_set_staff_active: { code: '42501', message: "You can't change your own account." } } })
    assert.equal(r.status, 403)
    assert.ok(!r.calls.some(([, name]) => name === 'updateUserById'))
  })

  test('ban failure still reports the (effective) deactivation with a warning', async () => {
    const r = await run({ action: 'set_active', user_id: STAFF_ID, active: false }, { banError: { status: 500, code: 'unexpected' } })
    assert.equal(r.status, 200)
    assert.equal(r.body.loginBlocked, null)
    assert.match(r.body.warning, /lost all access/)
  })
})
