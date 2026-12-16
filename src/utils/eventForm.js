import { PENDING_PRICING } from '@/constants/packages.js'
// Builder state helpers shared by the public enquiry form and the staff event form.

let keySeq = 0
export const newFunction = (overrides = {}) => ({
  key: `f${++keySeq}`,
  name: '',
  function_date: '',
  function_time: '',
  guest_count: '',
  food_preference: 'veg',
  segment: 'standard',
  package_id: '',
  notes: '',
  dishes: [],
  addons: [],
  ...overrides,
})

/** A new function that copies the previous one's preference, package and date. */
export const nextFunction = (functions) =>
  newFunction({ food_preference: functions.at(-1)?.food_preference ?? 'veg', package_id: functions.at(-1)?.package_id ?? '', function_date: functions.at(-1)?.function_date ?? '' })

// Per-function checks, split by the enquiry form's steps. Each returns { [index]: { field: message } }.
function collect(functions, check) {
  const errors = {}
  functions.forEach((f, i) => {
    const e = check(f)
    if (Object.keys(e).length) errors[i] = e
  })
  return errors
}

/** Step 1: name, date and guests. */
export const validateFunctionBasics = (functions, { minDate }) =>
  collect(functions, (f) => {
    const e = {}
    if (!f.name.trim()) e.name = 'Give this function a name.'
    if (!f.function_date) e.function_date = 'Choose a date.'
    else if (f.function_date < minDate) e.function_date = 'Choose a later date.'
    const g = Number(f.guest_count)
    if (f.guest_count === '' || f.guest_count === null) e.guest_count = 'Enter the number of guests.'
    else if (!Number.isInteger(g) || g < 1) e.guest_count = 'Enter a whole number of guests.'
    else if (g > 100000) e.guest_count = 'Enter at most 100,000 guests.'
    return e
  })

/** Step 2: a package for every function. */
export const validateFunctionPackages = (functions) => collect(functions, (f) => (f.package_id ? {} : { package_id: 'Choose a package for this function.' }))

/** Problems that stop submission, per function index. Mirrors the database's checks. */
export function validateFunctions(functions, { minDate }) {
  const basics = validateFunctionBasics(functions, { minDate })
  const packages = validateFunctionPackages(functions)
  const errors = {}
  for (const i of new Set([...Object.keys(basics), ...Object.keys(packages)])) errors[i] = { ...basics[i], ...packages[i] }
  return errors
}

export const emptyEventDetails = () => ({ event_type: '', event_type_other: '', venue_name: '', venue_address: '', service_type: 'buffet', dietary_requirements: '', special_instructions: '' })

export function validateEventDetails(v) {
  const e = {}
  if (!v.event_type) e.event_type = 'Choose the type of event.'
  if (v.event_type === 'other' && !v.event_type_other.trim()) e.event_type_other = 'Describe the event.'
  if (!v.venue_name.trim()) e.venue_name = 'Enter the event location.'
  return e
}

/** Which queue an event is in, from the salesperson's point of view. */
export function stageOf(e) {
  const q = e.quotations?.[0]
  if (e.status === 'confirmed' || e.status === 'completed') return 'final'
  if (['cancelled', 'declined'].includes(e.status)) return 'closed'
  if (!q) return 'new'
  if (q.approval_status === 'pending_approval') return 'pending_approval'
  if (['changes_requested', 'rejected'].includes(q.approval_status)) return 'action'
  if (q.approval_status === 'approved' && q.status === 'sent') return 'approved'
  return 'draft'
}


/** Owner's work queues across every salesperson. */
export function queueOf(e) {
  const q = e.quotations?.[0]
  const draft = q?.versions?.find((v) => v.status === 'draft')
  if (e.status === 'confirmed') return 'final'
  if (['completed', 'cancelled', 'declined'].includes(e.status)) return 'closed'
  if (!q) return e.status === 'submitted' ? 'new' : 'no_quote'
  if (q.approval_status === 'pending_approval') return draft?.pricing_pending ? 'pricing' : 'pending'
  if (q.approval_status === 'changes_requested') return 'changes'
  if (q.approval_status === 'rejected') return 'rejected'
  if (draft?.pricing_pending) return 'pricing'
  if (q.approval_status === 'approved' && q.status === 'sent') return 'approved'
  return 'draft'
}

export const QUEUES = [
  ['new', 'New enquiries'],
  ['pending', 'Pending approval'],
  ['pricing', PENDING_PRICING],
  ['changes', 'Changes requested'],
  ['rejected', 'Rejected'],
  ['draft', 'Drafts'],
  ['approved', 'Approved & sent'],
  ['final', 'Final events'],
]

