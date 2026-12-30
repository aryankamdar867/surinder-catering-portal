import BestsellerBadge from './BestsellerBadge.jsx'
import DietMark from './DietMark.jsx'
import DishImage from './DishImage.jsx'
import Badge from '@/components/ui/Badge.jsx'
import { ALLERGENS, DIETARY_LABELS, PRICING_UNITS } from '@/constants/catalogue.js'
import { cn } from '@/utils/cn.js'
import { dishDetails, hasPrice } from '@/utils/catalogue.js'
import { formatCurrency } from '@/utils/format.js'

// Labels already conveyed by the veg/non-veg mark.
const MARK_LABELS = ['vegetarian', 'non_vegetarian', 'eggetarian']

/**
 * Customer-facing dish card (renders an <li>). `action` adds a footer control, e.g. an Add button.
 * Bestsellers get their photograph and a Bestseller badge; every other dish is a compact,
 * text-only card (no photograph, even if one is stored).
 */
export default function DishCard({ dish, action, selected = false }) {
  const extraLabels = dish.dietary_labels.filter((l) => !MARK_LABELS.includes(l))
  const details = dishDetails(dish)
  const featured = Boolean(dish.is_bestseller)
  const statusBadges = (
    <>
      {dish.tier === 'premium' && <Badge tone="gold" className="bg-ivory-50">Premium</Badge>}
      {!dish.is_available && (
        <Badge tone="danger" className="bg-ivory-50">
          Currently unavailable
        </Badge>
      )}
    </>
  )
  return (
    <li
      className={cn(
        'flex flex-col overflow-hidden rounded-2xl border bg-ivory-50 transition',
        featured ? 'shadow-card' : 'shadow-sm',
        selected ? 'border-maroon-600 ring-2 ring-maroon-600/20' : featured ? 'border-gold-300' : 'border-ivory-200',
        !dish.is_available && 'opacity-60',
      )}
    >
      {featured && (
        <div className="relative">
          <DishImage path={dish.image_path} alt={dish.name} className="aspect-[4/3] w-full" />
          <BestsellerBadge className="absolute left-3 top-3" />
          <div className="absolute right-3 top-3 flex flex-col items-end gap-1.5">{statusBadges}</div>
        </div>
      )}
      <div className={cn('flex flex-1 flex-col', featured ? 'p-4' : 'px-4 py-3')}>
        <div className="flex items-start gap-2">
          <DietMark labels={dish.dietary_labels} className="mt-1" />
          <div className="min-w-0">
            <h3 className="font-sans text-base font-semibold tracking-normal text-ink-900">{dish.name}</h3>
            {dish.description && <p className="mt-0.5 text-[0.8125rem] leading-snug text-ink-500">{dish.description}</p>}
          </div>
        </div>
        {!featured && (dish.tier === 'premium' || !dish.is_available) && <div className="mt-1.5 flex flex-wrap gap-1.5">{statusBadges}</div>}
        <p className="mt-0.5 text-xs text-ink-400">
          {[dish.cuisine.name, dish.region_origin].filter(Boolean).join(' · ')}
        </p>
        {!dish.description && details && <p className={cn('text-sm text-ink-500', featured ? 'mt-2 line-clamp-2' : 'mt-1 line-clamp-1')}>{details}</p>}
        {extraLabels.length > 0 && (
          <div className={cn('flex flex-wrap gap-1.5', featured ? 'mt-3' : 'mt-2')}>
            {extraLabels.map((l) => (
              <Badge key={l} tone="maroon">
                {DIETARY_LABELS[l]}
              </Badge>
            ))}
          </div>
        )}
        {dish.allergens.length > 0 && (
          <p className="mt-2 text-xs text-ink-500">
            <span className="font-medium text-ink-700">Contains:</span>{' '}
            {dish.allergens.map((a) => ALLERGENS[a]).join(', ')}
          </p>
        )}
        <div className={cn('mt-auto flex items-end justify-between gap-3', featured ? 'pt-4' : 'pt-3')}>
          {hasPrice(dish.price) ? (
            <p className="text-sm">
              <span className={cn('font-semibold text-maroon-800', featured ? 'text-lg' : 'text-base')}>{formatCurrency(dish.price)}</span>{' '}
              <span className="text-ink-400">{PRICING_UNITS[dish.pricing_unit]}</span>
            </p>
          ) : (
            <p className="text-sm font-medium text-ink-500">Price on request</p>
          )}
          {action}
        </div>
      </div>
    </li>
  )
}
