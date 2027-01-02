import { useState } from 'react'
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
import { formatCurrency, formatDate } from '@/utils/format.js'

const selectClass = 'block w-full rounded-xl border border-ivory-300 bg-ivory-50 px-4 py-3 text-sm focus:border-maroon-600 focus:outline-none focus:ring-4 focus:ring-maroon-600/10'

/**
 * Advance payments of one event. Admins record and void (never edit or delete); assigned
 * salespersons see the same list read-only. The database rejects anything that would make
 * the total paid exceed the approved quotation.
 */
export default function PaymentsCard({ enquiryId, canRecord }) {
  const { data, error, reload } = useAsync(() => getPayments(enquiryId), [enquiryId])
  const blank = { amount: '', paidOn: todayInIndia(), method: 'upi', reference: '', notes: '' }
  const [form, setForm] = useState(blank)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [voiding, setVoiding] = useState(null)
  const [reason, setReason] = useState('')
  const s = data?.summary
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function save(ev) {
    ev.preventDefault()
    setBusy(true)
    try {
      await recordPayment(enquiryId, form)
      toast.success('Payment recorded.')
      setForm(blank)
      setOpen(false)
      reload()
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
      reload()
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader title="Advance payments" action={canRecord && s?.quotation_id && !open && <Button size="sm" onClick={() => setOpen(true)}>Record payment</Button>} />
      <CardBody className="space-y-4 text-sm">
        {error && <p className="text-danger-700">{getErrorMessage(error)}</p>}
        {!s?.quotation_id ? (
          <p className="text-ink-500">Payments can be recorded once an approved quotation has been sent.</p>
        ) : (
          (() => {
            const total = Number(s.quotation_total) || 0
            const paid = Number(s.paid_amount) || 0
            const balance = Number(s.balance_amount) || 0
            const pct = total > 0 ? Math.min(100, Math.max(0, Math.round((paid / total) * 100))) : 0
            const isSettled = balance <= 0
            const isPartial = paid > 0 && balance > 0
            const statusLabel = isSettled ? 'Paid in full' : isPartial ? 'Partially paid' : 'Unpaid'
            const balanceTone = isSettled ? 'text-success-700' : isPartial ? 'text-[#8a4b00]' : 'text-danger-700'
            const barTone = isSettled ? 'bg-success-600' : isPartial ? 'bg-amber-600' : 'bg-danger-500/40'

            return (
              <div className="space-y-3">
                <dl className="grid grid-cols-3 gap-2 rounded-xl bg-ivory-100 p-3 text-center">
                  <div>
                    <dt className="text-xs text-ink-400">Quotation total</dt>
                    <dd className="font-semibold tabular-nums">{formatCurrency(s.quotation_total)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-400">Paid</dt>
                    <dd className="font-semibold text-maroon-700 tabular-nums">{formatCurrency(s.paid_amount)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-400">Outstanding</dt>
                    <dd className={cn('font-semibold tabular-nums', balanceTone)}>{formatCurrency(s.balance_amount)}</dd>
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
                <span className="basis-full text-xs text-ink-400">Recorded by {p.recorder?.full_name ?? 'admin'}{p.notes ? ` · ${p.notes}` : ''}{p.voided_at ? ` · voided: ${p.void_reason}` : ''}</span>
                {canRecord && !p.voided_at && <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setVoiding(p)}>Void</Button>}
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
