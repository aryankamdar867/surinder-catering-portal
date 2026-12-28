import { Link } from 'react-router-dom'
import { cn } from '@/utils/cn.js'

/** `compact`: a smaller mark and name without the tagline on phones (full size from sm up). */
export default function Logo({ className, light = false, compact = false }) {
  return (
    <Link to="/" className={cn('group inline-flex items-center pointer-coarse:min-h-11', compact ? 'gap-2 sm:gap-3' : 'gap-3', className)} aria-label="Surinder Caterers home">
      <span
        className={cn(
          'grid shrink-0 place-items-center rounded-xl font-display font-semibold',
          compact ? 'size-9 text-base sm:size-10 sm:text-lg' : 'size-10 text-lg',
          light ? 'bg-ivory-50 text-maroon-800 ring-1 ring-gold-500/60' : 'bg-maroon-800 text-gold-300 ring-1 ring-gold-500/40',
        )}
      >
        SC
      </span>
      <span className="min-w-0 leading-none">
        <span
          className={cn(
            'block whitespace-nowrap font-display font-semibold',
            compact ? 'text-base sm:text-xl' : 'text-xl',
            light ? 'text-ivory-50' : 'text-maroon-800',
          )}
        >
          Surinder Caterers
        </span>
        <span
          className={cn(
            'mt-1 text-[0.65rem] font-semibold uppercase tracking-[0.22em]',
            compact ? 'hidden sm:block' : 'block',
            light ? 'text-gold-300' : 'text-gold-600',
          )}
        >
          Fine catering
        </span>
      </span>
    </Link>
  )
}
