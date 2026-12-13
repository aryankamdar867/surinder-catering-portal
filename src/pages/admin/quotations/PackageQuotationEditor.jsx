import { useState } from 'react'
import { CircleCheck, MessageSquareWarning, RefreshCw, Save, Trash2, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import Alert from '@/components/feedback/Alert.jsx'
import ConfirmDialog from '@/components/feedback/ConfirmDialog.jsx'
import DownloadPdfButton from '@/components/quotation/DownloadPdfButton.jsx'
import PackageVersionTable from '@/components/quotation/PackageVersionTable.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import Field from '@/components/ui/Field.jsx'
import ToggleGroup from '@/components/ui/ToggleGroup.jsx'
import { ADDON_METHODS, APPROVAL_STATUS, FOOD_PREFERENCES, PENDING_PRICING, TENTATIVE_TEXT } from '@/constants/packages.js'
import { useAsync } from '@/hooks/useAsync.js'
import { discardDraft, emailQuotation, getPackageVersion, refreshPackageQuotation, reviewQuotation, savePackageQuotation, sendQuotation } from '@/services/quotationService.js'
import { formatEventDate, todayInIndia } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatCurrency } from '@/utils/format.js'

const str = (v) => (v === null || v === undefined ? '' : String(Number(v)))

/**
 * Owner's editor for a package (function-wise) draft: per-function rate overrides and
 * adjustments, add-on prices, discount, advance, validity, terms and the note, then approve
 * & send, or (for a salesperson's submission) request changes or reject. The database
 * recomputes every amount after each save; approving is send_quotation().
 */
