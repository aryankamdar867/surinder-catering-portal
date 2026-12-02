import { createContext, useContext } from 'react'

export const NotificationsContext = createContext(null)

/**
 * The signed-in user's notifications, kept live by <NotificationsProvider>:
 *   recent       – newest notifications (up to 20), or [] while loading
 *   older        – { all, unread }: { items, done } loaded with loadOlder(filter)
 *   unread       – number of unread notifications
 *   loading      – true until the first load finishes
 *   error        – last load error, if any
 *   markRead(id), markUnread(id), markAllRead(), remove(id), refresh(), loadOlder(filter)
 *   panelOpen, openPanel(), closePanel() – the large notification panel
 *
 * Lists with filters and paging should use useNotificationList() instead of `recent`/`older`.
 */
export function useNotifications() {
  const context = useContext(NotificationsContext)
  if (!context) throw new Error('useNotifications must be used inside <NotificationsProvider>')
  return context
}
