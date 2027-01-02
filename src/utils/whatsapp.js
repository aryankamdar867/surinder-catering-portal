// Reusable helpers for opening a WhatsApp chat through a wa.me deep link. Nothing here sends a
// message: the link opens WhatsApp with the text filled in, and a person presses Send.
// Relative imports only, so the unit tests can load this file with plain Node.

/** Attributes for every link that opens WhatsApp: a new tab that can't reach back into this page. */
export const WHATSAPP_LINK_ATTRS = Object.freeze({ target: '_blank', rel: 'noopener noreferrer' })

/**
 * An Indian mobile number in wa.me form ("91" + 10 digits), or null if it isn't one.
 * Accepts spaces, brackets, dashes and dots, and the prefixes +91, 0091, 91 and a trunk 0:
 * "+91 (98765) 43210" → "919876543210", "098765-43210" → "919876543210".
 * Indian mobile numbers start with 6, 7, 8 or 9; landlines and short numbers are rejected.
 */
export function normaliseIndianMobile(raw) {
  if (raw === null || raw === undefined) return null
  let s = String(raw).trim().replace(/[\s().\- ]/g, '')
  if (s.startsWith('+')) s = s.slice(1)
  else if (s.startsWith('00')) s = s.slice(2)
  if (!/^\d+$/.test(s)) return null

  let national = null
  if (s.length === 10) national = s
  else if (s.length === 11 && s.startsWith('0')) national = s.slice(1)
  else if (s.length === 12 && s.startsWith('91')) national = s.slice(2)
  return national && /^[6-9]\d{9}$/.test(national) ? `91${national}` : null
}

/**
 * https://wa.me/<phone>?text=<message>, with the message URL-encoded (line breaks, ₹, emoji…).
 * `phone` must already be international digits only (e.g. from normaliseIndianMobile); returns
 * null otherwise, so a caller can never build a link to a wrong or partial number.
 */
export function buildWhatsAppLink(phone, message = '') {
  if (typeof phone !== 'string' || !/^[1-9]\d{7,14}$/.test(phone)) return null
  const text = String(message ?? '')
  return text ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : `https://wa.me/${phone}`
}

/** The first number in `candidates` that is a valid Indian mobile, in wa.me form; null if none is. */
export function firstValidMobile(...candidates) {
  for (const c of candidates) {
    const n = normaliseIndianMobile(c)
    if (n) return n
  }
  return null
}
