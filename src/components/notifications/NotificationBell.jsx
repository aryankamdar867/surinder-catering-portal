import { Bell } from 'lucide-react'
import { useNotifications } from '@/notifications/NotificationsContext.js'
import { cn } from '@/utils/cn.js'

/**
 * Bell with an unread badge. Opens the notification panel (<NotificationPanel>, rendered
 * once by the layout). `tone` "dark" is for the forest-green owner header and sidebar.
 */
export default function NotificationBell({ tone = 'light' }) {
  const { unread, panelOpen, openPanel } = useNotifications()

  return (
    <button
      type="button"
      onClick={openPanel}
      aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
      aria-haspopup="dialog"
      aria-expanded={panelOpen}
      className={cn(
        'relative grid size-10 shrink-0 place-items-center rounded-xl transition pointer-coarse:size-11',
        tone === 'dark' ? 'text-ivory-50 hover:bg-white/10' : 'text-ink-700 hover:bg-ivory-100 hover:text-forest-800',
      )}
    >
      <Bell className="size-5" aria-hidden="true" />
      {unread > 0 && (
        <span
          className={cn(
            'absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-burgundy-600 px-1 text-[0.65rem] font-bold text-ivory-50 ring-2',
            tone === 'dark' ? 'ring-forest-900' : 'ring-ivory-50',
          )}
          aria-hidden="true"
        >
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </button>
  )
}
