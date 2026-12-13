import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/auth/AuthContext.js'
import EventBuilder from '@/components/builder/EventBuilder.jsx'
import EventDetailsFields from '@/components/builder/EventDetailsFields.jsx'
import { emptyEventDetails, newFunction, validateEventDetails, validateFunctions } from '@/utils/eventForm.js'
import Alert from '@/components/feedback/Alert.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import StatusScreen from '@/components/feedback/StatusScreen.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import Field from '@/components/ui/Field.jsx'
import ToggleGroup from '@/components/ui/ToggleGroup.jsx'
import { useAsync } from '@/hooks/useAsync.js'
import { getEvent, saveEvent, searchCustomers, toBuilderFunctions, toFunctionsPayload } from '@/services/eventService.js'
import { getPublicCatalogue } from '@/services/packageService.js'
import { todayInIndia } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'

const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/

function CustomerPicker({ value, onChange, errors = {} }) {
  const [term, setTerm] = useState('')
  const { data: found } = useAsync(() => (value.mode === 'existing' ? searchCustomers(term) : Promise.resolve([])), [term, value.mode])
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value })
  return (
    <div className="space-y-4">
      <ToggleGroup label="Customer" options={[{ value: 'new', label: 'New customer' }, { value: 'existing', label: 'Existing customer' }]} value={value.mode} onChange={(mode) => onChange({ ...value, mode, id: '' })} />
      {value.mode === 'existing' ? (
        <div className="space-y-2">
          <Field label="Search by name, phone or email" value={term} onChange={(e) => setTerm(e.target.value)} />
          <ul className="max-h-64 divide-y divide-ivory-200 overflow-y-auto rounded-xl border border-ivory-200">
            {(found ?? []).map((c) => (
              <li key={c.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                  <input type="radio" name="customer" className="accent-forest-700" checked={value.id === c.id} onChange={() => onChange({ ...value, id: c.id })} />
                  <span><span className="font-medium text-ink-900">{c.full_name}</span><span className="block text-xs text-ink-400">{[c.phone, c.email, c.company_name].filter(Boolean).join(' · ')}</span></span>
                </label>
              </li>
            ))}
            {found?.length === 0 && <li className="px-3 py-2 text-sm text-ink-400">No customers found.</li>}
          </ul>
          {errors.id && <p className="text-xs font-medium text-burgundy-600">{errors.id}</p>}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" maxLength={120} value={value.full_name} onChange={set('full_name')} error={errors.full_name} />
          <Field label="Phone" type="tel" maxLength={20} value={value.phone} onChange={set('phone')} error={errors.phone} />
          <Field label="Email" optional type="email" maxLength={254} value={value.email} onChange={set('email')} />
          <Field label="Company" optional maxLength={150} value={value.company_name} onChange={set('company_name')} />
        </div>
      )}
    </div>
  )
}

/**
 * Staff create or edit an event (walk-in / phone enquiries) with the same builder customers use.
 * `portal` is 'sales' or 'admin' (links). Saved through staff_save_event(), which validates
 * everything and assigns a salesperson's new event to themselves.
 */
