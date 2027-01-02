import { useEffect, useRef, useState } from 'react'
import { MessageCircle, MoreHorizontal, Plus } from 'lucide-react'
import { toast } from 'sonner'
import ConfirmDialog from '@/components/feedback/ConfirmDialog.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import Field from '@/components/ui/Field.jsx'
import { PAYMENT_METHODS } from '@/constants/packages.js'
import { useAsync } from '@/hooks/useAsync.js'
import { getPayments, recordPayment, voidPayment } from '@/services/paymentService.js'
import { cn } from '@/utils/cn.js'
import { todayInIndia } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatCurrency, formatDate, formatPrice } from '@/utils/format.js'
import { WHATSAPP_LINK_ATTRS, buildWhatsAppLink, normaliseIndianMobile } from '@/utils/whatsapp.js'

const selectClass = 'block w-full rounded-xl border border-ivory-300 bg-ivory-50 px-4 py-3 text-sm focus:border-maroon-600 focus:outline-none focus:ring-4 focus:ring-maroon-600/10'

function PaymentRowMenu({ onVoid }) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const onPointer = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={wrapRef} className="relative ml-auto">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Payment actions"
        aria-expanded={open}
        className="grid size-8 place-items-center rounded-lg text-ink-500 transition hover:bg-ivory-200/70 hover:text-ink-900 pointer-coarse:size-11"
      >
        <MoreHorizontal className="size-4" aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-36 rounded-xl border border-ivory-200 bg-ivory-50 p-1 shadow-card">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onVoid()
            }}
            className="flex w-full items-center rounded-lg px-3 py-2 text-left text-xs font-semibold text-danger-700 transition hover:bg-danger-50"
          >
            Void payment
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * Advance payments of one event. Admins record and void (never edit or delete); assigned
 * salespersons see the same list read-only. The database rejects anything that would make
 * the total paid exceed the approved quotation.
 */
