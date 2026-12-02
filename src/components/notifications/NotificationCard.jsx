import { ArrowRight, Check, MailOpen, Trash2 } from 'lucide-react'
import Button from '@/components/ui/Button.jsx'
import { notificationActionLabel } from '@/constants/notifications.js'
import { safeInternalLink } from '@/services/notificationService.js'
import { cn } from '@/utils/cn.js'
import { formatDate, formatDateTime, formatRelativeTime } from '@/utils/format.js'
import NotificationIcon from './NotificationIcon.jsx'

/**
 * One notification in full: title, whole message, date and time, its link and a
 * read/unread control. `onDelete` is optional.
 */
export default function NotificationCard({ notification: n, onFollow, onToggleRead, onDelete }) {
  const unread = !n.read_at
  const link = safeInternalLink(n.link)
  const relative = formatRelativeTime(n.created_at)
  const ToggleIcon = unread ? Check : MailOpen

  return (
    <article
      data-unread={unread}
      className={cn(
        'relative flex gap-3.5 overflow-hidden rounded-2xl border p-4 transition-colors sm:gap-5 sm:p-6',
        unread ? 'border-gold-500/40 bg-gold-300/20 shadow-card' : 'border-ivory-200 bg-white',
      )}
    >
      {unread && <span className="absolute inset-y-0 left-0 w-1 bg-burgundy-600" aria-hidden="true" />}
      <NotificationIcon type={n.type} className="size-10 sm:size-12" />

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <h3
            className={cn(
              'min-w-0 font-sans text-base leading-snug tracking-normal wrap-anywhere text-ink-900 sm:text-lg',
              unread ? 'font-bold' : 'font-semibold',
            )}
          >
            {n.title}
          </h3>
          {unread && (
            <span className="mt-0.5 shrink-0 rounded-full bg-burgundy-600 px-2.5 py-0.5 text-xs font-semibold text-ivory-50">Unread</span>
          )}
        </div>

        <p className="mt-1 text-xs text-ink-500 sm:text-sm">
          <time dateTime={n.created_at}>{formatDateTime(n.created_at)}</time>
          {relative !== formatDate(n.created_at) && <span> · {relative}</span>}
        </p>

        {n.body && <p className="mt-3 whitespace-pre-line text-sm leading-relaxed wrap-anywhere text-ink-700 sm:text-base">{n.body}</p>}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {link && (
            <Button size="sm" onClick={() => onFollow(n, link)}>
              {notificationActionLabel(link)}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => onToggleRead(n)}>
            <ToggleIcon className="size-4" aria-hidden="true" />
            {unread ? 'Mark as read' : 'Mark as unread'}
            <span className="sr-only">: {n.title}</span>
          </Button>
          {onDelete && (
            <Button variant="ghost" size="sm" onClick={() => onDelete(n)} className="text-ink-500 hover:bg-burgundy-50 hover:text-burgundy-700">
              <Trash2 className="size-4" aria-hidden="true" />
              Delete
              <span className="sr-only">: {n.title}</span>
            </Button>
          )}
        </div>
      </div>
    </article>
  )
}
