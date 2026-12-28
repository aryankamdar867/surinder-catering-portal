import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, CircleCheck, Plus, TriangleAlert } from 'lucide-react'
import { AddonChooser, FunctionBasics, FunctionEstimateLine, FunctionHeading, FunctionNotes, PackageChooser } from '@/components/builder/EventBuilder.jsx'
import EventDetailsFields from '@/components/builder/EventDetailsFields.jsx'
import Turnstile from '@/components/builder/Turnstile.jsx'
import Alert from '@/components/feedback/Alert.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import StatusScreen from '@/components/feedback/StatusScreen.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import Field from '@/components/ui/Field.jsx'
import { BUSINESS } from '@/constants/business.js'
import { FOOD_PREFERENCES } from '@/constants/packages.js'
import { useAsync } from '@/hooks/useAsync.js'
import { toFunctionsPayload } from '@/services/eventService.js'
import { getPublicCatalogue } from '@/services/packageService.js'
import { addToIsoDate, formatEventDate, todayInIndia } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'
import { emptyEventDetails, newFunction, nextFunction, validateEventDetails, validateFunctionBasics, validateFunctionPackages } from '@/utils/eventForm.js'
import { newPlannerState } from '@/utils/menuPlan.js'
import { eventEstimate } from '@/utils/pricing.js'
import { validateEmail } from '@/utils/validation.js'
import AiMenuPlanner from './enquire/AiMenuPlanner.jsx'
import EnquiryProgress from './enquire/EnquiryProgress.jsx'
import { EstimateBottomBar, EstimateSidePanel } from './enquire/EstimatePanel.jsx'
import ReviewSummary from './enquire/ReviewSummary.jsx'

const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/
const STEPS = ['Event & functions', 'Packages & dishes', 'Add-ons', 'Contact & send']
const LAST = STEPS.length - 1

function validateContact(c) {
  const e = {}
  if (c.full_name.trim().length < 2) e.full_name = 'Enter your name.'
  if (!PHONE_RE.test(c.phone.trim())) e.phone = 'Enter a valid phone number, e.g. +91 98765 43210.'
  const email = validateEmail(c.email)
  if (email) e.email = email
  return e
}

const isEmpty = (errors) => Object.values(errors).every((group) => !group || Object.keys(group).length === 0)

/**
 * Public enquiry in four steps: event & functions → packages & dishes → add-ons → contact,
 * review & send. Everything stays in state while moving between steps; each step is checked
 * before moving on. No account needed: sent through /api/public-enquiry (CAPTCHA, rate limit).
 */
