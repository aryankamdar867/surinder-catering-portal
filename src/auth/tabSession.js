import { HEARTBEAT_MS, createSessionStore } from './sessionStore.js'

// The browser's session store (see sessionStore.js). Created before the Supabase client so a
// session left over from a closed tab is gone before Supabase reads it.

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const apiKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

/** supabase-js's default key (sb-<project ref>-auth-token), kept so the e2e helpers still match. */
export const AUTH_STORAGE_KEY = supabaseUrl ? `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token` : 'sb-auth-token'

const storageOf = (name) => {
  try {
    return window[name]
  } catch {
    return null
  }
}

/** Ends a discarded session on the server too, while its access token is still valid. */
function revokeSession(session) {
  if (!supabaseUrl || !session?.access_token || (Number(session.expires_at) || 0) * 1000 <= Date.now()) return
  fetch(`${supabaseUrl}/auth/v1/logout?scope=local`, {
    method: 'POST',
    keepalive: true,
    headers: { apikey: apiKey, authorization: `Bearer ${session.access_token}` },
  }).catch(() => {})
}

export const tabSession = createSessionStore({
  storageKey: AUTH_STORAGE_KEY,
  tabStore: storageOf('sessionStorage'),
  deviceStore: storageOf('localStorage'),
  Channel: typeof BroadcastChannel === 'function' ? BroadcastChannel : null,
  navigationStart: Math.round(performance.timeOrigin || Date.now()),
  revokeSession,
})

// Heartbeat: proves to the next page load in this tab that the tab never closed (a refresh
// writes it on the way out; a restored tab finds an old one).
setInterval(tabSession.markAlive, HEARTBEAT_MS)
window.addEventListener('pagehide', tabSession.markAlive)
window.addEventListener('pageshow', tabSession.markAlive)
document.addEventListener('visibilitychange', tabSession.markAlive)
document.addEventListener('freeze', tabSession.markAlive)
