import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { useAuth } from '@/auth/AuthContext.js'
import {
  countUnread,
  deleteNotification,
  listNotifications,
  markAllRead as markAllReadRequest,
  markRead as markReadRequest,
  markUnread as markUnreadRequest,
  safeInternalLink,
  subscribeToNotifications,
} from '@/services/notificationService.js'
import { NotificationsContext } from './NotificationsContext.js'
import { NO_OLDER, PAGE_SIZE, findNotification, mapLists, mergeNotifications, patchNotification } from './notificationLists.js'

const FOCUS_REFRESH_MS = 30_000
const EMPTY = { userId: null, recent: [], older: NO_OLDER, unread: 0, error: null }

/**
 * Loads the user's latest notifications and unread count, and keeps them current:
 * Supabase Realtime pushes new and updated rows, and the list is refreshed when the
 * tab regains focus (in case the live connection dropped). Mounted once per layout.
 *
 * It also holds whether the notification panel is open. The panel opens by itself after
 * a sign-in; opening it never marks anything as read.
 */
export default function NotificationsProvider({ children }) {
  const { user, justSignedIn, clearJustSignedIn } = useAuth()
  const userId = user?.id
  const navigate = useNavigate()
  const [state, setState] = useState(EMPTY)
  const [opened, setOpened] = useState(false)
  const panelOpen = opened || justSignedIn
  const panelOpenRef = useRef(panelOpen)
  const lastLoad = useRef(0)

  useEffect(() => {
    panelOpenRef.current = panelOpen
  }, [panelOpen])

  const refresh = useCallback(async () => {
    if (!userId) return
    lastLoad.current = Date.now()
    const own = (prev) => (prev.userId === userId ? prev : { ...EMPTY, userId })
    try {
      const [recent, unread] = await Promise.all([listNotifications({ limit: PAGE_SIZE }), countUnread()])
      setState((prev) => ({ ...own(prev), recent, unread, error: null }))
    } catch (error) {
      setState((prev) => ({ ...own(prev), error }))
    }
  }, [userId])

  useEffect(() => {
    if (!userId) return undefined
    refresh()

    const unsubscribe = subscribeToNotifications(userId, {
      // Anything created between the first load and the feed going live.
      onReady: refresh,
      onInsert: (row) => {
        setState((prev) =>
          findNotification(prev, row.id)
            ? prev
            : { ...prev, recent: [row, ...prev.recent].slice(0, PAGE_SIZE), unread: prev.unread + (row.read_at ? 0 : 1) },
        )
        // The open panel already shows it at the top (and would cover the toast).
        if (panelOpenRef.current) return
        const link = safeInternalLink(row.link)
        toast(row.title, {
          description: row.body ?? undefined,
          action: link ? { label: 'View', onClick: () => navigate(link) } : undefined,
        })
      },
      onUpdate: (row) => setState((prev) => patchNotification(prev, row.id, row)),
    })

    const onFocus = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastLoad.current > FOCUS_REFRESH_MS) refresh()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      unsubscribe()
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [userId, refresh, navigate])

  /** Shows a change at once, saves it, then re-syncs with the database either way. */
  const save = useCallback(
    async (optimistic, request) => {
      setState(optimistic)
      try {
        await request()
      } catch (error) {
        // Drop older pages that now show an unsaved change; refresh() restores the rest.
        setState((prev) => ({ ...prev, older: NO_OLDER }))
        throw error
      } finally {
        refresh()
      }
    },
    [refresh],
  )

  const markRead = useCallback(
    (id) => save((prev) => patchNotification(prev, id, { read_at: new Date().toISOString() }), () => markReadRequest(id)),
    [save],
  )

  const markUnread = useCallback(
    (id) => save((prev) => patchNotification(prev, id, { read_at: null }), () => markUnreadRequest(id)),
    [save],
  )

  const markAllRead = useCallback(() => {
    const now = new Date().toISOString()
    return save(
      (prev) => ({ ...mapLists(prev, (list) => list.map((n) => (n.read_at ? n : { ...n, read_at: now }))), unread: 0 }),
      markAllReadRequest,
    )
  }, [save])

  const remove = useCallback(
    (id) =>
      save(
        (prev) => {
          const target = findNotification(prev, id)
          return {
            ...mapLists(prev, (list) => list.filter((n) => n.id !== id)),
            unread: Math.max(0, prev.unread - (target && !target.read_at ? 1 : 0)),
          }
        },
        () => deleteNotification(id),
      ),
    [save],
  )

  const loadOlder = useCallback(
    async (filter) => {
      const last = mergeNotifications(state.recent, state.older[filter].items).at(-1)
      if (!last) return
      const page = await listNotifications({ unreadOnly: filter === 'unread', limit: PAGE_SIZE, before: last })
      setState((prev) => {
        if (prev.userId !== userId) return prev
        // Keep a copy of `recent` too: new arrivals push rows out of it, which would leave a gap.
        const items = mergeNotifications(prev.recent, prev.older[filter].items, page)
        return { ...prev, older: { ...prev.older, [filter]: { items, done: page.length < PAGE_SIZE } } }
      })
    },
    [state.recent, state.older, userId],
  )

  const openPanel = useCallback(() => {
    setOpened(true)
    refresh()
  }, [refresh])

  const closePanel = useCallback(() => {
    setOpened(false)
    clearJustSignedIn()
  }, [clearJustSignedIn])

  const current = state.userId === userId
  const value = useMemo(() => {
    const { recent, older, unread, error } = current ? state : EMPTY
    return {
      recent,
      older,
      unread,
      loading: !current,
      error,
      markRead,
      markUnread,
      markAllRead,
      remove,
      refresh,
      loadOlder,
      panelOpen,
      openPanel,
      closePanel,
    }
  }, [current, state, markRead, markUnread, markAllRead, remove, refresh, loadOlder, panelOpen, openPanel, closePanel])

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>
}
