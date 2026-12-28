import { cn } from '@/utils/cn.js'

const tones = {
  neutral: 'bg-ivory-100 text-ink-700 border-ivory-200',
  maroon: 'bg-maroon-50 text-maroon-700 border-maroon-100',
  success: 'bg-success-50 text-success-700 border-success-100',
  danger: 'bg-danger-50 text-danger-700 border-danger-500/20',
  gold: 'bg-gold-50 text-gold-700 border-gold-300',
}

export default function Badge({ tone = 'neutral', className, children }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}
