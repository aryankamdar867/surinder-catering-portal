import { Award } from 'lucide-react'
import { cn } from '@/utils/cn.js'

/** Champagne-gold "Bestseller" mark for dishes the business has marked as bestsellers. */
export default function BestsellerBadge({ className }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-gold-400 bg-gold-500 px-2.5 py-0.5 text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-maroon-900 shadow-sm shadow-maroon-900/10',
        className,
      )}
    >
      <Award className="size-3.5" aria-hidden="true" />
      Bestseller
    </span>
  )
}
