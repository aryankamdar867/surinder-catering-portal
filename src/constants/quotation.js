// Labels for quotation values. Keys MUST match the CHECK constraints in
// supabase/migrations/20261120090000_core_schema.sql (quotations, quotation_versions).

export const QUOTATION_STATUS = {
  draft: { label: 'Draft', tone: 'neutral' },
  sent: { label: 'Awaiting reply', tone: 'gold' },
  accepted: { label: 'Accepted', tone: 'success' },
  rejected: { label: 'Declined', tone: 'danger' },
  withdrawn: { label: 'Withdrawn', tone: 'neutral' },
  expired: { label: 'Expired', tone: 'neutral' },
}

/** What a customer can ask for. Keys match quotation_negotiations.request_types. */
export const REQUEST_TYPES = {
  price: { label: 'Better price', hint: 'A lower total for the same event' },
  menu: { label: 'Menu changes', hint: 'Swap, add or remove dishes' },
  guests: { label: 'Guest count', hint: 'A different number of guests' },
}

/** One line of the negotiation history. Keys match quotation_negotiations.kind, plus 'sent' for a version. */
export const NEGOTIATION_KINDS = {
  sent: 'Quotation sent',
  request: 'Changes requested',
  accept: 'Request accepted, revised quotation sent',
  counter: 'Counter-offer sent',
  reject: 'Request rejected, quotation unchanged',
  customer_accepted: 'Quotation accepted',
  customer_declined: 'Quotation declined',
  withdrawn: 'Quotation withdrawn',
}

/** Where a negotiation stands (see negotiationStatus() in utils/negotiation.js). */
export const NEGOTIATION_STATUS = {
  pending: { label: 'Request under review', tone: 'gold' },
  agreed: { label: 'Request accepted', tone: 'success' },
  countered: { label: 'Counter-offer sent', tone: 'gold' },
  rejected: { label: 'Request rejected', tone: 'danger' },
  closed_accepted: { label: 'Agreed', tone: 'success' },
  closed_declined: { label: 'Declined by customer', tone: 'danger' },
  closed_withdrawn: { label: 'Withdrawn', tone: 'neutral' },
}

export const PRICING_MODES = {
  itemised: { label: 'Itemised', hint: 'Each item priced by quantity' },
  per_person: { label: 'Per person', hint: 'One rate × guests; item prices optional' },
}

export const DISCOUNT_TYPES = {
  none: 'No discount',
  amount: 'Fixed amount (₹)',
  percent: 'Percentage (%)',
}

/** Common GST rates for catering in India. The owner always chooses; nothing is assumed. */
export const GST_PRESETS = [0, 5, 18]

/**
 * Status changes an owner can make by hand on the enquiry page (a subset of what
 * set_enquiry_status() in supabase/migrations/20261126090000_quotation_workflow.sql allows).
 * "Quoted" and "confirmed" only happen through the quotation itself. Declining and cancelling
 * are not offered on the enquiry page (removed at the owner's request, 2026-12-30); the database
 * still supports both statuses.
 */
export const ENQUIRY_ACTIONS = {
  submitted: ['under_review'],
  confirmed: ['completed'],
}

export const ENQUIRY_ACTION_COPY = {
  under_review: {
    label: 'Start review',
    title: 'Mark as under review?',
    message: 'The customer will see that you are working on their enquiry.',
    confirm: 'Mark under review',
    tone: 'primary',
  },
  completed: {
    label: 'Mark completed',
    title: 'Mark this event as completed?',
    message: 'Do this once the event has taken place.',
    confirm: 'Mark completed',
    tone: 'primary',
  },
}

export const ENQUIRY_CLOSE_COPY = {
  cancelled: {
    label: 'Cancel enquiry',
    title: 'Cancel this enquiry?',
    message: 'Moves this enquiry to Closed, withdraws any sent quotation, and notifies the customer.',
    confirm: 'Cancel enquiry',
    tone: 'danger',
  },
  declined: {
    label: 'Decline enquiry',
    title: 'Decline this enquiry?',
    message: 'Marks this enquiry as declined, withdraws any sent quotation, and notifies the customer.',
    confirm: 'Decline enquiry',
    tone: 'danger',
  },
}

/** Enquiry statuses grouped for the owner's list filters. */
export const ENQUIRY_FILTERS = [
  ['open', 'Needs action', ['submitted', 'under_review']],
  ['quoted', 'Awaiting customer', ['quoted']],
  ['confirmed', 'Confirmed', ['confirmed']],
  ['closed', 'Closed', ['completed', 'cancelled', 'declined']],
]
