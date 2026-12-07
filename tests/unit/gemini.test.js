// Unit tests for the Gemini client behind /api/menu-suggestions (api/_lib/gemini.js):
// the model plan from the environment and the hedged multi-model request.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { generateMenu, modelPlan, ProviderError } from '../../api/_lib/gemini.js'

const plan = [{ model: 'primary' }, { model: 'lite' }, { model: 'flash' }]
const overloaded = () => new ProviderError(503, { error: { status: 'UNAVAILABLE', message: 'high demand' } })

/** A fake model call: per model, resolve or reject after a delay; records starts and aborts. */
function fakeCall(behaviour) {
  const log = { started: [], aborted: [] }
  const call = ({ model, signal }) => {
    log.started.push(model)
    const { ms, ok, error } = behaviour[model]
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => (ok ? resolve({ from: model }) : reject(error ?? overloaded())), ms)
      signal.addEventListener('abort', () => {
        clearTimeout(timer)
        log.aborted.push(model)
        reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
      })
    })
  }
  return { call, log }
}

const run = (call, extra = {}) =>
  generateMenu({ apiKey: 'k', systemText: 's', userText: 'u', schema: {}, plan, deadlineMs: 1_000, hedgeAfterMs: [100, 50], call, ...extra })

// The client logs provider failures; keep test output clean.
console.error = () => {}

describe('modelPlan', () => {
  test('defaults: primary with low thinking, then two fallbacks without thinking', () => {
    assert.deepEqual(modelPlan({}), [
      { model: 'gemini-4-hydrogen', thinkingLevel: 'low' },
      { model: 'gemini-3.5-flash-lite', thinkingLevel: null },
      { model: 'gemini-3.5-flash', thinkingLevel: null },
    ])
  })
  test('comma-separated fallbacks, duplicates of the primary skipped', () => {
    assert.deepEqual(modelPlan({ GEMINI_MODEL: 'a', GEMINI_FALLBACK_MODEL: ' b , a,c,', GEMINI_THINKING_LEVEL: 'none' }), [
      { model: 'a', thinkingLevel: null },
      { model: 'b', thinkingLevel: null },
      { model: 'c', thinkingLevel: null },
    ])
  })
  test('"none" disables fallbacks', () => {
    assert.equal(modelPlan({ GEMINI_FALLBACK_MODEL: 'none' }).length, 1)
  })
})

describe('generateMenu', () => {
  test('a quick primary answers alone', async () => {
    const { call, log } = fakeCall({ primary: { ms: 10, ok: true } })
    assert.deepEqual(await run(call), { from: 'primary' })
    assert.deepEqual(log.started, ['primary'])
  })

  test('a failing primary starts the next model at once', async () => {
    const { call, log } = fakeCall({ primary: { ms: 5 }, lite: { ms: 10, ok: true } })
    const t = Date.now()
    assert.deepEqual(await run(call), { from: 'lite' })
    assert.ok(Date.now() - t < 90, 'did not wait for the hedge delay')
    assert.deepEqual(log.started, ['primary', 'lite'])
  })

  test('a hanging primary is hedged; the first answer wins and the rest are cancelled', async () => {
    const { call, log } = fakeCall({ primary: { ms: 5_000, ok: true }, lite: { ms: 20, ok: true } })
    assert.deepEqual(await run(call), { from: 'lite' })
    assert.deepEqual(log.started, ['primary', 'lite'])
    assert.deepEqual(log.aborted, ['primary'])
  })

  test('the slow primary can still win after the fallback has started', async () => {
    const { call, log } = fakeCall({ primary: { ms: 130, ok: true }, lite: { ms: 300, ok: true }, flash: { ms: 300, ok: true } })
    assert.deepEqual(await run(call), { from: 'primary' })
    assert.deepEqual(log.started, ['primary', 'lite'])
    assert.deepEqual(log.aborted.sort(), ['lite'])
  })

  test('primary hangs and the first fallback is overloaded: the third model answers', async () => {
    const { call } = fakeCall({ primary: { ms: 5_000, ok: true }, lite: { ms: 5 }, flash: { ms: 20, ok: true } })
    assert.deepEqual(await run(call), { from: 'flash' })
  })

  test('every model fails: the overload error is reported, not a plain error', async () => {
    const other = new ProviderError(400, { error: { status: 'INVALID_ARGUMENT', message: 'bad' } })
    const { call } = fakeCall({ primary: { ms: 5, error: other }, lite: { ms: 5 }, flash: { ms: 5, error: other } })
    await assert.rejects(run(call), (err) => err.status === 503)
  })

  test('nothing answers before the deadline: a timeout error', async () => {
    const { call, log } = fakeCall({ primary: { ms: 5_000, ok: true }, lite: { ms: 5_000, ok: true }, flash: { ms: 5_000, ok: true } })
    await assert.rejects(run(call, { deadlineMs: 300 }), (err) => err.name === 'TimeoutError')
    assert.deepEqual(log.started, ['primary', 'lite', 'flash'])
  })
})
