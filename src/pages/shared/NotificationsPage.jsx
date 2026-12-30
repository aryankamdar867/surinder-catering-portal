import { useLocation } from 'react-router-dom'
import { BellOff, CheckCheck } from 'lucide-react'
import { toast } from 'sonner'
import Alert from '@/components/feedback/Alert.jsx'
import EmptyState from '@/components/feedback/EmptyState.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import NotificationCard from '@/components/notifications/NotificationCard.jsx'
import Button from '@/components/ui/Button.jsx'
import { FilterChip } from '@/components/ui/FilterChips.jsx'
import PageHeader from '@/components/ui/PageHeader.jsx'
import { useNotificationList } from '@/notifications/useNotificationList.js'
import { getErrorMessage } from '@/utils/errors.js'

const onError = (message) => message && toast.error(message)

/**
 * Full notification history for the signed-in user (customer and owner areas share it).
 * The first page comes from the live provider; older pages are fetched on demand.
 */
export default function NotificationsPage() {
  const list = useNotificationList({ onError })
  const { items, unread, loading, error, filter, setFilter } = list
  // The owner gets a denser list; customers and salespeople keep the larger cards.
  const compact = useLocation().pathname.startsWith('/admin')

  if (loading) return <PageLoader label="Loading notifications…" />

  return (
    <>
      <PageHeader
        eyebrow="Updates"
        title="Notifications"
        description="Enquiry updates, quotations and replies, newest first."
        actions={
          unread > 0 && (
            <Button variant="secondary" size="sm" onClick={list.markAll}>
              <CheckCheck className="size-4" aria-hidden="true" />
              Mark all as read
            </Button>
          )
        }
      />

      <div role="group" aria-label="Show" className="mb-5 flex flex-wrap gap-2">
        <FilterChip active={filter === 'all'} onClick={() => setFilter('all')}>
          All
        </FilterChip>
        <FilterChip active={filter === 'unread'} onClick={() => setFilter('unread')}>
          Unread{unread > 0 ? ` (${unread})` : ''}
        </FilterChip>
      </div>

      {error && (
        <Alert tone="error" className="mb-5" title="Couldn't load notifications">
          {getErrorMessage(error)}{' '}
          <button type="button" className="font-semibold underline" onClick={list.refresh}>
            Try again
          </button>
        </Alert>
      )}

      {items.length > 0 ? (
        <ul className={compact ? 'space-y-2' : 'space-y-3 sm:space-y-4'}>
          {items.map((n) => (
            <li key={n.id}>
              <NotificationCard notification={n} compact={compact} onFollow={list.follow} onToggleRead={list.toggleRead} onDelete={list.remove} />
            </li>
          ))}
        </ul>
      ) : (
        !error &&
        !list.hasMore && (
          <EmptyState
            icon={BellOff}
            title={filter === 'unread' ? "You're all caught up" : 'No notifications yet'}
            message={
              filter === 'unread'
                ? 'There are no unread notifications.'
                : "We'll let you know here when there's news about your enquiries and quotations."
            }
          />
        )
      )}

      {list.hasMore && (
        <div className="mt-5 flex justify-center">
          <Button variant="secondary" onClick={list.loadMore} loading={list.loadingMore}>
            Load older notifications
          </Button>
        </div>
      )}
    </>
  )
}