export default function EventFormPage({ portal = 'sales' }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const { isAdmin } = useAuth()
  const editing = Boolean(id)
  const { data, error, loading, reload } = useAsync(async () => {
    const [catalogue, event] = await Promise.all([getPublicCatalogue({ fresh: true }), editing ? getEvent(id) : Promise.resolve(null)])
    return { catalogue, event }
  }, [id])
  const [state, setState] = useState(null)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState(null)
  const back = editing ? `/${portal}/enquiries/${id}` : `/${portal}`

  if (loading && !data) return <PageLoader label="Loading…" />
  if (error && !data) return <StatusScreen icon={TriangleAlert} tone="error" title="Couldn't load" message={getErrorMessage(error)} actions={<Button onClick={reload}>Try again</Button>} />

  const ev = data.event
  const s = state ?? {
    source: 'walk_in',
    customer: { mode: 'new', id: '', full_name: '', phone: '', email: '', company_name: '' },
    details: ev?.event ? { ...emptyEventDetails(), ...Object.fromEntries(Object.entries(ev.event).map(([k, v]) => [k, v ?? ''])) } : emptyEventDetails(),
    functions: ev ? toBuilderFunctions(ev) : [newFunction()],
  }
  const update = (patch) => setState({ ...s, ...patch })

  async function save(e) {
    e.preventDefault()
    setFailure(null)
    const c = s.customer
    const customerErrors = editing ? {} : c.mode === 'existing'
      ? { id: c.id ? undefined : 'Choose a customer.' }
      : { full_name: c.full_name.trim().length < 2 ? 'Enter the name.' : undefined, phone: PHONE_RE.test(c.phone.trim()) ? undefined : 'Enter a valid phone number.' }
    const next = { customer: customerErrors, details: validateEventDetails(s.details), functions: validateFunctions(s.functions, { minDate: todayInIndia() }) }
    setErrors(next)
    if (Object.values(customerErrors).some(Boolean) || Object.keys(next.details).length || Object.keys(next.functions).length) {
      setFailure('Please check the highlighted fields.')
      return
    }
    setSaving(true)
    try {
      const payload = {
        event: s.details,
        functions: toFunctionsPayload(s.functions),
        ...(!editing && {
          source: s.source,
          customer: c.mode === 'existing' ? { id: c.id } : { full_name: c.full_name.trim(), phone: c.phone.trim(), email: c.email.trim() || null, company_name: c.company_name.trim() || null },
        }),
      }
      const savedId = await saveEvent(editing ? id : null, payload)
      toast.success(editing ? 'Event updated.' : 'Event created.')
      navigate(`/${portal}/enquiries/${savedId}`)
    } catch (err) {
      setFailure(getErrorMessage(err))
      setSaving(false)
    }
  }

  return (
    <>
      <Button to={back} variant="ghost" size="sm" className="-ml-3 mb-4">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back
      </Button>
      <h1 className="text-4xl font-semibold text-forest-900">{editing ? `Edit ${ev.enquiry_number}` : 'New event'}</h1>
      <p className="mt-2 text-ink-500">{editing ? `${ev.contact_name}` : 'For walk-in and phone enquiries. Uses the same packages and menus as the website.'}</p>
      {editing && ev.quotations?.length > 0 && (
        <Alert tone="warning" className="mt-4">Changing functions doesn't change the quotation automatically: use “Update from event” on the quotation afterwards.</Alert>
      )}

      <form onSubmit={save} noValidate className="mt-6 space-y-6">
        {!editing && (
          <Card>
            <CardHeader title="Customer" />
            <CardBody className="space-y-4">
              <ToggleGroup label="Enquiry came by" options={[{ value: 'walk_in', label: 'Walk-in' }, { value: 'phone', label: 'Phone' }, ...(isAdmin ? [{ value: 'admin', label: 'Other' }] : [])]} value={s.source} onChange={(source) => update({ source })} />
              <CustomerPicker value={s.customer} onChange={(customer) => update({ customer })} errors={errors.customer} />
            </CardBody>
          </Card>
        )}
        <Card>
          <CardHeader title="Event details" />
          <CardBody><EventDetailsFields value={s.details} onChange={(details) => update({ details })} errors={errors.details} /></CardBody>
        </Card>
        <section>
          <h2 className="mb-3 font-sans text-lg font-semibold text-ink-900">Functions, packages and menu</h2>
          <EventBuilder staff catalogue={data.catalogue} functions={s.functions} onChange={(functions) => update({ functions })} minDate={todayInIndia()} errors={errors.functions} />
        </section>
        {failure && <Alert tone="error">{failure}</Alert>}
        <Button type="submit" size="lg" loading={saving}>{editing ? 'Save changes' : 'Create event'}</Button>
      </form>
    </>
  )
}
