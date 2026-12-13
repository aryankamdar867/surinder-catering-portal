// Labels that mirror the database. Keys MUST match:
//   profiles.role CHECK                (20261211090000_staff_roles_audit.sql)
//   audit_log.action values written by its triggers and functions (same migration)

export const STAFF_ROLES = {
  admin: { label: 'Admin', tone: 'forest' },
  salesperson: { label: 'Salesperson', tone: 'gold' },
}

export const ACTOR_ROLES = {
  admin: 'Admin',
  salesperson: 'Salesperson',
  customer: 'Customer',
  service: 'Server',
  system: 'Database / SQL editor',
}

export const AUDIT_ACTIONS = {
  'staff.created': 'Staff account created',
  'staff.role_changed': 'Role changed',
  'staff.activated': 'Staff account activated',
  'staff.deactivated': 'Staff account deactivated',
  'enquiry.assigned': 'Enquiry assigned',
  'enquiry.reassigned': 'Enquiry reassigned',
  'enquiry.unassigned': 'Enquiry unassigned',
  'enquiry.status_changed': 'Enquiry status changed',
  'booking.status_changed': 'Booking status changed',
  'quotation.sent': 'Quotation sent (approved)',
  'quotation.accepted': 'Quotation accepted by customer',
  'quotation.rejected': 'Quotation declined by customer',
  'quotation.withdrawn': 'Quotation withdrawn',
  'quotation.expired': 'Quotation expired',
  'quotation.draft': 'Quotation back to draft',
  'quotation.version_sent': 'Quotation version sent',
  'pricing.dish_price_changed': 'Dish price changed',
}

/** Filter chips on the audit page: action prefix → label. */
export const AUDIT_FILTERS = [
  ['staff', 'Staff'],
  ['enquiry', 'Assignments & status'],
  ['booking', 'Bookings'],
  ['quotation', 'Quotations'],
  ['pricing', 'Pricing'],
]

export const auditActionLabel = (action) => AUDIT_ACTIONS[action] ?? action
