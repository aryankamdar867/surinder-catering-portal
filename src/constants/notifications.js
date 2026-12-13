import { Bell, CalendarClock, CircleCheck, CircleX, ClipboardCheck, ClipboardList, FilePen, FileText, HandCoins, Inbox, IndianRupee } from 'lucide-react'

// Icon and colour per notification type. Keys MUST match the CHECK constraint on
// public.notifications.type in supabase/migrations/20261120090000_core_schema.sql
// (extended in 20261204090000_quotation_negotiation.sql).
export const NOTIFICATION_TYPES = {
  enquiry_submitted: { icon: Inbox, tone: 'forest' },
  enquiry_status_changed: { icon: ClipboardList, tone: 'gold' },
  quotation_sent: { icon: FileText, tone: 'forest' },
  quotation_revised: { icon: FilePen, tone: 'gold' },
  quotation_accepted: { icon: CircleCheck, tone: 'forest' },
  quotation_rejected: { icon: CircleX, tone: 'burgundy' },
  quotation_negotiation: { icon: HandCoins, tone: 'gold' },
  quotation_review: { icon: ClipboardCheck, tone: 'gold' },
  payment_recorded: { icon: IndianRupee, tone: 'forest' },
  event_reminder: { icon: CalendarClock, tone: 'gold' },
  general: { icon: Bell, tone: 'neutral' },
}

/** Button text for a notification's (in-app) link. */
export function notificationActionLabel(link) {
  if (/\/quotations\/./.test(link)) return 'View quotation'
  if (/\/enquiries\/./.test(link)) return 'View enquiry'
  return 'View details'
}

export const notificationMeta = (type) => NOTIFICATION_TYPES[type] ?? NOTIFICATION_TYPES.general
