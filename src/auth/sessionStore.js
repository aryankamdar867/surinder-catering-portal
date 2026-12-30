// Where the Supabase session lives in the browser, and the rules that end it.
//
// Staff (admin and salesperson) sessions are TAB-SCOPED: they live only in sessionStorage, so
// closing the last portal tab or the browser ends them. Every tab writes an "alive" heartbeat;
// a session found at page load whose tab was gone for longer than CLOSED_TAB_GRACE_MS (Chrome's
// "continue where you left off", Ctrl+Shift+T later on) or that was idle for IDLE_TIMEOUT_MS is
// thrown away and revoked, so reopening the portal always needs the password again. A refresh
// passes because the heartbeat is written as the old page unloads and compared with the moment
// the new navigation started (not when the JavaScript finally ran).
//
// Open portal tabs share the session over a BroadcastChannel: a new tab asks the others for it,
// and sign-ins, token refreshes and sign-outs in one tab are copied into the rest (so two tabs
// never refresh with the same rotated refresh token). User activity is shared the same way so
// the 15-minute inactivity limit counts activity in any tab.
//
// Customers keep the previous behaviour: once their profile shows they are a customer the
// session is also kept in localStorage ("remembered on this device"). PKCE code verifiers stay
// in localStorage too, because email links (confirmation, password reset) open in a new tab.
//
// This file has no browser or app imports so it can be unit-tested with fakes; tabSession.js
// creates the real instance.

export const IDLE_TIMEOUT_MS = 15 * 60_000
export const IDLE_WARNING_MS = 60_000
export const CLOSED_TAB_GRACE_MS = 15_000
export const HEARTBEAT_MS = 5_000
const PEER_TIMEOUT_MS = 250
const ACTIVITY_WRITE_MS = 1_000
const ACTIVITY_BROADCAST_MS = 5_000

const PREFIX = 'sc-session'
export const ALIVE_KEY = `${PREFIX}:alive` // sessionStorage: last moment this tab was open
export const ACTIVITY_KEY = `${PREFIX}:activity` // sessionStorage: last user activity
export const NOTICE_KEY = `${PREFIX}:notice` // sessionStorage: why the user was signed out
export const REMEMBER_KEY = `${PREFIX}:remember` // localStorage: '1' while a customer is signed in

export const isVerifierKey = (key) => key.includes('code-verifier')

const safe = (fn, fallback = null) => {
  try {
    return fn()
  } catch {
    return fallback
  }
}

const parse = (raw) => safe(() => (typeof raw === 'string' ? JSON.parse(raw) : raw))
const userIdOf = (raw) => parse(raw)?.user?.id ?? null
const expiresAtOf = (raw) => Number(parse(raw)?.expires_at) || 0

/**
 * Why a tab-scoped session found when the page loads must be discarded, or null to keep it.
 * `navigationStart` is when this page's navigation began (performance.timeOrigin), `now` the
 * current time, `alive` the tab's last heartbeat and `activity` its last user activity.
 */
export function staleReason({ navigationStart, now, alive, activity }) {
  if (!alive || navigationStart - alive > CLOSED_TAB_GRACE_MS) return 'closed'
  if (activity && now - activity >= IDLE_TIMEOUT_MS) return 'idle'
  return null
}

