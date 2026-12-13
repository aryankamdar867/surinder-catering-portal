// Unit tests for api/public-enquiry.js with fake Supabase and Cloudflare: no network, no keys.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { clientKey, createPublicEnquiryHandler } from '../../api/public-enquiry.js'

const ENV = { VITE_SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_TEST', TURNSTILE_SECRET_KEY: 'ts_secret_TEST', RATE_LIMIT_SALT: 'salt' }

function setup({ captcha = true, allowed = true, submitError = null, duplicate = false, env = ENV } = {}) {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push(['captcha', String(init.body)])
    return new Response(JSON.stringify({ success: captcha }))
  }
  const createClient = (url, key) => ({
    rpc: async (name, args) => {
      calls.push([name, key, args])
      if (name === 'claim_public_enquiry_slot') return { data: allowed, error: null }
      if (submitError) return { data: null, error: submitError }
      return { data: { enquiry_id: 'e1', enquiry_number: 'SCE-2026-00042', duplicate }, error: null }
    },
  })
  return { handler: createPublicEnquiryHandler({ createClient, env, fetchImpl }), calls }
}

const post = (body, ip = '203.0.113.9') =>
  new Request('http://localhost/api/public-enquiry', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `${ip}, 10.0.0.1` },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
const good = { captcha_token: 'tok', payload: { idempotency_key: 'k', customer: {}, event: {}, functions: [] } }

describe('public enquiry endpoint', () => {
  test('happy path: captcha, then rate limit, then submit with a hashed IP (never the raw IP)', async () => {
    const { handler, calls } = setup()
    const res = await handler(post(good))
    assert.equal(res.status, 201)
    assert.equal((await res.json()).enquiry_number, 'SCE-2026-00042')
    assert.deepEqual(calls.map((c) => c[0]), ['captcha', 'claim_public_enquiry_slot', 'submit_public_enquiry'])
    assert.match(calls[0][1], /remoteip=203\.0\.113\.9/)
    const key = calls[1][2].p_client_key
    assert.equal(key, clientKey('203.0.113.9', 'salt'))
    assert.ok(!JSON.stringify(calls.slice(1)).includes('203.0.113.9'), 'raw IP never reaches the database')
    assert.equal(calls[2][1], ENV.SUPABASE_SECRET_KEY, 'service role only')
  })

  test('failed or missing captcha: nothing reaches the database', async () => {
    for (const [body, opts] of [[good, { captcha: false }], [{ ...good, captcha_token: '' }, {}]]) {
      const { handler, calls } = setup(opts)
      const res = await handler(post(body))
      assert.equal(res.status, 400)
      assert.ok(!calls.some((c) => c[0] !== 'captcha'))
    }
  })

  test('rate limited: 429, no submission', async () => {
    const { handler, calls } = setup({ allowed: false })
    assert.equal((await handler(post(good))).status, 429)
    assert.ok(!calls.some((c) => c[0] === 'submit_public_enquiry'))
  })

  test('validation errors are shown; other errors are generic', async () => {
    let r = await setup({ submitError: { code: '22023', message: 'Mehendi: choose a package.' } }).handler(post(good))
    assert.equal(r.status, 400)
    assert.equal((await r.json()).error, 'Mehendi: choose a package.')
    r = await setup({ submitError: { code: 'XX000', message: 'internal detail sb_secret_TEST' } }).handler(post(good))
    const text = await r.text()
    assert.equal(r.status, 502)
    assert.ok(!text.includes('sb_secret') && !text.includes('internal detail'))
  })

  test('duplicate submission returns the original reference with 200', async () => {
    const r = await setup({ duplicate: true }).handler(post(good))
    assert.equal(r.status, 200)
    assert.equal((await r.json()).duplicate, true)
  })

  test('any Vercel deployment without CAPTCHA secret or salt fails closed', async () => {
    for (const env of [{ ...ENV, TURNSTILE_SECRET_KEY: '', VERCEL_ENV: 'production' }, { ...ENV, RATE_LIMIT_SALT: '', VERCEL_ENV: 'preview' }, { ...ENV, TURNSTILE_SECRET_KEY: '', VERCEL: '1' }]) {
      const { handler, calls } = setup({ env })
      assert.equal((await handler(post(good))).status, 503)
      assert.equal(calls.length, 0)
    }
  })

  test('oversized and malformed bodies are refused', async () => {
    const { handler } = setup()
    assert.equal((await handler(post('x'.repeat(70000)))).status, 413)
    assert.equal((await handler(post('{nope'))).status, 400)
    assert.equal((await handler(post({ captcha_token: 'tok', payload: [] }))).status, 400)
  })
})
