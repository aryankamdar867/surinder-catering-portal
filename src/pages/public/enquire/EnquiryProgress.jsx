import { Check } from 'lucide-react'
import { cn } from '@/utils/cn.js'

/**
 * Step indicator. Steps before the current one are buttons (go back); later ones are plain
 * text, so the customer moves forward only through "Continue", which checks the step.
 */
export default function EnquiryProgress({ steps, current, onGoTo }) {
  return (
    <nav aria-label="Enquiry progress">
      <p className="text-sm font-medium text-ink-500 sm:hidden">
        Step {current + 1} of {steps.length}: <span className="text-ink-900">{steps[current]}</span>
      </p>
      <ol className="mt-2 grid grid-cols-4 gap-2 sm:mt-0">
        {steps.map((title, i) => {
          const done = i < current
          const active = i === current
          const inner = (
            <>
              <span className={cn('h-1.5 rounded-full', done || active ? 'bg-forest-700' : 'bg-ivory-200')} aria-hidden="true" />
              <span className="mt-2 hidden items-center gap-2 text-sm sm:flex">
                <span
                  className={cn(
                    'grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold',
                    done ? 'bg-forest-700 text-ivory-50' : active ? 'border-2 border-forest-700 text-forest-800' : 'border border-ivory-300 text-ink-400',
                  )}
                  aria-hidden="true"
                >
                  {done ? <Check className="size-3.5" /> : i + 1}
                </span>
                <span className={cn('truncate', active ? 'font-semibold text-ink-900' : done ? 'font-medium text-forest-800' : 'text-ink-400')}>{title}</span>
              </span>
              <span className="sr-only">
                {`Step ${i + 1}: ${title}`}
                {done ? ' (done)' : active ? ' (current)' : ''}
              </span>
            </>
          )
          return (
            <li key={title} aria-current={active ? 'step' : undefined}>
              {done ? (
                <button type="button" onClick={() => onGoTo(i)} className="flex w-full flex-col text-left hover:opacity-80 pointer-coarse:min-h-11">
                  {inner}
                </button>
              ) : (
                <span className="flex flex-col">{inner}</span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
