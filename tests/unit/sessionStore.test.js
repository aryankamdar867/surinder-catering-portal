// Unit tests for src/auth/sessionStore.js: tab-scoped staff sessions, closed-tab and idle
// expiry at page load, cross-tab hand-off and customers remembered on the device.
// Each "tab" is a store with its own sessionStorage; they share localStorage and talk over
// Node's BroadcastChannel (same as the browser's).
import { after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ACTIVITY_KEY, ALIVE_KEY, CLOSED_TAB_GRACE_MS, IDLE_TIMEOUT_MS, NOTICE_KEY, REMEMBER_KEY, createSessionStore, staleReason,
} from '../../src/auth/sessionStore.js'

class MemoryStorage {
  map = new Map()
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null
  }
  setItem(key, value) {
    this.map.set(key, String(value))
  }
  removeItem(key) {
    this.map.delete(key)
  }
}

let keyCounter = 0
const stores = []
after(() => stores.forEach((store) => store.close()))

const session = (userId, expiresAt = 2_000_000_000) =>
  JSON.stringify({ access_token: `at-${userId}-${expiresAt}`, refresh_token: `rt-${userId}-${expiresAt}`, expires_at: expiresAt, user: { id: userId } })

/** A browser with shared localStorage; `tab()` opens a tab with its own sessionStorage. */
function browser() {
  const storageKey = `sb-test-${++keyCounter}-auth-token`
  const deviceStore = new MemoryStorage()
  const revoked = []
  const tab = ({ tabStore = new MemoryStorage(), now = Date.now, navigationStart } = {}) => {
    const store = createSessionStore({
      storageKey, tabStore, deviceStore, Channel: BroadcastChannel, now, navigationStart: navigationStart ?? now(),
      revokeSession: (s) => revoked.push(s), peerTimeoutMs: 100,
    })
    stores.push(store)
    return { store, tabStore }
  }
  return { storageKey, deviceStore, revoked, tab }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 20))

describe('staleReason', () => {
  const t = 1_000_000_000_000
  test('a refresh (heartbeat written as the page unloaded) keeps the session', () => {
    assert.equal(staleReason({ navigationStart: t, now: t + 8_000, alive: t - 200, activity: t - 60_000 }), null)
  })
  test('a tab restored after it was closed loses it', () => {
    assert.equal(staleReason({ navigationStart: t, now: t, alive: t - CLOSED_TAB_GRACE_MS - 1, activity: t - 1000 }), 'closed')
    assert.equal(staleReason({ navigationStart: t, now: t, alive: 0, activity: 0 }), 'closed')
  })
  test('15 minutes without activity loses it even on a refresh', () => {
    assert.equal(staleReason({ navigationStart: t, now: t, alive: t - 100, activity: t - IDLE_TIMEOUT_MS }), 'idle')
    assert.equal(staleReason({ navigationStart: t, now: t, alive: t - 100, activity: t - IDLE_TIMEOUT_MS + 1000 }), null)
  })
})

