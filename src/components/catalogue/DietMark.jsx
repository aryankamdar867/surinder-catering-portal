import { cn } from '@/utils/cn.js'
import { dietLabel } from '@/utils/diet.js'

/**
 * The Indian veg / non-veg symbol: a square with a dot (green = veg, red = non-veg/egg).
 * Renders nothing when a dish is neither marked vegetarian nor non-vegetarian/egg.
 * `decorative`: hidden from screen readers, for when the label is given as text next to it.
 */
export default function DietMark({ labels = [], className, decorative = false }) {
  const label = dietLabel(labels)
  if (!label) return null
  const isVeg = label === 'Vegetarian'
  return (
    <span
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
      title={label}
      className={cn(
        'inline-grid size-[18px] shrink-0 place-items-center rounded-[3px] border-2 bg-ivory-50',
        isVeg ? 'border-veg' : 'border-nonveg',
        className,
      )}
    >
      <span className={cn('size-2.5 rounded-full', isVeg ? 'bg-veg' : 'bg-nonveg')} />
    </span>
  )
}
