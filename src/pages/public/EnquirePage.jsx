import { useState } from 'react'
import { CircleCheck, TriangleAlert } from 'lucide-react'
import EventBuilder from '@/components/builder/EventBuilder.jsx'
import EventDetailsFields from '@/components/builder/EventDetailsFields.jsx'
import { emptyEventDetails, newFunction, validateEventDetails, validateFunctions } from '@/utils/eventForm.js'
import Turnstile from '@/components/builder/Turnstile.jsx'
import Alert from '@/components/feedback/Alert.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import StatusScreen from '@/components/feedback/StatusScreen.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import Field from '@/components/ui/Field.jsx'
import { BUSINESS } from '@/constants/business.js'
import { useAsync } from '@/hooks/useAsync.js'
import { toFunctionsPayload } from '@/services/eventService.js'
import { getPublicCatalogue } from '@/services/packageService.js'
import { addToIsoDate, todayInIndia } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'
import { validateEmail } from '@/utils/validation.js'

const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/

/** Public enquiry: no account needed. Sent through /api/public-enquiry (CAPTCHA, rate limit). */
export default function EnquirePage() {
  const { data: catalogue, error, loading, reload } = useAsync(() => getPublicCatalogue(), [])
  const [functions, setFunctions] = useState(() => [newFunction()])
  const [details, setDetails] = useState(emptyEventDetails)
  const [contact, setContact] = useState({ full_name: '', phone: '', email: '', company_name: '' })
  const [errors, setErrors] = useState({})
  const [captcha, setCaptcha] = useState('')
  const [captchaReset, setCaptchaReset] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [failure, setFailure] = useState(null)
  const [done, setDone] = useState(null)
  // One key per enquiry: a double click or a retry after a timeout can't create a duplicate.
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const minDate = addToIsoDate(todayInIndia(), { days: 1 })

  if (loading && !catalogue) return <PageLoader label="Loading our menus…" />
  if (error && !catalogue) {
    return <StatusScreen icon={TriangleAlert} tone="error" title="We couldn't load our menus" message={getErrorMessage(error)} actions={<Button onClick={reload}>Try again</Button>} />
  }
  if (done) {
    return (
      <StatusScreen
        icon={CircleCheck}
        title="Thank you! Your enquiry has been sent."
        message={`Your reference is ${done}. Our team will review your menu and call you shortly with a quotation.${BUSINESS.phone ? ` For anything urgent, call ${BUSINESS.phone}.` : ''}`}
        actions={<Button to="/">Back to home</Button>}
      />
    )
  }

  async function submit(ev) {
    ev.preventDefault()
    setFailure(null)
    const fnErrors = validateFunctions(functions, { minDate })
    const detailErrors = validateEventDetails(details)
    const contactErrors = {
      full_name: contact.full_name.trim().length < 2 ? 'Enter your name.' : undefined,
      phone: PHONE_RE.test(contact.phone.trim()) ? undefined : 'Enter a valid phone number.',
      email: validateEmail(contact.email),
    }
    const next = { functions: fnErrors, details: detailErrors, contact: contactErrors }
    setErrors(next)
    if (Object.keys(fnErrors).length || Object.keys(detailErrors).length || Object.values(contactErrors).some(Boolean)) {
      setFailure('Please check the highlighted fields.')
      return
    }
    if (!captcha) {
      setFailure('Please complete the security check.')
      return
    }
    setSubmitting(true)
    try {
      const response = await fetch('/api/public-enquiry', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          captcha_token: captcha,
          payload: {
            idempotency_key: idempotencyKey,
            customer: { full_name: contact.full_name.trim(), phone: contact.phone.trim(), email: contact.email.trim(), company_name: contact.company_name.trim() || null },
            event: { ...details, event_type_other: details.event_type === 'other' ? details.event_type_other : null },
            functions: toFunctionsPayload(functions),
          },
        }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) {
        setFailure(body.error ?? 'We couldn’t send your enquiry. Please try again.')
        setCaptcha('')
        setCaptchaReset((n) => n + 1)
        return
      }
      setDone(body.enquiry_number)
      window.scrollTo({ top: 0 })
    } catch {
      setFailure('Network error. Check your internet connection and try again.')
    } finally {
      setSubmitting(false)
    }
  }

  const setC = (k) => (ev) => setContact((c) => ({ ...c, [k]: ev.target.value }))

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-burgundy-600">Plan your event</p>
      <h1 className="mt-2 text-4xl font-semibold text-forest-900 sm:text-5xl">Send an enquiry</h1>
      <p className="mt-2 max-w-2xl text-ink-500">
        Choose a package and menu for each function, add any extras, and tell us about your event. No account needed. We'll call you with a quotation.
      </p>

      <form onSubmit={submit} noValidate className="mt-8 space-y-8">
        <section aria-labelledby="fn-h">
          <h2 id="fn-h" className="mb-3 font-sans text-lg font-semibold text-ink-900">1. Functions, packages and menu</h2>
          <EventBuilder catalogue={catalogue} functions={functions} onChange={setFunctions} minDate={minDate} errors={errors.functions} />
        </section>

        <Card>
          <CardHeader title="2. Event details" />
          <CardBody>
            <EventDetailsFields value={details} onChange={setDetails} errors={errors.details} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="3. Your contact details" description="We use these only to reply to your enquiry." />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label="Your name" autoComplete="name" maxLength={120} value={contact.full_name} onChange={setC('full_name')} error={errors.contact?.full_name} />
            <Field label="Phone" type="tel" autoComplete="tel" maxLength={20} value={contact.phone} onChange={setC('phone')} error={errors.contact?.phone} />
            <Field label="Email" type="email" autoComplete="email" maxLength={254} value={contact.email} onChange={setC('email')} error={errors.contact?.email} />
            <Field label="Company" optional autoComplete="organization" maxLength={150} value={contact.company_name} onChange={setC('company_name')} />
          </CardBody>
        </Card>

        <div className="space-y-4">
          <Turnstile onToken={setCaptcha} onError={() => setFailure('The security check could not load. Please refresh the page.')} resetKey={captchaReset} />
          {failure && <Alert tone="error">{failure}</Alert>}
          <Button type="submit" size="lg" loading={submitting} className="w-full sm:w-auto">
            Send enquiry
          </Button>
        </div>
      </form>
    </div>
  )
}
