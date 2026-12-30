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

/** Selected dishes as neat category clusters: a heading with a count, then the dishes. */
export default function DishClusters({ items, renderItem, label = 'Dishes', columns = 2, className }) {
  const clusters = clusterByCategory(items)
  return (
    // Columns (not a grid) so short and long categories pack together without gaps.
    <div className={cn('-mb-4 gap-4', columns === 2 && 'md:columns-2', className)} aria-label={label} role="group">
      {clusters.map(({ name, items: dishes }) => (
        <section key={name} aria-label={name} className="mb-4 break-inside-avoid rounded-xl border border-ivory-200 bg-ivory-100/60 px-4 pb-2 pt-3">
          <h3 className="flex items-center justify-between gap-2 border-b border-gold-300/70 pb-2 font-sans text-xs font-semibold uppercase tracking-[0.16em] text-gold-700">
            <span>{name}</span>
            <span className="rounded-full bg-ivory-50 px-2 py-0.5 text-[0.7rem] tracking-normal text-ink-500">{dishes.length}</span>
          </h3>
          <ul className="divide-y divide-ivory-200/80">
            {dishes.map((dish) => (
              <li key={dish.id} className="py-2 text-sm">
                {renderItem(dish)}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
