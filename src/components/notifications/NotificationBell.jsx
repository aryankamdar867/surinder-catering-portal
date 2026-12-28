import { Bell } from 'lucide-react'
import { useNotifications } from '@/notifications/NotificationsContext.js'
import { cn } from '@/utils/cn.js'

/**
 * Bell with an unread badge. Opens the notification panel (<NotificationPanel>, rendered
 * once by the layout). `tone` "dark" is for the deep-maroon team header and sidebar.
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
        tone === 'dark' ? 'text-ivory-50 hover:bg-white/10' : 'text-ink-700 hover:bg-ivory-100 hover:text-maroon-800',
      )}
    >
      <Bell className="size-5" aria-hidden="true" />
      {unread > 0 && (
        <span
          className={cn(
            'absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[0.65rem] font-bold ring-2',
            tone === 'dark' ? 'bg-gold-500 text-maroon-900 ring-maroon-800' : 'bg-maroon-800 text-ivory-50 ring-ivory-50',
          )}
          aria-hidden="true"
        >
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </button>
  )
}
