import { notificationMeta } from '@/constants/notifications.js'
import { cn } from '@/utils/cn.js'

const tones = {
  forest: 'bg-forest-50 text-forest-700',
  gold: 'bg-gold-300/30 text-gold-600',
  burgundy: 'bg-burgundy-50 text-burgundy-700',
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
