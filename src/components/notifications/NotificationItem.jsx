import { safeInternalLink } from '@/services/notificationService.js'
import { cn } from '@/utils/cn.js'
import { formatDate, formatRelativeTime } from '@/utils/format.js'
import NotificationIcon from './NotificationIcon.jsx'

/**
 * Compact notification row for the dashboards (see NotificationCard for the full one).
 * Clicking it calls `onOpen(notification, link)`; `link` is null unless the stored link
 * is a path inside this app.
 */
export default function NotificationItem({ notification: n, onOpen }) {
  const unread = !n.read_at

  return (
    <div className={cn('relative flex gap-3 px-4 py-3.5 transition', unread ? 'bg-gold-300/10' : 'bg-transparent', 'hover:bg-ivory-100/70')}>
      <NotificationIcon type={n.type} />
      <button
        type="button"
        onClick={() => onOpen(n, safeInternalLink(n.link))}
        className="min-w-0 flex-1 text-left after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-forest-600"
      >
        <span className={cn('block text-sm text-ink-900', unread ? 'font-semibold' : 'font-medium')}>
          {unread && <span className="sr-only">Unread: </span>}
          {n.title}
        </span>
        {n.body && <span className="mt-0.5 line-clamp-2 text-sm text-ink-500">{n.body}</span>}
        <time dateTime={n.created_at} title={formatDate(n.created_at)} className="mt-1 block text-xs text-ink-400">
          {formatRelativeTime(n.created_at)}
        </time>
      </button>
      {unread && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-burgundy-600" aria-hidden="true" />}
    </div>
  )
}
