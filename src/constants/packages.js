// Labels mirroring the database CHECK constraints of the upgrade migrations
// (20261212090000 … 20261212090400). Keys MUST match the database values.

export const FOOD_PREFERENCES = {
  veg: { label: 'Veg', short: 'Veg' },
  non_veg: { label: 'Non-Veg', short: 'Non-Veg' },
  both: { label: 'Mixed (Veg + Non-Veg)', short: 'Veg + Non-Veg' },
}

// Package code to badge "Most popular" on the Packages page (e.g. 'medium'). null = no badge.
export const POPULAR_PACKAGE_CODE = 'medium'

export const SEGMENTS = {
  standard: 'Standard',
  corporate: 'Corporate',
  small_event: 'Small event',
}

export const ADDON_METHODS = {
  fixed: 'Fixed price',
  per_guest: 'Per guest',
  per_function: 'Per function',
  custom: 'Admin-defined price',
  free: 'Free / included',
}

export const EVENT_SOURCES = {
  account: 'Customer account',
  public: 'Website',
  walk_in: 'Walk-in',
  phone: 'Phone',
  admin: 'Admin',
}

// quotations.approval_status
export const APPROVAL_STATUS = {
  draft: { label: 'Draft', tone: 'neutral' },
  pending_approval: { label: 'Pending approval', tone: 'gold' },
  changes_requested: { label: 'Changes requested', tone: 'danger' },
  rejected: { label: 'Rejected by admin', tone: 'danger' },
  approved: { label: 'Approved & sent', tone: 'success' },
}

export const REVIEW_ACTIONS = {
  submitted: 'Submitted for approval',
  changes_requested: 'Changes requested',
  rejected: 'Rejected',
  approved: 'Approved & sent',
  marked_final: 'Marked Final',
}

export const PAYMENT_METHODS = {
  cash: 'Cash',
  upi: 'UPI',
  bank_transfer: 'Bank transfer',
  cheque: 'Cheque',
  card: 'Card',
  other: 'Other',
}

// Team-facing (Admin / Sales) label for a quotation that still has unpriced items.
export const PENDING_PRICING = 'Pending admin pricing'
// Customer-facing: shown only once a chosen package or add-on really has no price.
export const PRICE_IN_QUOTATION = 'We’ll confirm this price in your quotation'
export const TENTATIVE_TEXT = 'TENTATIVE QUOTATION – SUBJECT TO ADMIN APPROVAL'
