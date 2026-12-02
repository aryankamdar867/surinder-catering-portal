// Pure helpers for the notification lists held by <NotificationsProvider>.

export const PAGE_SIZE = 20

export const NO_OLDER = { all: { items: [], done: false }, unread: { items: [], done: false } }

// Same order as the database: created_at, then id, both descending. Timestamps are compared
// as text when they fall in the same millisecond (the database keeps microseconds).
function newestFirst(a, b) {
  const diff = Date.parse(b.created_at) - Date.parse(a.created_at)
  if (diff) return diff
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? 1 : -1
  return a.id < b.id ? 1 : -1
}

/** Joins lists without duplicates, newest first. Earlier lists win over later ones. */
export function mergeNotifications(...lists) {
  const byId = new Map()
  for (const n of lists.flat()) if (!byId.has(n.id)) byId.set(n.id, n)
  return [...byId.values()].sort(newestFirst)
}

export const findNotification = (state, id) =>
  [...state.recent, ...state.older.all.items, ...state.older.unread.items].find((n) => n.id === id)

/** Applies `fn` to every loaded list, so the panel, page and dashboard always agree. */
export function mapLists(state, fn) {
  const { all, unread } = state.older
  return {
    ...state,
    recent: fn(state.recent),
    older: { all: { ...all, items: fn(all.items) }, unread: { ...unread, items: fn(unread.items) } },
  }
}

/** Updates one notification everywhere and keeps the unread count in step. */
export function patchNotification(state, id, changes) {
  const old = findNotification(state, id)
  if (!old) return state
  const next = { ...old, ...changes }
  const delta = Number(!next.read_at) - Number(!old.read_at)
  return {
    ...mapLists(state, (list) => list.map((n) => (n.id === id ? { ...n, ...changes } : n))),
    unread: Math.max(0, state.unread + delta),
  }
}
