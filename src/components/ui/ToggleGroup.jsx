import { useId } from 'react'
import { cn } from '@/utils/cn.js'

/**
 * Single-select segmented toggle (radio buttons styled as joined buttons).
 * `options` is [{ value, label, icon? }, …]. Arrow keys move between options natively.
 */
export default function ToggleGroup({ label, hideLabel = false, name, options, value, onChange, size = 'md', className }) {
  const autoName = useId()
  const groupName = name ?? autoName
  return (
    <fieldset className={cn('min-w-0', className)}>
      <legend className={cn('mb-1.5 text-sm font-medium text-ink-700', hideLabel && 'sr-only')}>{label}</legend>
      <div className="inline-flex max-w-full flex-wrap rounded-xl border border-ivory-300 bg-ivory-100 p-1">
        {options.map((option) => {
          const active = value === option.value
          return (
            <label
              key={option.value}
              className={cn(
                'inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg font-medium transition pointer-coarse:min-h-11',
                'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-maroon-600',
                size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-1.5 text-sm',
                active ? 'bg-maroon-800 text-ivory-50 shadow-sm' : 'text-ink-700 hover:bg-ivory-50',
              )}
            >
              <input
                type="radio"
                className="sr-only"
                name={groupName}
                value={option.value}
                checked={active}
                onChange={() => onChange(option.value)}
              />
              {option.icon}
              {option.label}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