export function createSessionStore({
  storageKey,
  tabStore, // sessionStorage
  deviceStore, // localStorage
  Channel = null, // BroadcastChannel
  now = Date.now,
  navigationStart = now(),
  revokeSession = () => {},
  peerTimeoutMs = PEER_TIMEOUT_MS,
}) {
  const get = (store, key) => safe(() => store?.getItem(key) ?? null)
  const set = (store, key, value) => safe(() => store?.setItem(key, value))
  const del = (store, key) => safe(() => store?.removeItem(key))

  const remembered = () => get(deviceStore, REMEMBER_KEY) === '1'
  const activityListeners = new Set()
  // True while the current session was read from localStorage without a tab copy: a customer's
  // remembered session, or a staff session saved before sessions became tab-scoped.
  let fromDevice = false
  let peerRequest = null
  let peerSettled = false
  let lastActivityWrite = 0
  let lastActivityBroadcast = 0

  const markAlive = () => set(tabStore, ALIVE_KEY, String(now()))
  const lastActivity = () => Number(get(tabStore, ACTIVITY_KEY)) || null
  const notifyActivity = () => activityListeners.forEach((listener) => safe(listener))

  // 1. Discard a tab session that outlived its tab, before Supabase reads it.
  const initial = get(tabStore, storageKey)
  if (initial) {
    const reason = staleReason({
      navigationStart,
      now: now(),
      alive: Number(get(tabStore, ALIVE_KEY)) || 0,
      activity: lastActivity() || 0,
    })
    if (reason) {
      const deviceCopy = get(deviceStore, storageKey)
      const rememberedCopy = deviceCopy && userIdOf(deviceCopy) === userIdOf(initial)
      del(tabStore, storageKey)
      del(tabStore, ACTIVITY_KEY)
      // A customer's remembered copy is the same session (perhaps refreshed since): keep it, and
      // don't revoke it.
      if (!rememberedCopy) {
        revokeSession(parse(initial))
        set(tabStore, NOTICE_KEY, reason)
      }
    }
  }
  markAlive()

  // 2. Cross-tab coordination.
  const tabs = Channel ? safe(() => new Channel(`${storageKey}:tabs`)) : null
  const post = (message) => safe(() => tabs?.postMessage(message))

  tabs?.addEventListener('message', ({ data }) => {
    if (!data || typeof data !== 'object') return
    if (data.type === 'who-has-session') {
      const value = get(tabStore, storageKey)
      const activity = lastActivity()
      if (!value || (activity && now() - activity >= IDLE_TIMEOUT_MS)) return
      post({ type: 'session', id: data.id, value, activity })
    } else if (data.type === 'activity') {
      const at = Number(data.at)
      if (at && at > (lastActivity() || 0) && at <= now() + 60_000) {
        set(tabStore, ACTIVITY_KEY, String(at))
        notifyActivity()
      }
    } else if (data.type === 'signed-out-idle') {
      set(tabStore, NOTICE_KEY, 'idle')
    }
  })

  function askPeers() {
    return new Promise((resolve) => {
      if (!tabs) return resolve(null)
      const id = `${now()}-${Math.random().toString(36).slice(2)}`
      let timer = null
      const finish = (result) => {
        clearTimeout(timer)
        tabs.removeEventListener('message', onReply)
        resolve(result)
      }
      const onReply = ({ data }) => {
        if (data?.type === 'session' && data.id === id && typeof data.value === 'string') finish(data)
      }
      tabs.addEventListener('message', onReply)
      timer = setTimeout(() => finish(null), peerTimeoutMs)
      post({ type: 'who-has-session', id })
    })
  }

  // Supabase announces sign-ins, refreshes and sign-outs to other tabs on a channel named after
  // the storage key but only notifies listeners there; copy the session into this tab's storage
  // so what this tab sends to the API matches what it shows.
  const authEvents = Channel ? safe(() => new Channel(storageKey)) : null
  authEvents?.addEventListener('message', ({ data }) => {
    if (!data || typeof data !== 'object') return
    if (data.event === 'SIGNED_OUT') {
      del(tabStore, storageKey)
      del(tabStore, ACTIVITY_KEY)
      fromDevice = false
      return
    }
    if (!data.session || !['SIGNED_IN', 'TOKEN_REFRESHED', 'USER_UPDATED'].includes(data.event)) return
    const incoming = JSON.stringify(data.session)
    const current = get(tabStore, storageKey) ?? (fromDevice ? get(deviceStore, storageKey) : null)
    const otherUser = !current || userIdOf(current) !== userIdOf(incoming)
    if (otherUser || expiresAtOf(incoming) >= expiresAtOf(current)) {
      set(tabStore, storageKey, incoming)
      if (otherUser) {
        fromDevice = false
        if (!lastActivity()) set(tabStore, ACTIVITY_KEY, String(now()))
      }
    }
  })

  // 3. The storage adapter handed to supabase-js.
  const storage = {
    getItem(key) {
      if (isVerifierKey(key)) return get(deviceStore, key)
      if (key !== storageKey) return get(tabStore, key)
      const own = get(tabStore, key)
      if (own) return own
      const device = get(deviceStore, key)
      if (device) {
        fromDevice = true
        return device
      }
      // Nothing here: another open tab may have the session (a portal link opened in a new tab).
      if (peerSettled) return null
      peerRequest ??= askPeers().then((reply) => {
        peerSettled = true
        if (reply && !get(tabStore, key)) {
          set(tabStore, key, reply.value)
          if (Number(reply.activity)) set(tabStore, ACTIVITY_KEY, String(reply.activity))
        }
        return get(tabStore, key)
      })
      return peerRequest
    },
    setItem(key, value) {
      if (isVerifierKey(key)) return set(deviceStore, key, value)
      set(tabStore, key, value)
      if (key === storageKey) {
        markAlive()
        if (!remembered()) return
        // Remember only the customer who was remembered; anyone else waits for their profile.
        const device = get(deviceStore, key)
        if (!device || userIdOf(device) === userIdOf(value)) set(deviceStore, key, value)
        else {
          del(deviceStore, REMEMBER_KEY)
          del(deviceStore, key)
        }
      }
    },
    removeItem(key) {
      if (isVerifierKey(key)) return del(deviceStore, key)
      del(tabStore, key)
      if (key === storageKey) {
        del(deviceStore, key)
        del(tabStore, ACTIVITY_KEY)
        fromDevice = false
      }
    },
  }

  return {
    storage,
    markAlive,
    lastActivity,

    /** Before a password sign-in: nothing from a previous account stays on the device. */
    beginSignIn() {
      del(deviceStore, REMEMBER_KEY)
      del(deviceStore, storageKey)
      del(tabStore, NOTICE_KEY)
      set(tabStore, ACTIVITY_KEY, String(now()))
      fromDevice = false
    },

    /** Customers: also keep the session in localStorage (survives closing the browser, as before). */
    rememberOnDevice() {
      set(deviceStore, REMEMBER_KEY, '1')
      const value = get(tabStore, storageKey)
      if (value) set(deviceStore, storageKey, value)
    },

    /**
     * Staff: keep the session in this browser tab only. Returns true when the session was loaded
     * from localStorage (saved before sessions became tab-scoped): the caller must end it.
     */
    keepToThisTab() {
      del(deviceStore, REMEMBER_KEY)
      del(deviceStore, storageKey)
      return fromDevice
    },

    /** The session was read from localStorage, not from this tab. */
    loadedFromDevice: () => fromDevice,

    /** Counts as user activity here and (at most every few seconds) in the other tabs. */
    recordActivity({ force = false } = {}) {
      const at = now()
      if (!force && at - lastActivityWrite < ACTIVITY_WRITE_MS) return
      lastActivityWrite = at
      set(tabStore, ACTIVITY_KEY, String(at))
      if (force || at - lastActivityBroadcast >= ACTIVITY_BROADCAST_MS) {
        lastActivityBroadcast = at
        post({ type: 'activity', at })
      }
      notifyActivity()
    },

    onActivity(listener) {
      activityListeners.add(listener)
      return () => activityListeners.delete(listener)
    },

    /** Tell every tab the session ended for inactivity (for the message on the sign-in page). */
    announceIdleSignOut() {
      set(tabStore, NOTICE_KEY, 'idle')
      post({ type: 'signed-out-idle' })
    },

    setNotice: (reason) => set(tabStore, NOTICE_KEY, reason),
    peekNotice: () => get(tabStore, NOTICE_KEY),
    clearNotice: () => del(tabStore, NOTICE_KEY),

    close() {
      safe(() => tabs?.close())
      safe(() => authEvents?.close())
    },
  }
}
