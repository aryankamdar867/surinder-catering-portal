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

/** Problems that stop submission, per function index. Mirrors the database's checks. */
export function validateFunctions(functions, { minDate }) {
  const errors = {}
  functions.forEach((f, i) => {
    const e = {}
    if (!f.name.trim()) e.name = 'Give this function a name.'
    if (!f.function_date) e.function_date = 'Choose a date.'
    else if (f.function_date < minDate) e.function_date = 'Choose a later date.'
    const g = Number(f.guest_count)
    if (!Number.isInteger(g) || g < 1 || g > 100000) e.guest_count = 'Enter the number of guests.'
    if (!f.package_id) e.package_id = 'Choose a package.'
    if (Object.keys(e).length) errors[i] = e
  })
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

