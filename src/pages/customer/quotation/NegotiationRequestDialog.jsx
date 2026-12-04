import { useState } from 'react'
import { toast } from 'sonner'
import Alert from '@/components/feedback/Alert.jsx'
import ConfirmDialog from '@/components/feedback/ConfirmDialog.jsx'
import Checkbox from '@/components/ui/Checkbox.jsx'
import Field from '@/components/ui/Field.jsx'
import { REQUEST_TYPES } from '@/constants/quotation.js'
import { requestQuotationChange } from '@/services/quotationService.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatCurrency } from '@/utils/format.js'

const MONEY = /^\d+(\.\d{1,2})?$/

/** Mirrors request_quotation_change(); the database checks everything again. */
function validate({ types, amount, guests, message }, version) {
  const errors = {}
  const budget = amount.trim()
  if (!types.length) errors.types = 'Choose what you would like to change.'
  if (!budget) {
    if (types.includes('price')) errors.amount = 'Enter the budget you have in mind.'
  } else if (!MONEY.test(budget) || Number(budget) <= 0 || Number(budget) >= 1e10) {
    errors.amount = 'Enter an amount in rupees, e.g. 90000.'
  } else if (types.length === 1 && types[0] === 'price' && Number(budget) >= Number(version.total_amount)) {
    errors.amount = 'This already covers the quotation. Enter a lower amount, or accept it.'
  }
  if (types.includes('guests')) {
    if (!/^\d+$/.test(guests.trim()) || Number(guests) < 1 || Number(guests) > 100000) errors.guests = 'Enter a whole number between 1 and 100,000.'
    else if (Number(guests) === version.guest_count) errors.guests = `The quotation is already for ${version.guest_count} guests.`
  }
  if (!message.trim()) errors.message = 'Tell us a little about your request.'
  return errors
}

/** The customer's request only: it never changes the quotation itself. Mount it when opened. */
export default function NegotiationRequestDialog({ quotation, version, onClose, onSent }) {
  const [form, setForm] = useState({ types: ['price'], amount: '', guests: '', message: '' })
  const [errors, setErrors] = useState({})
  const [failure, setFailure] = useState(null)
  const [busy, setBusy] = useState(false)

  const set = (name) => (e) => {
    const { value } = e.target
    setForm((f) => ({ ...f, [name]: value }))
    setErrors((prev) => ({ ...prev, [name]: undefined }))
  }
  const toggle = (type) => (e) => {
    const { checked } = e.target
    setForm((f) => ({ ...f, types: checked ? [...f.types, type] : f.types.filter((t) => t !== type) }))
    setErrors({})
  }

  async function send() {
    const found = validate(form, version)
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true)
    setFailure(null)
    try {
      await requestQuotationChange(quotation.id, version.id, form)
      toast.success("Request sent. We'll reply soon.")
      onSent()
    } catch (err) {
      setFailure(getErrorMessage(err))
      setBusy(false)
    }
  }

  return (
    <ConfirmDialog
      open
      tone="primary"
      title="Request a better price"
      confirmLabel="Send request"
      loading={busy}
      onConfirm={send}
      onCancel={onClose}
      message={
        <div className="space-y-4">
          <p>
            The current total is <strong className="text-ink-900">{formatCurrency(version.total_amount)}</strong> for{' '}
            {version.guest_count.toLocaleString('en-IN')} guests. You can still accept it while we review your request.
          </p>
          {failure && <Alert tone="error">{failure}</Alert>}
          <fieldset>
            <legend className="mb-2 font-medium text-ink-700">What would you like to change?</legend>
            <div className="space-y-2.5">
              {Object.entries(REQUEST_TYPES).map(([type, { label, hint }]) => (
                <Checkbox key={type} label={label} hint={hint} checked={form.types.includes(type)} onChange={toggle(type)} />
              ))}
            </div>
            {errors.types && <p className="mt-1.5 text-xs font-medium text-burgundy-600">{errors.types}</p>}
          </fieldset>
          {form.types.includes('guests') && (
            <Field label="New number of guests" inputMode="numeric" value={form.guests} onChange={set('guests')} error={errors.guests} />
          )}
          <Field
            label="Your expected budget (₹)"
            optional={!form.types.includes('price')}
            inputMode="decimal"
            value={form.amount}
            onChange={set('amount')}
            error={errors.amount}
            hint="For the whole event, including GST."
          />
          <Field
            label="Message"
            as="textarea"
            rows={3}
            maxLength={1000}
            value={form.message}
            onChange={set('message')}
            error={errors.message}
            placeholder="e.g. We could drop one starter to bring the price down"
          />
        </div>
      }
    />
  )
}
