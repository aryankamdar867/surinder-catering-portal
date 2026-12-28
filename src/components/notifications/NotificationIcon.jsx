import { notificationMeta } from '@/constants/notifications.js'
import { cn } from '@/utils/cn.js'

const tones = {
  maroon: 'bg-maroon-50 text-maroon-700',
  success: 'bg-success-50 text-success-700',
  gold: 'bg-gold-100 text-gold-700',
  danger: 'bg-danger-50 text-danger-700',
  neutral: 'bg-ivory-100 text-ink-500',
}

export default function NotificationIcon({ type, className }) {
  const { icon: Icon, tone } = notificationMeta(type)
  return (
    <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl', tones[tone], className)}>
      <Icon className="size-[45%]" aria-hidden="true" />
    </span>
  )
}
