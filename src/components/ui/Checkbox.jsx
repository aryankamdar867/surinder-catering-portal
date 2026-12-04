import { useId } from 'react'
import { cn } from '@/utils/cn.js'

/** Checkbox with a wrapping label and optional hint, wired up for screen readers. */
export default function Checkbox({ label, hint, className, ...props }) {
  const id = useId()
  return (
    <div className={cn('flex gap-3', className)}>
      <input
        type="checkbox"
        id={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="mt-0.5 size-4 shrink-0 accent-forest-700"
        {...props}
      />
      <div className="min-w-0 space-y-1">
        <label htmlFor={id} className="block cursor-pointer text-sm text-ink-700">
          {label}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="text-xs text-ink-400">
            {hint}
          </p>
        )}
      </div>
    </div>
  )
}