export default function EnquirePage() {
  const [searchParams] = useSearchParams()
  const { data: catalogue, error, loading, reload } = useAsync(() => getPublicCatalogue(), [])
  // null until the catalogue loads; then the first function starts with the package named in
  // ?package=<code> (from the Packages page), if it exists. The customer can still change it.
  const [functions, setFunctions] = useState(null)
  const [details, setDetails] = useState(emptyEventDetails)
  const [contact, setContact] = useState({ full_name: '', phone: '', email: '', company_name: '' })
  const [step, setStep] = useState(0)
  // Errors show for a step once the customer has tried to leave it, and update as they type.
  const [attempted, setAttempted] = useState(() => STEPS.map(() => false))
  const [captcha, setCaptcha] = useState('')
  const [captchaReset, setCaptchaReset] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [failure, setFailure] = useState(null)
  const [done, setDone] = useState(null)
  // AI Menu Planner state per function (by fn.key), kept here so it survives step changes.
  const [plans, setPlans] = useState({})
  // One key per enquiry: a double click or a retry after a timeout can't create a duplicate.
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const formRef = useRef(null)
  const headingRef = useRef(null)
  const moved = useRef(false)
  const minDate = addToIsoDate(todayInIndia(), { days: 1 })

  // After moving to another step: bring its heading into view and give it focus.
  useEffect(() => {
    if (!moved.current) return
    moved.current = false
    headingRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' })
    headingRef.current?.focus({ preventScroll: true })
  }, [step])

  if (loading && !catalogue) return <PageLoader label="Loading our menus…" />
  if (error && !catalogue) {
    return <StatusScreen icon={TriangleAlert} tone="error" title="We couldn't load our menus" message={getErrorMessage(error)} actions={<Button onClick={reload}>Try again</Button>} />
  }
  if (!functions) {
    const wanted = searchParams.get('package')
    const pkg = wanted ? catalogue.packages.find((p) => p.code === wanted) : null
    setFunctions([newFunction(pkg ? { package_id: pkg.id } : {})])
    return null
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

  const errorsFor = (i) =>
    i === 0 ? { details: validateEventDetails(details), functions: validateFunctionBasics(functions, { minDate }) }
      : i === 1 ? { functions: validateFunctionPackages(functions) }
        : i === LAST ? { contact: validateContact(contact) }
          : {}
  const shown = attempted[step] ? errorsFor(step) : {}
  const estimate = eventEstimate(functions, catalogue)
  const updateFn = (i, fn) => setFunctions((fs) => fs.map((f, j) => (j === i ? fn : f)))
  const planFor = (key) => plans[key] ?? newPlannerState()
  const setPlan = (key) => (patch) => setPlans((p) => ({ ...p, [key]: { ...(p[key] ?? newPlannerState()), ...patch } }))

  function goTo(i) {
    if (step === LAST && i !== LAST) setCaptcha('') // the widget unmounts; a new token is needed
    setFailure(null)
    moved.current = true
    setStep(i)
  }

  /** Marks a step as attempted; if it has errors, shows them and focuses the first one. */
  function check(i) {
    flushSync(() => setAttempted((a) => a.map((v, j) => (j === i ? true : v))))
    if (isEmpty(errorsFor(i))) return true
    formRef.current?.querySelector('[aria-invalid="true"], [aria-describedby$="package-error"] input')?.focus()
    return false
  }

  async function onSubmit(ev) {
    ev.preventDefault()
    setFailure(null)
    if (step < LAST) {
      if (check(step)) goTo(step + 1)
      return
    }
    // Last step: the earlier steps were checked on the way, but make sure nothing changed.
    for (let i = 0; i < LAST; i++) {
      if (!isEmpty(errorsFor(i))) {
        setAttempted((a) => a.map((v, j) => (j === i ? true : v)))
        goTo(i)
        return
      }
    }
    if (!check(LAST)) return
    if (!captcha) {
      setFailure('Please complete the security check above.')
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
  const fnSummary = (fn) =>
    [fn.function_date && formatEventDate(fn.function_date), fn.guest_count && `${fn.guest_count} guests`, FOOD_PREFERENCES[fn.food_preference]?.label].filter(Boolean).join(' · ')

  return (
    <div className="mx-auto max-w-6xl px-4 pb-36 pt-10 sm:px-6 lg:pb-16">
      <p className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.22em] text-gold-600">
        <span className="h-px w-6 bg-gold-500" aria-hidden="true" />
        Plan your event
      </p>
      <h1 className="mt-2 text-4xl font-semibold text-maroon-800 sm:text-5xl">Send an enquiry</h1>
      <p className="mt-2 max-w-2xl text-ink-500">Four short steps. No account needed. We'll call you with a quotation.</p>

      <div className="mt-6">
        <EnquiryProgress steps={STEPS} current={step} onGoTo={goTo} />
      </div>

      <div className="mt-6 lg:grid lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-start lg:gap-8">
        <form ref={formRef} onSubmit={onSubmit} noValidate className="min-w-0 space-y-5">
          <h2 ref={headingRef} tabIndex={-1} className="scroll-mt-4 font-sans text-xl font-semibold text-ink-900 outline-none">
            {step + 1}. {STEPS[step]}
            {step === 2 && <span className="ml-2 text-base font-normal text-ink-400">(optional)</span>}
          </h2>

          {step === 0 && (
            <>
              <Card>
                <CardHeader title="Your event" />
                <CardBody>
                  <EventDetailsFields value={details} onChange={setDetails} errors={shown.details} />
                </CardBody>
              </Card>
              {functions.map((fn, i) => (
                <Card key={fn.key}>
                  <CardBody className="space-y-5">
                    <FunctionHeading fn={fn} index={i} onRemove={functions.length > 1 ? () => setFunctions((fs) => fs.filter((_, j) => j !== i)) : undefined} />
                    <FunctionBasics fn={fn} catalogue={catalogue} minDate={minDate} minGuests={estimate.parts[i].minGuests} errors={shown.functions?.[i]} onChange={(next) => updateFn(i, next)} />
                  </CardBody>
                </Card>
              ))}
              <Button type="button" variant="secondary" onClick={() => setFunctions((fs) => [...fs, nextFunction(fs)])} disabled={functions.length >= 20}>
                <Plus className="size-4" aria-hidden="true" />
                Add another function
              </Button>
            </>
          )}

          {step === 1 &&
            functions.map((fn, i) => (
              <Card key={fn.key}>
                <CardBody className="space-y-5">
                  <div>
                    <FunctionHeading fn={fn} index={i} />
                    <p className="mt-0.5 text-sm text-ink-500">{fnSummary(fn)}</p>
                  </div>
                  <PackageChooser
                    fn={fn}
                    catalogue={catalogue}
                    errors={shown.functions?.[i]}
                    onChange={(next) => updateFn(i, next)}
                    menuTools={
                      fn.package_id && (
                        <AiMenuPlanner
                          fn={fn}
                          pkg={catalogue.packages.find((p) => p.id === fn.package_id)}
                          details={details}
                          catalogue={catalogue}
                          state={planFor(fn.key)}
                          setState={setPlan(fn.key)}
                          onApply={(dishes) => updateFn(i, { ...fn, dishes })}
                        />
                      )
                    }
                  />
                  <FunctionEstimateLine estimate={estimate.parts[i]} />
                </CardBody>
              </Card>
            ))}

          {step === 2 &&
            functions.map((fn, i) => (
              <Card key={fn.key}>
                <CardBody className="space-y-5">
                  <div>
                    <FunctionHeading fn={fn} index={i} />
                    <p className="mt-0.5 text-sm text-ink-500">{fnSummary(fn)}</p>
                  </div>
                  <AddonChooser fn={fn} catalogue={catalogue} onChange={(next) => updateFn(i, next)} />
                  <FunctionNotes fn={fn} onChange={(next) => updateFn(i, next)} />
                </CardBody>
              </Card>
            ))}

          {step === LAST && (
            <>
              <Card>
                <CardHeader title="Your contact details" description="We use these only to reply to your enquiry." />
                <CardBody className="grid gap-4 sm:grid-cols-2">
                  <Field label="Your name" autoComplete="name" maxLength={120} value={contact.full_name} onChange={setC('full_name')} error={shown.contact?.full_name} />
                  <Field label="Phone" type="tel" autoComplete="tel" maxLength={20} value={contact.phone} onChange={setC('phone')} error={shown.contact?.phone} />
                  <Field label="Email" type="email" autoComplete="email" maxLength={254} value={contact.email} onChange={setC('email')} error={shown.contact?.email} />
                  <Field label="Company" optional autoComplete="organization" maxLength={150} value={contact.company_name} onChange={setC('company_name')} />
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Check your enquiry" />
                <CardBody>
                  <ReviewSummary details={details} functions={functions} catalogue={catalogue} onEdit={goTo} />
                </CardBody>
              </Card>
              <Turnstile onToken={setCaptcha} onError={() => setFailure('The security check could not load. Please refresh the page.')} resetKey={captchaReset} />
            </>
          )}

          {!isEmpty(shown) && <Alert tone="error">Please fix the highlighted fields{step === 1 ? ': choose a package for every function.' : '.'}</Alert>}
          {failure && <Alert tone="error">{failure}</Alert>}

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            {step > 0 ? (
              <Button type="button" variant="secondary" onClick={() => goTo(step - 1)} className="w-full sm:w-auto">
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back
              </Button>
            ) : (
              <span className="hidden sm:block" />
            )}
            {step < LAST ? (
              <Button type="submit" size="lg" className="w-full sm:w-auto">
                Continue
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            ) : (
              <Button type="submit" size="lg" loading={submitting} className="w-full sm:w-auto">
                Send enquiry
              </Button>
            )}
          </div>
        </form>

        <div className="hidden lg:sticky lg:top-6 lg:block">
          <EstimateSidePanel functions={functions} catalogue={catalogue} estimate={estimate} />
        </div>
      </div>

      <EstimateBottomBar functions={functions} catalogue={catalogue} estimate={estimate} />
    </div>
  )
}
