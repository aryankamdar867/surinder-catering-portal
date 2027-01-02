import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, MoreHorizontal, Trash2, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import ConfirmDialog from '@/components/feedback/ConfirmDialog.jsx'
import Field from '@/components/ui/Field.jsx'
import { ENQUIRY_STATUS } from '@/constants/enquiry.js'
import { ENQUIRY_ACTION_COPY, ENQUIRY_CLOSE_COPY } from '@/constants/quotation.js'
import { deleteEnquiry, setEnquiryStatus } from '@/services/adminEnquiryService.js'
import { cn } from '@/utils/cn.js'
import { todayInIndia } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'

const CANCELLABLE = ['submitted', 'under_review', 'quoted', 'confirmed']
const DECLINABLE = ['submitted', 'under_review', 'quoted']

/**
 * Overflow `⋯` menu on every enquiry (list card and detail header):
 * Mark completed (when confirmed & event passed), Cancel enquiry, Decline enquiry, and Delete enquiry.
 */
export default function EnquiryActionsMenu({ enquiry, onStatusChanged, onDeleted, buttonClassName }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [chosen, setChosen] = useState(null) // 'completed' | 'cancelled' | 'declined' | 'delete'
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const wrapRef = useRef(null)

  useEffect(() => {
    if (!menuOpen) return undefined
    const onPointer = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setMenuOpen(false)
    }
    const onKey = (e) => e.key === 'Escape' && setMenuOpen(false)
    window.addEventListener('pointerdown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const eventDate = enquiry.event?.event_date
  const eventPassed = Boolean(eventDate && eventDate <= todayInIndia())
  const canComplete = enquiry.status === 'confirmed'
  const canCancel = CANCELLABLE.includes(enquiry.status)
  const canDecline = DECLINABLE.includes(enquiry.status)

  function openChoice(next) {
    setMenuOpen(false)
    setReason('')
    setChosen(next)
  }

  async function confirm() {
    setBusy(true)
    try {
      if (chosen === 'delete') {
        await deleteEnquiry(enquiry.id)
        toast.success(`${enquiry.enquiry_number} deleted.`)
        setChosen(null)
        onDeleted?.()
      } else {
        await setEnquiryStatus(enquiry.id, chosen, chosen === 'completed' ? null : reason)
        toast.success(`${enquiry.enquiry_number} is now ${ENQUIRY_STATUS[chosen].label.toLowerCase()}.`)
        setChosen(null)
        setReason('')
        onStatusChanged?.()
      }
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const dialog =
    chosen === 'delete'
      ? {
          title: `Delete ${enquiry.enquiry_number}?`,
          tone: 'danger',
          confirm: 'Delete enquiry',
          message: 'Permanently removes this enquiry, its quotation(s), and any recorded advance payments. This cannot be undone.',
        }
      : chosen === 'completed'
        ? ENQUIRY_ACTION_COPY.completed
        : chosen
          ? {
              ...ENQUIRY_CLOSE_COPY[chosen],
              message: (
                <>
                  <p>{ENQUIRY_CLOSE_COPY[chosen].message}</p>
                  <Field
                    className="mt-4"
                    label="Reason for customer"
                    optional
                    maxLength={1000}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </>
              ),
            }
          : null

  return (
    <>
      <div ref={wrapRef} className={cn('relative', buttonClassName)}>
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="More actions"
          aria-expanded={menuOpen}
          className="inline-flex h-9 items-center justify-center rounded-full border border-ivory-300 bg-ivory-50 px-2.5 text-ink-700 transition hover:border-maroon-700 hover:bg-maroon-50 hover:text-maroon-800 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        >
          <MoreHorizontal className="size-4" aria-hidden="true" />
        </button>

        {menuOpen && (
          <div role="menu" className="absolute right-0 top-full z-30 mt-1.5 w-48 rounded-2xl border border-ivory-200 bg-ivory-50 p-1.5 shadow-card">
            {canComplete && (
              <button
                type="button"
                role="menuitem"
                disabled={!eventPassed}
                title={!eventPassed ? 'Available on or after the event date' : undefined}
                onClick={() => openChoice('completed')}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-ink-900 transition hover:bg-ivory-100 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <CheckCircle2 className="size-3.5 text-success-700" aria-hidden="true" />
                Mark completed
              </button>
            )}
            {canCancel && (
              <button
                type="button"
                role="menuitem"
                onClick={() => openChoice('cancelled')}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-ink-900 transition hover:bg-ivory-100"
              >
                <XCircle className="size-3.5 text-ink-500" aria-hidden="true" />
                Cancel enquiry
              </button>
            )}
            {canDecline && (
              <button
                type="button"
                role="menuitem"
                onClick={() => openChoice('declined')}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-ink-900 transition hover:bg-ivory-100"
              >
                <XCircle className="size-3.5 text-ink-500" aria-hidden="true" />
                Decline enquiry
              </button>
            )}
            {(canComplete || canCancel || canDecline) && <div className="my-1 border-t border-ivory-200" />}
            <button
              type="button"
              role="menuitem"
              onClick={() => openChoice('delete')}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-danger-700 transition hover:bg-danger-50"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              Delete enquiry
            </button>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(chosen)}
        title={dialog?.title}
        tone={dialog?.tone}
        message={dialog?.message}
        confirmLabel={dialog?.confirm}
        cancelLabel="Back"
        loading={busy}
        onConfirm={confirm}
        onCancel={() => {
          setChosen(null)
          setReason('')
        }}
      />
    </>
  )
}
