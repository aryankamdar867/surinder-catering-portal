import { cn } from '@/utils/cn.js'

/**
 * The Indian veg / non-veg symbol: a square with a dot (green = veg, red = non-veg/egg).
 * Renders nothing when a dish is neither marked vegetarian nor non-vegetarian/egg.
 */
export default function DietMark({ labels = [], className }) {
  const veg = labels.includes('vegetarian') || labels.includes('vegan') || labels.includes('jain')
  const nonVeg = labels.includes('non_vegetarian')
  const egg = labels.includes('eggetarian')
  if (!veg && !nonVeg && !egg) return null

  const isVeg = veg && !nonVeg && !egg
  const label = isVeg ? 'Vegetarian' : nonVeg ? 'Non-vegetarian' : 'Contains egg'
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn(
        'inline-grid size-[18px] shrink-0 place-items-center rounded-[3px] border-2 bg-white',
        isVeg ? 'border-veg' : 'border-nonveg',
        className,
      )}
    >
      <span className={cn('size-2.5 rounded-full', isVeg ? 'bg-veg' : 'bg-nonveg')} />
    </span>
  )
}