describe('session store', () => {
  test('a staff sign-in is kept in the tab only, never in localStorage', () => {
    const b = browser()
    const { store, tabStore } = b.tab()
    store.beginSignIn()
    store.storage.setItem(b.storageKey, session('staff'))
    assert.equal(store.keepToThisTab(), false)
    assert.equal(tabStore.getItem(b.storageKey), session('staff'))
    assert.equal(b.deviceStore.getItem(b.storageKey), null)
    assert.equal(b.deviceStore.getItem(REMEMBER_KEY), null)
  })

  test('a customer is remembered on the device, and refreshes update both copies', () => {
    const b = browser()
    const { store } = b.tab()
    store.beginSignIn()
    store.storage.setItem(b.storageKey, session('cust', 1))
    store.rememberOnDevice()
    store.storage.setItem(b.storageKey, session('cust', 2))
    assert.equal(b.deviceStore.getItem(b.storageKey), session('cust', 2))
    // A new tab after the browser was closed still finds the customer's session.
    const { store: later } = b.tab()
    assert.equal(later.storage.getItem(b.storageKey), session('cust', 2))
    assert.equal(later.loadedFromDevice(), true)
  })

  test('a staff session found in localStorage (saved before this change) must be ended', () => {
    const b = browser()
    b.deviceStore.setItem(b.storageKey, session('old-staff'))
    const { store } = b.tab()
    assert.equal(store.storage.getItem(b.storageKey), session('old-staff'))
    assert.equal(store.keepToThisTab(), true)
    assert.equal(b.deviceStore.getItem(b.storageKey), null)
  })

  test('a new account never overwrites a remembered customer on the device', () => {
    const b = browser()
    b.deviceStore.setItem(REMEMBER_KEY, '1')
    b.deviceStore.setItem(b.storageKey, session('cust'))
    const { store } = b.tab()
    store.storage.setItem(b.storageKey, session('staff'))
    assert.equal(b.deviceStore.getItem(b.storageKey), null)
    assert.equal(b.deviceStore.getItem(REMEMBER_KEY), null)
  })

  test('PKCE verifiers stay in localStorage so email links opened in a new tab work', () => {
    const b = browser()
    const { store, tabStore } = b.tab()
    store.storage.setItem(`${b.storageKey}-code-verifier`, 'v')
    assert.equal(tabStore.getItem(`${b.storageKey}-code-verifier`), null)
    assert.equal(b.tab().store.storage.getItem(`${b.storageKey}-code-verifier`), 'v')
  })

  test('a restored tab (browser reopened) loses the staff session, revokes it and says why', () => {
    const b = browser()
    const tabStore = new MemoryStorage()
    const closedAt = Date.now() - 10 * 60_000
    tabStore.setItem(b.storageKey, session('staff'))
    tabStore.setItem(ALIVE_KEY, String(closedAt))
    tabStore.setItem(ACTIVITY_KEY, String(closedAt))
    const { store } = b.tab({ tabStore })
    assert.equal(tabStore.getItem(b.storageKey), null)
    assert.equal(tabStore.getItem(NOTICE_KEY), 'closed')
    assert.equal(b.revoked.length, 1)
    assert.equal(store.peekNotice(), 'closed')
  })

  test('a refresh keeps the staff session', () => {
    const b = browser()
    const tabStore = new MemoryStorage()
    const t = Date.now()
    tabStore.setItem(b.storageKey, session('staff'))
    tabStore.setItem(ALIVE_KEY, String(t - 300))
    tabStore.setItem(ACTIVITY_KEY, String(t - 5 * 60_000))
    const { store } = b.tab({ tabStore, navigationStart: t - 100 })
    assert.equal(store.storage.getItem(b.storageKey), session('staff'))
    assert.equal(b.revoked.length, 0)
  })

  test('a restored tab of a remembered customer keeps the device copy and is not revoked', () => {
    const b = browser()
    b.deviceStore.setItem(REMEMBER_KEY, '1')
    b.deviceStore.setItem(b.storageKey, session('cust', 5))
    const tabStore = new MemoryStorage()
    tabStore.setItem(b.storageKey, session('cust', 4))
    tabStore.setItem(ALIVE_KEY, String(Date.now() - 3_600_000))
    const { store } = b.tab({ tabStore })
    assert.equal(b.revoked.length, 0)
    assert.equal(store.peekNotice(), null)
    assert.equal(store.storage.getItem(b.storageKey), session('cust', 5))
  })

  test('a second tab opened while the first is signed in gets the session from it', async () => {
    const b = browser()
    const first = b.tab()
    first.store.beginSignIn()
    first.store.storage.setItem(b.storageKey, session('staff'))
    const second = b.tab()
    assert.equal(await second.store.storage.getItem(b.storageKey), session('staff'))
    assert.equal(second.tabStore.getItem(b.storageKey), session('staff'))
    assert.ok(second.store.lastActivity())
  })

  test('with no other tab open a new tab finds no session', async () => {
    const b = browser()
    const { store } = b.tab()
    assert.equal(await store.storage.getItem(b.storageKey), null)
    // Later reads don't wait for peers again.
    assert.equal(store.storage.getItem(b.storageKey), null)
  })

  test('an idle tab does not hand its session to a new tab', async () => {
    const b = browser()
    const first = b.tab()
    first.store.storage.setItem(b.storageKey, session('staff'))
    first.tabStore.setItem(ACTIVITY_KEY, String(Date.now() - IDLE_TIMEOUT_MS - 1))
    assert.equal(await b.tab().store.storage.getItem(b.storageKey), null)
  })

  test('activity in one tab counts in the others', async () => {
    const b = browser()
    const one = b.tab()
    const two = b.tab()
    two.tabStore.setItem(ACTIVITY_KEY, '1')
    let heard = 0
    two.store.onActivity(() => heard++)
    one.store.recordActivity({ force: true })
    await tick()
    assert.ok(two.store.lastActivity() > 1)
    assert.equal(heard, 1)
  })

  test('token refreshes and sign-outs announced by Supabase are copied into other tabs', async () => {
    const b = browser()
    const two = b.tab()
    two.tabStore.setItem(b.storageKey, session('staff', 10))
    const supabaseChannel = new BroadcastChannel(b.storageKey)
    supabaseChannel.postMessage({ event: 'TOKEN_REFRESHED', session: JSON.parse(session('staff', 20)) })
    await tick()
    assert.equal(two.tabStore.getItem(b.storageKey), session('staff', 20))
    // An older token announced late never replaces a newer one.
    supabaseChannel.postMessage({ event: 'TOKEN_REFRESHED', session: JSON.parse(session('staff', 15)) })
    await tick()
    assert.equal(two.tabStore.getItem(b.storageKey), session('staff', 20))
    supabaseChannel.postMessage({ event: 'SIGNED_OUT', session: null })
    await tick()
    assert.equal(two.tabStore.getItem(b.storageKey), null)
    supabaseChannel.close()
  })

  test('an inactivity sign-out is explained in every tab', async () => {
    const b = browser()
    const one = b.tab()
    const two = b.tab()
    one.store.announceIdleSignOut()
    await tick()
    assert.equal(one.store.peekNotice(), 'idle')
    assert.equal(two.store.peekNotice(), 'idle')
    two.store.beginSignIn()
    assert.equal(two.store.peekNotice(), null)
  })
})
