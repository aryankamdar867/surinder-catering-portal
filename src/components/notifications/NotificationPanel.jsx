import { useEffect, useId, useRef, useState } from 'react'
import { BellOff, CheckCheck, History, Loader2, X } from 'lucide-react'
import { useAuth } from '@/auth/AuthContext.js'
import Alert from '@/components/feedback/Alert.jsx'
import EmptyState from '@/components/feedback/EmptyState.jsx'
import Button from '@/components/ui/Button.jsx'
import { FilterChip } from '@/components/ui/FilterChips.jsx'
import { useNotifications } from '@/notifications/NotificationsContext.js'
import { useNotificationList } from '@/notifications/useNotificationList.js'
import { getErrorMessage } from '@/utils/errors.js'
import NotificationCard from './NotificationCard.jsx'

/**
 * The large notification panel: full screen on phones, a wide dialog on larger screens.
 * It opens after sign-in and from the bell. Render it once per layout, inside
 * <NotificationsProvider>. `allPath` is the full notifications page for this area.
 */
export default function NotificationPanel({ allPath }) {
  const { panelOpen, closePanel } = useNotifications()
  // Unmounting on close resets the filter and scroll position for the next opening.
  return panelOpen ? <PanelDialog allPath={allPath} onClose={closePanel} /> : null
}

function PanelDialog({ allPath, onClose }) {
  const { justSignedIn, profile } = useAuth()
  const dialogRef = useRef(null)
  const titleRef = useRef(null)
  const titleId = useId()
  // Errors are shown inside the panel: toasts would be hidden behind a modal dialog.
  const [actionError, setActionError] = useState(null)
  const list = useNotificationList({ onError: setActionError })
  const { items, unread, loading, error, filter, setFilter } = list
  const firstName = profile?.full_name?.trim().split(/\s+/)[0]

  useEffect(() => {
    const dialog = dialogRef.current
    const returnTo = document.activeElement
    dialog.showModal()
    titleRef.current.focus() // start at the heading, not on a button
    return () => {
      dialog.close()
      if (returnTo?.isConnected) returnTo.focus()
    }
  }, [])

  const follow = (n, link) => {
    onClose()
    list.follow(n, link)
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      data-lock-scroll
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => event.target === dialogRef.current && onClose()}
      className="m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-ivory-50 p-0 text-ink-900 backdrop:bg-maroon-900/55 open:flex open:flex-col sm:m-auto sm:h-[min(54rem,calc(100dvh-3rem))] sm:w-[min(58rem,calc(100%-3rem))] sm:rounded-3xl sm:shadow-2xl"
    >
      <header className="flex shrink-0 items-start justify-between gap-4 border-b-2 border-gold-500/60 bg-maroon-800 px-5 py-5 text-ivory-50 sm:px-8 sm:py-7">
        <div className="min-w-0">
          {justSignedIn && (
            <p className="mb-1 truncate text-xs font-semibold uppercase tracking-[0.2em] text-gold-300">
              Welcome back{firstName ? `, ${firstName}` : ''}
            </p>
          )}
          <h2 id={titleId} ref={titleRef} tabIndex={-1} className="text-3xl font-semibold outline-none sm:text-4xl">
            Notifications
          </h2>
          <p role="status" className="mt-1 text-sm text-ivory-200/80">
            {loading ? 'Loading your updates…' : error ? 'Updates unavailable' : unread ? `${unread} unread` : "You're all caught up"}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close notifications"
          className="grid size-11 shrink-0 place-items-center rounded-full bg-white/10 transition hover:bg-white/20 focus-visible:outline-gold-300"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </header>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-ivory-200 px-4 py-3 sm:px-8">
        <div role="group" aria-label="Show" className="flex gap-2">
          <FilterChip active={filter === 'all'} onClick={() => setFilter('all')}>
            All
          </FilterChip>
          <FilterChip active={filter === 'unread'} onClick={() => setFilter('unread')}>
            Unread{unread > 0 ? ` (${unread})` : ''}
          </FilterChip>
        </div>
        <Button variant="ghost" size="sm" onClick={list.markAll} disabled={unread === 0}>
          <CheckCheck className="size-4" aria-hidden="true" />
          Mark all as read
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-8 sm:py-6">
        {actionError && (
          <Alert tone="error" className="mb-4">
            {actionError}
          </Alert>
        )}
        {error && (
          <Alert tone="error" className="mb-4" title="Couldn't load notifications">
            {getErrorMessage(error)}{' '}
            <button type="button" className="font-semibold underline" onClick={list.refresh}>
              Try again
            </button>
          </Alert>
        )}

        {loading ? (
          <div className="grid h-full min-h-40 place-items-center text-ink-400">
            <Loader2 className="size-7 animate-spin" aria-hidden="true" />
          </div>
        ) : items.length > 0 ? (
          <ul className="space-y-3 sm:space-y-4">
            {items.map((n) => (
              <li key={n.id}>
                <NotificationCard notification={n} onFollow={follow} onToggleRead={list.toggleRead} />
              </li>
            ))}
          </ul>
        ) : (
          !error &&
          !list.hasMore && (
            <EmptyState
              icon={BellOff}
              title={filter === 'unread' ? "You're all caught up" : 'No notifications yet'}
              message={filter === 'unread' ? 'There are no unread notifications.' : 'Updates about enquiries and quotations will appear here.'}
            />
          )
        )}

        {!loading && list.hasMore && (
          <div className="mt-5 flex justify-center">
            <Button variant="secondary" onClick={list.loadMore} loading={list.loadingMore}>
              Load older notifications
            </Button>
          </div>
        )}
      </div>

      <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-ivory-200 bg-ivory-50 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8 sm:py-4">
        <Button to={allPath} variant="ghost" size="sm" onClick={onClose}>
          <History className="size-4" aria-hidden="true" />
          Notification history
        </Button>
        <Button onClick={onClose}>Close</Button>
      </footer>
    </dialog>
  )
}