export default function PackageQuotationEditor({ quotation, draft, onChanged, onDiscarded }) {
  const { data: v, error, reload } = useAsync(() => getPackageVersion(draft.id), [draft.id, draft.updated_at])
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(null)
  const [review, setReview] = useState(null) // 'request_changes' | 'reject'
  const [message, setMessage] = useState('')
  const pending = quotation.approval_status === 'pending_approval'

  if (error) return <Alert tone="error">{getErrorMessage(error)}</Alert>
  if (!v) return <p className="text-sm text-ink-400">Loading the draft…</p>

  const f = form ?? {
    functions: Object.fromEntries(v.functions.map((x) => [x.id, { rate_override: str(x.rate_override), adjustment: Number(x.adjustment) ? str(x.adjustment) : '', adjustment_note: x.adjustment_note ?? '', notes: x.notes ?? '' }])),
    lines: Object.fromEntries(v.functions.flatMap((x) => x.lines).map((l) => [l.id, str(l.price_override)])),
    discount_type: v.discount_type,
    discount_value: Number(v.discount_value) ? str(v.discount_value) : '',
    advance_amount: Number(v.advance_amount) ? str(v.advance_amount) : '',
    valid_until: v.valid_until ?? '',
    terms: v.terms ?? '',
    notes_to_customer: v.notes_to_customer ?? '',
  }
  const dirty = form !== null
  const setF = (patch) => setForm({ ...f, ...patch })
  const setFn = (id, patch) => setForm({ ...f, functions: { ...f.functions, [id]: { ...f.functions[id], ...patch } } })

  function payload() {
    return {
      functions: v.functions.map((x) => ({ id: x.id, ...f.functions[x.id] })),
      addon_lines: Object.entries(f.lines).map(([id, price_override]) => ({ id, price_override })),
      discount_type: f.discount_type,
      discount_value: f.discount_value,
      advance_amount: f.advance_amount,
      valid_until: f.valid_until,
      terms: f.terms,
      notes_to_customer: f.notes_to_customer,
    }
  }

  async function run(name, fn) {
    setBusy(name)
    try {
      await fn()
    } catch (err) {
      toast.error(getErrorMessage(err))
      setBusy(null)
      return false
    }
    setBusy(null)
    return true
  }

  const save = () => run('save', async () => {
    await savePackageQuotation(quotation.id, payload())
    toast.success('Saved. Totals recalculated.')
    setForm(null)
    onChanged()
    reload()
  })

  const approve = () => run('approve', async () => {
    if (dirty) await savePackageQuotation(quotation.id, payload())
    await sendQuotation(quotation.id)
    toast.success(`Approved and sent: ${quotation.quotation_number}.`)
    const email = await emailQuotation(quotation.id)
    if (email.status === 'sent') toast.success(`Email: sent to ${email.recipient} with the PDF.`)
    else if (email.status === 'skipped') toast.info(`Email: skipped, ${email.recipient} is a test address.`)
    else if (email.status === 'sending') toast.info('Email: still sending. Check the delivery status shortly.')
    else toast.error(`Email not sent: ${email.error ?? 'unknown error'} You can retry from this page.`, { duration: 10_000 })
    setForm(null)
    onChanged()
  })

  const decide = () => run('review', async () => {
    await reviewQuotation(quotation.id, review, message)
    toast.success(review === 'reject' ? 'Quotation rejected. The salesperson was notified.' : 'Changes requested. The salesperson was notified.')
    setReview(null)
    setMessage('')
    onChanged()
  })

  return (
    <div className="space-y-6">
      <Alert tone={pending ? 'warning' : 'info'} title={pending ? 'Waiting for your approval' : APPROVAL_STATUS[quotation.approval_status]?.label}>
        {TENTATIVE_TEXT}. Nothing reaches the customer until you approve and send it.
        {v.pricing_pending && <span className="mt-1 block font-semibold">{PENDING_PRICING}: set every missing rate and add-on price below.</span>}
      </Alert>

      <Card>
        <CardHeader
          title={`Draft version · ${v.pricing_pending ? PENDING_PRICING : formatCurrency(v.total_amount)}`}
          description="Rates include GST. Billable guests = actual guests or the minimum, whichever is higher."
          action={<DownloadPdfButton quotationId={quotation.id} versionId={draft.id} label="Tentative PDF" />}
        />
        <CardBody className="space-y-6">
          {v.functions.map((x) => {
            const ff = f.functions[x.id]
            return (
              <div key={x.id} className="rounded-xl border border-ivory-200 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-ink-900">{x.name}</span>
                  <Badge>{formatEventDate(x.function_date)}</Badge>
                  <Badge tone="forest">{x.guest_count} guests (billable {x.billable_guests})</Badge>
                  <Badge tone="gold">{x.package_name} · {FOOD_PREFERENCES[x.food_preference]?.short}</Badge>
                  {x.pricing_pending && <Badge tone="burgundy">Pending pricing</Badge>}
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-4">
                  <Field label="Rate per guest (₹)" type="number" min="0" step="0.01" inputMode="decimal" value={ff.rate_override} onChange={(e) => setFn(x.id, { rate_override: e.target.value })} placeholder={x.catalogue_rate === null ? 'Not set' : String(Number(x.catalogue_rate))} hint={x.catalogue_rate === null ? 'No package rate: set one' : `Package rate ${formatCurrency(x.catalogue_rate)}; blank keeps it`} />
                  <Field label="Adjustment (₹, ±)" type="number" step="0.01" inputMode="decimal" value={ff.adjustment} onChange={(e) => setFn(x.id, { adjustment: e.target.value })} />
                  <Field className="sm:col-span-2" label="Adjustment reason" optional maxLength={200} value={ff.adjustment_note} onChange={(e) => setFn(x.id, { adjustment_note: e.target.value })} />
                </div>
                {x.lines.length > 0 && (
                  <ul className="mt-3 space-y-2">
                    {x.lines.map((l) => (
                      <li key={l.id} className="grid items-end gap-3 text-sm sm:grid-cols-[1fr_12rem]">
                        <span className="text-ink-700">+ {l.name} <span className="text-xs text-ink-400">({ADDON_METHODS[l.pricing_method]}{l.is_included ? ', included' : ''})</span></span>
                        {l.pricing_method === 'free' || l.is_included ? (
                          <span className="text-ink-400">No charge</span>
                        ) : (
                          <Field label={l.pricing_method === 'per_guest' ? 'Price per guest (₹)' : 'Price (₹)'} type="number" min="0" step="0.01" inputMode="decimal" value={f.lines[l.id]} onChange={(e) => setF({ lines: { ...f.lines, [l.id]: e.target.value } })} placeholder={l.catalogue_price === null ? 'Not set' : String(Number(l.catalogue_price))} />
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <Field className="mt-3" label="Function notes" optional as="textarea" rows={2} maxLength={2000} value={ff.notes} onChange={(e) => setFn(x.id, { notes: e.target.value })} />
              </div>
            )
          })}

          <div className="grid gap-4 sm:grid-cols-2">
            <ToggleGroup label="Discount" options={[{ value: 'none', label: 'None' }, { value: 'amount', label: '₹ amount' }, { value: 'percent', label: '%' }]} value={f.discount_type} onChange={(discount_type) => setF({ discount_type })} />
            {f.discount_type !== 'none' && <Field label={f.discount_type === 'percent' ? 'Discount (%)' : 'Discount (₹)'} type="number" min="0" step="0.01" value={f.discount_value} onChange={(e) => setF({ discount_value: e.target.value })} />}
            <Field label="Advance requested (₹)" optional type="number" min="0" step="0.01" value={f.advance_amount} onChange={(e) => setF({ advance_amount: e.target.value })} />
            <Field label="Valid until" type="date" min={todayInIndia()} value={f.valid_until} onChange={(e) => setF({ valid_until: e.target.value })} />
            <Field className="sm:col-span-2" label="Note to the customer" optional as="textarea" rows={2} maxLength={2000} value={f.notes_to_customer} onChange={(e) => setF({ notes_to_customer: e.target.value })} />
            <Field className="sm:col-span-2" label="Terms and conditions" optional as="textarea" rows={4} maxLength={10000} value={f.terms} onChange={(e) => setF({ terms: e.target.value })} hint="One per line. Leave blank for the standard terms." />
          </div>

          <div className="flex flex-wrap gap-2 border-t border-ivory-200 pt-4">
            <Button variant="secondary" onClick={save} loading={busy === 'save'} disabled={!dirty || Boolean(busy)}>
              <Save className="size-4" aria-hidden="true" />Save
            </Button>
            <Button onClick={approve} loading={busy === 'approve'} disabled={Boolean(busy) || (v.pricing_pending && !dirty)}>
              <CircleCheck className="size-4" aria-hidden="true" />Approve &amp; send to customer
            </Button>
            {pending && (
              <>
                <Button variant="secondary" onClick={() => setReview('request_changes')} disabled={Boolean(busy)}>
                  <MessageSquareWarning className="size-4" aria-hidden="true" />Request changes
                </Button>
                <Button variant="danger" onClick={() => setReview('reject')} disabled={Boolean(busy)}>
                  <XCircle className="size-4" aria-hidden="true" />Reject
                </Button>
              </>
            )}
            <Button variant="ghost" onClick={() => run('refresh', async () => { await refreshPackageQuotation(quotation.id); toast.success('Rebuilt from the event and current rates.'); setForm(null); onChanged() })} loading={busy === 'refresh'} disabled={Boolean(busy)}>
              <RefreshCw className="size-4" aria-hidden="true" />Rebuild from event
            </Button>
            <Button variant="ghost" onClick={() => run('discard', async () => onDiscarded(await discardDraft(quotation.id)))} loading={busy === 'discard'} disabled={Boolean(busy)}>
              <Trash2 className="size-4" aria-hidden="true" />Discard draft
            </Button>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Saved prices" description={dirty ? 'Save to recalculate with your changes.' : 'As the database computed them.'} />
        <CardBody><PackageVersionTable version={v} /></CardBody>
      </Card>

      <ConfirmDialog
        open={Boolean(review)}
        title={review === 'reject' ? 'Reject this quotation?' : 'Ask for changes?'}
        message={<><p>The salesperson is notified with your message and can revise and resubmit.</p><Field className="mt-4" label={review === 'reject' ? 'Reason' : 'What should change?'} optional={review === 'reject'} as="textarea" rows={3} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} /></>}
        confirmLabel={review === 'reject' ? 'Reject' : 'Request changes'}
        cancelLabel="Back"
        loading={busy === 'review'}
        onConfirm={decide}
        onCancel={() => { setReview(null); setMessage('') }}
      />
    </div>
  )
}
