import { useState } from 'react'
import { ChevronUp } from 'lucide-react'
import { EstimateTotalText } from '@/components/builder/EventBuilder.jsx'
import { cn } from '@/utils/cn.js'
import { formatPrice } from '@/utils/format.js'

function FunctionLines({ functions, catalogue, estimate }) {
  return (
    <ul className="divide-y divide-ivory-200 text-sm">
      {functions.map((fn, i) => {
        const part = estimate.parts[i]
        const pkg = catalogue.packages.find((p) => p.id === fn.package_id)
        return (
          <li key={fn.key} className="flex items-start justify-between gap-3 py-2.5">
            <span className="min-w-0">
              <span className="block truncate font-medium text-ink-900">{fn.name.trim() || `Function ${i + 1}`}</span>
              <span className="block text-xs text-ink-400">
                {pkg ? pkg.name : 'No package yet'}
                {part.hasPackage && ` · ${part.billable} guests`}
              </span>
            </span>
            <span className={cn('shrink-0 text-right', part.hasPackage && !part.pending ? 'font-semibold text-ink-900' : 'text-xs text-ink-400')}>
              {!part.hasPackage ? '–' : part.pending ? 'In quotation' : formatPrice(part.total)}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

const NOTE = 'Package rates include GST. Final prices are confirmed in your quotation.'

/** Desktop: a sticky side panel. */
export function EstimateSidePanel({ functions, catalogue, estimate }) {
  return (
    <aside aria-labelledby="estimate-h" className="rounded-2xl border border-ivory-200 bg-white/80 p-5 shadow-card">
      <h2 id="estimate-h" className="font-sans text-base font-semibold text-ink-900">Your estimate</h2>
      <div className="mt-2">
        <FunctionLines functions={functions} catalogue={catalogue} estimate={estimate} />
      </div>
      <p className="mt-3 border-t border-ivory-300 pt-3 text-sm" aria-live="polite">
        <EstimateTotalText estimate={estimate} />
      </p>
      <p className="mt-2 text-xs text-ink-400">{NOTE}</p>
    </aside>
  )
}

/** Phones and tablets: a bar fixed to the bottom of the screen that expands to the breakdown. */
export function EstimateBottomBar({ functions, catalogue, estimate }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 border-t border-ivory-200 bg-ivory-50/95 shadow-[0_-4px_16px_rgb(0_0_0/0.06)] backdrop-blur lg:hidden">
      {open && (
        <div id="estimate-details" className="max-h-[50dvh] overflow-y-auto px-4 pt-3">
          <FunctionLines functions={functions} catalogue={catalogue} estimate={estimate} />
          <p className="pb-1 text-xs text-ink-400">{NOTE}</p>
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="estimate-details"
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm"
      >
        <span className="min-w-0">
          <span className="block text-xs text-ink-400">Estimate · {functions.length} function{functions.length === 1 ? '' : 's'}</span>
          <span className="block leading-snug"><EstimateTotalText estimate={estimate} /></span>
        </span>
        <ChevronUp className={cn('size-5 shrink-0 text-ink-400 transition', open && 'rotate-180')} aria-hidden="true" />
        <span className="sr-only">{open ? 'Hide estimate details' : 'Show estimate details'}</span>
      </button>
    </div>
  )
}
