import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getErrorMessage } from '@/utils/errors.js'
import { useNotifications } from './NotificationsContext.js'
import { PAGE_SIZE, mergeNotifications } from './notificationLists.js'

/**
 * A filterable, paged notification list with its actions, shared by the notification
 * panel and the notifications page. `onError(message)` is called when an action fails
 * (and with null when a new one starts).
 */
export function useNotificationList({ onError }) {
  const { recent, older, unread, loading, error, markRead, markUnread, markAllRead, remove, refresh, loadOlder } = useNotifications()
  const [filter, setFilter] = useState('all') // 'all' | 'unread'
  const [loadingMore, setLoadingMore] = useState(false)
  const navigate = useNavigate()

  const loaded = mergeNotifications(recent, older[filter].items)
  const items = filter === 'unread' ? loaded.filter((n) => !n.read_at) : loaded
  const hasMore = !older[filter].done && (filter === 'unread' ? unread > items.length : recent.length >= PAGE_SIZE)

  async function attempt(action) {
    onError(null)
    try {
      await action()
    } catch (err) {
      onError(getErrorMessage(err))
    }
  }

  return {
    items,
    unread,
    loading,
    error,
    refresh,
    filter,
    setFilter,
    hasMore,
    loadingMore,
    loadMore: async () => {
      setLoadingMore(true)
      await attempt(() => loadOlder(filter))
      setLoadingMore(false)
    },
    toggleRead: (n) => attempt(() => (n.read_at ? markUnread(n.id) : markRead(n.id))),
    markAll: () => attempt(markAllRead),
    remove: (n) => attempt(() => remove(n.id)),
    /** Follows a notification's link, which also marks it as read. */
    follow: (n, link) => {
      if (!n.read_at) attempt(() => markRead(n.id))
      navigate(link)
    },
  }
}
