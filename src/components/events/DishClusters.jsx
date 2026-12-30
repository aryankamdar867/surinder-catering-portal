import { orderMenuCategories } from '@/constants/menuDisplay.js'
import { cn } from '@/utils/cn.js'

/**
 * Dishes grouped by their `category_name`, in meal order (as on the public menu), each group in
 * its original order. Items without a category go last under "Other dishes".
 */
function clusterByCategory(items) {
  const groups = new Map()
  for (const item of items) {
    const name = item.category_name || 'Other dishes'
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push(item)
  }
  return orderMenuCategories([...groups.keys()].filter((n) => n !== 'Other dishes').map((name) => ({ id: name, name })))
    .map((c) => ({ name: c.name, items: groups.get(c.name) }))
    .concat(groups.has('Other dishes') ? [{ name: 'Other dishes', items: groups.get('Other dishes') }] : [])
}

/**
 * Selected dishes as compact category clusters: a heading with a count, then the dishes.
 * Columns follow the width of the card it sits in (1 → 4), so it fits a full-width section and a
 * narrow column alike; clusters flow down the columns without gaps and never split.
 */
export default function DishClusters({ items, renderItem, label = 'Dishes', className }) {
  const clusters = clusterByCategory(items)
  return (
    <div className={cn('@container', className)}>
      <div className="columns-1 gap-3 @lg:columns-2 @3xl:columns-3 @5xl:columns-4" aria-label={label} role="group">
        {clusters.map(({ name, items: dishes }) => (
          <section key={name} aria-label={name} className="mb-3 break-inside-avoid rounded-lg border border-ivory-200 bg-ivory-100/60 px-3 pb-1 pt-2">
            <h3 className="flex items-center justify-between gap-2 border-b border-gold-300/70 pb-1.5 font-sans text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-gold-700">
              <span className="min-w-0 break-words">{name}</span>
              <span className="shrink-0 rounded-full bg-ivory-50 px-1.5 py-px text-[0.68rem] tracking-normal text-ink-500">{dishes.length}</span>
            </h3>
            <ul className="divide-y divide-ivory-200/80">
              {dishes.map((dish) => (
                <li key={dish.id} className="min-w-0 break-words py-1.5 text-[0.8125rem] leading-snug">
                  {renderItem(dish)}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}
