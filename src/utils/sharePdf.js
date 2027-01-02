// Sharing a PDF through the device's native share sheet (Web Share API level 2), with a
// plain-download fallback decided by the caller. No upload, no public link: the file goes
// straight from this page to the app the admin picks (e.g. WhatsApp).
// Browser objects are passed in so the unit tests can stand in for a phone or a desktop.

/** A File the share sheet accepts: PDF type and a .pdf name. */
export function pdfFile(blob, filename, FileImpl = globalThis.File) {
  const name = /\.pdf$/i.test(filename ?? '') ? filename : `${filename || 'quotation'}.pdf`
  return new FileImpl([blob], name, { type: 'application/pdf' })
}

/**
 * Whether this browser can share a PDF file with other apps. Feature-detected, never guessed from
 * the user agent: true on Android Chrome, iOS/iPadOS Safari, and desktop browsers with a system
 * share sheet (e.g. Chrome/Edge on Windows, Safari on macOS); false on most desktop Firefox/Linux.
 */
export function canSharePdf(nav = globalThis.navigator, FileImpl = globalThis.File) {
  try {
    if (typeof nav?.share !== 'function' || typeof nav?.canShare !== 'function' || typeof FileImpl !== 'function') return false
    return nav.canShare({ files: [new FileImpl(['%PDF-'], 'quotation.pdf', { type: 'application/pdf' })] }) === true
  } catch {
    return false
  }
}

/**
 * Opens the share sheet with the PDF and the message. Must be called straight from a click, with
 * the file already prepared, because browsers only allow sharing during a user gesture.
 * Resolves to:
 *  - 'shared'      the admin picked an app (the message still has to be sent there),
 *  - 'cancelled'   the admin closed the share sheet,
 *  - 'retry'       the browser refused because the tap expired: ask for another tap,
 *  - 'unsupported' the browser can't share this file: fall back to download + chat link.
 */
export async function sharePdf({ file, text, title, nav = globalThis.navigator }) {
  const data = { files: [file], text, title }
  try {
    if (typeof nav?.canShare === 'function' && !nav.canShare(data)) return 'unsupported'
    await nav.share(data)
    return 'shared'
  } catch (err) {
    if (err?.name === 'AbortError') return 'cancelled'
    if (err?.name === 'NotAllowedError') return 'retry'
    return 'unsupported'
  }
}
