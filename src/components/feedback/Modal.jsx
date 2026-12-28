import { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/utils/cn.js'

/**
 * Modal panel on the native <dialog> element (focus trapping and Esc for free), like
 * ConfirmDialog. Render it with `open`; `onClose` fires on Esc, backdrop click or the close button.
 */
export default function Modal({ open, title, subtitle, onClose, className, children }) {
  const ref = useRef(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => event.target === ref.current && onClose()}
      className={cn(
        'm-auto max-h-[calc(100dvh-2rem)] w-[min(40rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-ivory-200 bg-ivory-50 p-0 text-ink-900 shadow-card backdrop:bg-maroon-900/45',
        className,
      )}
      aria-labelledby={titleId}
    >
      {open && (
        <div className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 id={titleId} className="text-2xl font-semibold text-maroon-800">{title}</h2>
              {subtitle && <div className="mt-1 text-sm text-ink-500">{subtitle}</div>}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="grid size-9 shrink-0 place-items-center rounded-lg pointer-coarse:size-11 text-ink-500 hover:bg-ivory-200 hover:text-ink-900"
              aria-label="Close"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
          <div className="mt-5">{children}</div>
        </div>
      )}
    </dialog>
  )
}