export default function PaymentsCard({ enquiryId, canRecord, customerPhone, customerName, enquiryNumber, onDataChange }) {
  const { data, error, reload } = useAsync(async () => {
    const res = await getPayments(enquiryId)
    onDataChange?.(res)
    return res
  }, [enquiryId])
  const blank = { amount: '', paidOn: todayInIndia(), method: 'upi', reference: '', notes: '' }
  const [form, setForm] = useState(blank)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [voiding, setVoiding] = useState(null)
  const [reason, setReason] = useState('')
  const s = data?.summary
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function refresh() {
    const res = await reload()
    if (res) onDataChange?.(res)
  }

  async function save(ev) {
    ev.preventDefault()
    setBusy(true)
    try {
      await recordPayment(enquiryId, form)
      toast.success('Payment recorded.')
      setForm(blank)
      setOpen(false)
      await refresh()
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function confirmVoid() {
    setBusy(true)
    try {
      await voidPayment(voiding.id, reason)
      toast.success('Payment voided.')
      setVoiding(null)
      setReason('')
      await refresh()
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const total = Number(s?.quotation_total) || 0
  const paid = Number(s?.paid_amount) || 0
  const balance = Number(s?.balance_amount) || 0
  const waMobile = normaliseIndianMobile(customerPhone)
  const reminderHref =
    waMobile && balance > 0
      ? buildWhatsAppLink(
          waMobile,
          `Hi${customerName ? ` ${customerName}` : ''}, gentle reminder regarding the outstanding balance of ${formatPrice(balance)} for ${enquiryNumber || 'your event'} with Surinder Caterers.`,
        )
      : null

  return (
    <Card>
      <CardHeader
        title="Advance payments"
        className="gap-2 sm:px-5"
        action={
          canRecord && s?.quotation_id && !open && (
            <div className="flex shrink-0 items-center gap-1.5">
              {reminderHref && (
                <Button
                  as="a"
                  href={reminderHref}
                  {...WHATSAPP_LINK_ATTRS}
                  variant="secondary"
                  size="sm"
                  className="h-8 gap-1 px-2.5 text-xs pointer-coarse:h-11"
                  aria-label="Send payment reminder"
                  title="Send payment reminder"
                >
                  <MessageCircle className="size-3.5" aria-hidden="true" />
                  Remind
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                className="h-8 gap-1 px-2.5 text-xs pointer-coarse:h-11"
                aria-label="Record payment"
                onClick={() => setOpen(true)}
              >
                <Plus className="size-3.5" aria-hidden="true" />
                Record
              </Button>
            </div>
          )
        }
      />
      <CardBody className="space-y-4 text-sm">
        {error && <p className="text-danger-700">{getErrorMessage(error)}</p>}
        {!s?.quotation_id ? (
          <p className="text-ink-500">Payments can be recorded once an approved quotation has been sent.</p>
        ) : (
          (() => {
            const pct = total > 0 ? Math.min(100, Math.max(0, Math.round((paid / total) * 100))) : 0
            const isSettled = balance <= 0
            const isPartial = paid > 0 && balance > 0
            const statusLabel = isSettled ? 'Paid in full' : isPartial ? 'Partially paid' : 'Unpaid'
            const balanceTone = isSettled ? 'text-success-700' : isPartial ? 'text-maroon-800' : 'text-danger-700'
            const barTone = isSettled ? 'bg-success-600' : isPartial ? 'bg-maroon-800' : 'bg-gold-500/40'

            return (
              <div className="space-y-3">
                <dl className="grid grid-cols-1 gap-3 rounded-xl bg-ivory-100 p-3.5 sm:grid-cols-3 sm:items-end">
                  <div>
                    <dt className="text-xs font-medium text-ink-500">Quotation total</dt>
                    <dd className="mt-0.5 text-sm font-semibold text-ink-900 tabular-nums">{formatPrice(s.quotation_total)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-ink-500">Paid</dt>
                    <dd className="mt-0.5 text-sm font-semibold text-maroon-800 tabular-nums">{formatPrice(s.paid_amount)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold text-ink-700">Outstanding</dt>
                    <dd className={cn('mt-0.5 text-xl font-bold leading-tight tabular-nums', balanceTone)}>{formatPrice(s.balance_amount)}</dd>
                  </div>
                </dl>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium text-ink-500">
                    <span>{statusLabel}</span>
                    <span className="font-semibold text-ink-700 tabular-nums">{pct}% paid</span>
                  </div>
                  <div
                    className="h-2 w-full overflow-hidden rounded-full bg-ivory-200"
                    role="progressbar"
                    aria-valuenow={pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Payment progress"
                  >
                    <div className={cn('h-full rounded-full transition-[width] duration-300', barTone)} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              </div>
            )
          })()
        )}
        {open && (
          <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
            <Field label="Amount (₹)" type="number" inputMode="decimal" min="0.01" step="0.01" required value={form.amount} onChange={set('amount')} />
            <Field label="Date received" type="date" max={todayInIndia()} required value={form.paidOn} onChange={set('paidOn')} />
            <div className="space-y-1.5">
              <label htmlFor="pay-method" className="block text-sm font-medium text-ink-700">Method</label>
              <select id="pay-method" className={selectClass} value={form.method} onChange={set('method')}>
                {Object.entries(PAYMENT_METHODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </div>
            <Field label="Transaction / reference no." optional maxLength={100} value={form.reference} onChange={set('reference')} />
            <Field className="sm:col-span-2" label="Notes" optional maxLength={500} value={form.notes} onChange={set('notes')} />
            <div className="flex gap-2 sm:col-span-2">
              <Button type="submit" size="sm" loading={busy}>Save payment</Button>
              <Button variant="secondary" size="sm" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
            </div>
          </form>
        )}
        {data?.payments?.length > 0 && (
          <ul className="divide-y divide-ivory-200">
            {data.payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className={p.voided_at ? 'text-ink-400 line-through' : 'font-semibold text-ink-900'}>{formatCurrency(p.amount)}</span>
                <span className="text-ink-500">{formatDate(p.paid_on)} · {PAYMENT_METHODS[p.method]}{p.reference ? ` · ${p.reference}` : ''}</span>
                {p.voided_at && <Badge tone="danger" title={p.void_reason}>Void</Badge>}
                {canRecord && !p.voided_at && <PaymentRowMenu onVoid={() => setVoiding(p)} />}
                <span className="basis-full text-xs text-ink-400">Recorded by {p.recorder?.full_name ?? 'admin'}{p.notes ? ` · ${p.notes}` : ''}{p.voided_at ? ` · voided: ${p.void_reason}` : ''}</span>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      <ConfirmDialog
        open={Boolean(voiding)}
        title="Void this payment?"
        message={<><p>It stays on record, marked void, and no longer counts towards the amount paid.</p><Field className="mt-4" label="Reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></>}
        confirmLabel="Void payment"
        cancelLabel="Back"
        loading={busy}
        onConfirm={confirmVoid}
        onCancel={() => { setVoiding(null); setReason('') }}
      />
    </Card>
  )
}
