// WhatsApp consent wording and labels. The rules are enforced by the database
// (supabase/migrations/20261203090000_whatsapp_consent.sql). Nothing sends messages yet.

export const WHATSAPP_CONSENT_TEXT =
  'Send me booking updates, quotations, payment confirmations and event reminders on WhatsApp'

// Mirrors the CHECK constraint on profiles.whatsapp_consent_source.
export const WHATSAPP_SOURCES = {
  registration: 'Registration form',
  enquiry: 'Enquiry form',
  profile: 'Profile page',
}

/** Current consent of a profile row: { key, label, tone }. Anything but an explicit opt-in is "no". */
export function whatsappStatus(profile) {
  if (profile?.whatsapp_opt_in === true) return { key: 'opted_in', label: 'Opted in', tone: 'forest' }
  if (profile?.whatsapp_withdrawn_at) return { key: 'withdrawn', label: 'Withdrawn', tone: 'burgundy' }
  return { key: 'not_opted_in', label: 'Not opted in', tone: 'neutral' }
}
