import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import PDFDocument from 'pdfkit'
import { BUSINESS } from '../../src/constants/business.js'
import { PRICING_UNITS, QUANTITY_UNITS } from '../../src/constants/catalogue.js'
import { EVENT_TYPES, SERVICE_TYPES } from '../../src/constants/enquiry.js'

const FOOD_PREFERENCES = { veg: 'Veg', non_veg: 'Non-Veg', both: 'Veg + Non-Veg' }

// Builds the quotation PDF (A4) from rows read with the caller's own Supabase token.
// Every amount printed is the value saved by the database; nothing is recalculated here.
// Files under api/_lib and api/_fonts are not routes (Vercel ignores _-prefixed paths).

// --- Formatting helpers (exported for tests) ---------------------------------

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const formatINR = (value) => (Number.isFinite(Number(value)) ? inr.format(Number(value)) : '—')

const qtyFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 })
export const formatQty = (n) => qtyFormat.format(Number(n))

const longDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
/** YYYY-MM-DD → "14 February 2027" (no timezone shift). */
export function formatIsoDate(iso) {
  if (!iso) return '—'
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number)
  return longDate.format(new Date(Date.UTC(y, m - 1, d)))
}

const istDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })
const istDateTime = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
})
export const formatTimestamp = (ts) => (ts ? istDate.format(new Date(ts)) : '—')

/** "18:30:00" → "6:30 pm" */
export function formatTime(value) {
  if (!value) return null
  const [h, min] = value.split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(min).padStart(2, '0')} ${h >= 12 ? 'pm' : 'am'}`
}

export const todayInIndia = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now)

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function belowHundred(n) {
  if (n < 20) return ONES[n]
  return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '')
}
function belowThousand(n) {
  const h = Math.floor(n / 100)
  const rest = n % 100
  return [h ? `${ONES[h]} Hundred` : '', rest ? belowHundred(rest) : ''].filter(Boolean).join(' ')
}
/** Whole number in the Indian system (crore, lakh, thousand). */
function integerInWords(n) {
  if (n === 0) return 'Zero'
  const parts = []
  const crore = Math.floor(n / 1e7)
  if (crore) parts.push(`${integerInWords(crore)} Crore`)
  let rest = n % 1e7
  const lakh = Math.floor(rest / 1e5)
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`)
  rest %= 1e5
  const thousand = Math.floor(rest / 1000)
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`)
  rest %= 1000
  if (rest) parts.push(belowThousand(rest))
  return parts.join(' ')
}
/** 123456.5 → "Rupees One Lakh Twenty-Three Thousand Four Hundred Fifty-Six and Fifty Paise Only" */
export function amountInWords(value) {
  const paiseTotal = Math.round(Math.abs(Number(value)) * 100)
  const rupees = Math.floor(paiseTotal / 100)
  const paise = paiseTotal % 100
  return `Rupees ${integerInWords(rupees)}${paise ? ` and ${belowHundred(paise)} Paise` : ''} Only`
}

/** Items grouped by category in their saved order (same rule as src/utils/quotation.js). */
export function groupItems(items) {
  const groups = new Map()
  for (const item of [...items].sort((a, b) => a.sort_order - b.sort_order)) {
    const name = item.category_name || 'Other items'
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push(item)
  }
  return [...groups].map(([name, list]) => ({ name, items: list }))
}

/**
 * What the PDF should say about this version's state. `watermark` is printed across
 * every page; `banner` is a line under the title.
 */
export const TENTATIVE_TEXT = 'TENTATIVE QUOTATION – SUBJECT TO ADMIN APPROVAL'

export function versionState(quotation, version, today = todayInIndia()) {
  const isCurrent = quotation.current_version_id === version.id
  // Every draft is unapproved: it is a tentative quotation, never a final offer.
  if (version.status === 'draft')
    return { watermark: 'TENTATIVE', banner: TENTATIVE_TEXT, tone: 'bad', tentative: true }
  if (version.status === 'superseded' || !isCurrent)
    return { watermark: 'SUPERSEDED', banner: 'Superseded: this version was replaced by a later revision.', tone: 'muted' }
  switch (quotation.status) {
    case 'accepted':
      return { banner: `Accepted by the customer on ${formatTimestamp(quotation.responded_at)}.`, tone: 'good' }
    case 'rejected':
      return { watermark: 'DECLINED', banner: `Declined by the customer on ${formatTimestamp(quotation.responded_at)}.`, tone: 'bad' }
    case 'withdrawn':
      return { watermark: 'WITHDRAWN', banner: 'Withdrawn: this quotation is no longer on offer.', tone: 'bad' }
    default:
      if (version.valid_until && version.valid_until < today)
        return { watermark: 'EXPIRED', banner: `Expired on ${formatIsoDate(version.valid_until)}. Please contact us for an updated quotation.`, tone: 'bad' }
      return { banner: null }
  }
}

export const pdfFilename = (quotation, version) =>
  `${quotation.quotation_number}${version.version_number > 1 ? `-v${version.version_number}` : ''}${version.status === 'draft' ? '-tentative' : ''}.pdf`
    .replace(/[^A-Za-z0-9._-]/g, '_')

// --- Fonts ----------------------------------------------------------------------

function fontPath(file) {
  const candidates = [
    fileURLToPath(new URL(`../_fonts/${file}`, import.meta.url)),
    path.join(process.cwd(), 'api', '_fonts', file),
  ]
  const found = candidates.find((p) => fs.existsSync(p))
  if (!found) throw new Error(`Font ${file} not found`)
  return found
}


function assetPath(file) {
  const candidates = [
    fileURLToPath(new URL(`../_assets/${file}`, import.meta.url)),
    path.join(process.cwd(), 'api', '_assets', file),
  ]
  const found = candidates.find((p) => fs.existsSync(p))
  if (!found) throw new Error(`Asset ${file} not found`)
  return found
}

// --- Rendering --------------------------------------------------------------------
//
// Layout follows the company's own quotation letterhead: black header band with an orange
// swoosh, logo and name; a letter ("To", subject, salutation); a bordered DATE / PARTICULARS /
// NO. OF PAX / RATE / AMOUNT table; the total in words; then "Note" bullets and the sign-off.
// A large "Surinder Caterers" watermark runs diagonally behind every page.

const C = {
  black: '#000000', orange: '#e46c0a', white: '#ffffff', ink: '#111111', muted: '#555555',
  watermark: '#c8c8c8', good: '#1f6b3a', bad: '#a4262c', grey: '#6b6b6b',
}
const SIDE = 36 // left/right margin, as on the letterhead
const NO_LIGATURES = { liga: false, clig: false, dlig: false }

// "1 guest", "2 guests", "0.5 kg"
const SINGULAR = { guests: 'guest', plates: 'plate', pieces: 'piece', litres: 'litre', trays: 'tray', counters: 'counter' }
export function unitLabel(pricingUnit, quantity) {
  const plural = QUANTITY_UNITS[pricingUnit] ?? ''
  return Number(quantity) === 1 ? (SINGULAR[plural] ?? plural) : plural
}

/** Indian digit grouping without the currency sign, as on the letterhead: 140000 → "1,40,000". */
const amount0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })
const amount2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export function formatAmount(value) {
  const n = value === null || value === undefined || value === '' ? NaN : Number(value)
  if (!Number.isFinite(n)) return '—'
  return Math.round(n * 100) % 100 === 0 ? amount0.format(n) : amount2.format(n)
}

/** YYYY-MM-DD (or a timestamp, read in India time) → "14/02/2027". */
export function formatShortDate(value) {
  if (!value) return '—'
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? String(value) : todayInIndia(new Date(value))
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

/**
 * The payment note for the standard terms. With an advance set on the quotation it uses the
 * saved advance and balance amounts, so it can never contradict them; otherwise the company's
 * usual wording.
 */
export function advanceTerm(version) {
  if (Number(version?.advance_amount) > 0) {
    const balance = Number(version.balance_amount) > 0 ? ` Balance of ${formatAmount(version.balance_amount)} on the day of the event.` : ''
    return `Advance of ${formatAmount(version.advance_amount)} to be given prior to the event.${balance}`
  }
  return BUSINESS.defaultAdvanceTerm ?? null
}

/**
 * Note bullets: the version's own terms, one bullet per line (leading "-", "*", "•" or "1."
 * removed); or, when it has none, the company's standard terms with the payment note filled in.
 */
export function termsToBullets(terms, version) {
  if (!terms || !String(terms).trim()) {
    return (BUSINESS.standardTerms ?? []).map((t) => (t === '{advance}' ? advanceTerm(version) : t)).filter(Boolean)
  }
  return String(terms)
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•·]|\d+[.)])\s*/, '').trim())
    .filter(Boolean)
}

const present = (...values) => values.filter((v) => v !== null && v !== undefined && String(v).trim() !== '')

/**
 * @param {{ quotation, version, enquiry, event }} data  rows as returned by Supabase
 * @returns {Promise<Buffer>}
 */
export function renderQuotationPdf({ quotation, version, enquiry, event }, { now = new Date() } = {}) {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 48, bottom: 56, left: SIDE, right: SIDE },
    bufferPages: true,
    autoFirstPage: false,
    info: {
      Title: `Quotation ${quotation.quotation_number}${version.version_number > 1 ? ` (revision ${version.version_number})` : ''}`,
      Author: BUSINESS.name,
      Subject: `Quotation for ${enquiry?.contact_name ?? 'customer'}`,
      Creator: `${BUSINESS.name} portal`,
      CreationDate: now,
    },
  })
  doc.registerFont('regular', fontPath('NotoSans-Regular.ttf'))
  doc.registerFont('bold', fontPath('NotoSans-Bold.ttf'))

  const chunks = []
  doc.on('data', (c) => chunks.push(c))
  const done = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })

  const state = versionState(quotation, version, todayInIndia(now))
  const perPerson = version.pricing_mode === 'per_person'
  const items = [...(version.items ?? [])].sort((a, b) => a.sort_order - b.sort_order)

  const text = (str, x, y, opts = {}) => {
    const { font = 'regular', size = 10, color = C.ink, ...rest } = opts
    // No ligatures: with them, copied/searched text loses letters ("staff" → "staf").
    doc.font(font).fontSize(size).fillColor(color).text(str, x, y, { features: NO_LIGATURES, ...rest })
  }
  const heightOf = (str, width, { font = 'regular', size = 10 } = {}) =>
    doc.font(font).fontSize(size).heightOfString(str, { width, features: NO_LIGATURES })

  // ---- Page furniture -------------------------------------------------------------------
  let W = 0
  let H = 0
  let pageIndex = 0
  const left = SIDE
  /** Lowest y content may reach on the current page (page 1 has the footer band). */
  const bottom = () => (pageIndex === 1 ? 772 : H - 56)

  function drawWatermark() {
    const word = state.tentative ? TENTATIVE_TEXT : BUSINESS.name
    doc.font(state.tentative ? 'bold' : 'regular').fontSize(1)
    const size = (state.tentative ? 700 : 610) / doc.widthOfString(word, { features: NO_LIGATURES })
    doc.fontSize(size)
    const w = doc.widthOfString(word, { features: NO_LIGATURES })
    const cx = W / 2 + 4
    const cy = H / 2 + 10
    doc.save()
    doc.rotate(-45, { origin: [cx, cy] })
    doc.fillColor(state.tentative ? C.bad : C.watermark).fillOpacity(state.tentative ? 0.16 : 0.55)
    doc.text(word, cx - w / 2, cy - size * 0.62, { width: w + 4, lineBreak: false, features: NO_LIGATURES })
    doc.restore()
    doc.fillOpacity(1)
  }

  function drawLetterhead() {
    // Black band whose lower edge curves up to the right, then the orange swoosh under it.
    doc.save()
    doc.moveTo(0, 0).lineTo(W, 0).lineTo(W, 106)
      .bezierCurveTo(W * 0.62, 106, W * 0.3, 118, 0, 127).closePath().fill(C.black)
    doc.moveTo(0, 127).bezierCurveTo(W * 0.3, 118, W * 0.62, 106, W, 106)
      .lineTo(W, 119).bezierCurveTo(W * 0.62, 120, W * 0.3, 132, 0, 144).closePath().fill(C.orange)
    doc.restore()

    doc.image(assetPath('logo.png'), 36, 34, { fit: [70, 74] })

    const nameX = 128
    const [first, ...rest] = BUSINESS.name.toUpperCase().split(' ')
    text(first, nameX, 24, { font: 'bold', size: 31, color: C.orange, lineBreak: false, continued: rest.length > 0, characterSpacing: 0.5 })
    if (rest.length) text(`  ${rest.join(' ')}`, undefined, undefined, { font: 'bold', size: 31, color: C.white, lineBreak: false, characterSpacing: 0.5 })
    if (BUSINESS.address) text(BUSINESS.address, nameX + 1, 63, { font: 'bold', size: 10.5, color: C.white, width: W - nameX - 30, lineBreak: false, characterSpacing: 0.3 })
    if (BUSINESS.phone) {
      text('Mobile : ', nameX + 1, 82, { font: 'bold', size: 10.5, color: C.orange, lineBreak: false, continued: true })
      text(BUSINESS.phone, undefined, undefined, { font: 'bold', size: 10.5, color: C.white, lineBreak: false, characterSpacing: 0.3 })
    }
    const contact = present(BUSINESS.email, BUSINESS.website, BUSINESS.gstin && `GSTIN: ${BUSINESS.gstin}`).join('   ·   ')
    if (contact) text(contact, nameX + 1, 99, { size: 8, color: '#d9d9d9', width: W - nameX - 30, lineBreak: false })
  }

  function drawStatusStamp(x, y) {
    if (!state.watermark) return
    const color = state.tone === 'bad' ? C.bad : C.grey
    doc.font('bold').fontSize(15)
    const w = doc.widthOfString(state.watermark, { characterSpacing: 2 }) + 22
    doc.save()
    doc.rotate(-8, { origin: [x + w / 2, y + 13] })
    doc.roundedRect(x, y, w, 27, 3).lineWidth(1.8).strokeColor(color).strokeOpacity(0.85).stroke()
    doc.fillColor(color).fillOpacity(0.85)
    doc.text(state.watermark, x + 11, y + 4.5, { lineBreak: false, characterSpacing: 2, features: NO_LIGATURES })
    doc.restore()
    doc.fillOpacity(1).strokeOpacity(1)
  }

  doc.on('pageAdded', () => {
    pageIndex += 1
    W = doc.page.width
    H = doc.page.height
    drawWatermark()
    if (pageIndex === 1) {
      drawLetterhead()
      doc.y = 160
    } else {
      drawStatusStamp(W - SIDE - 130, 18)
      doc.y = doc.page.margins.top
    }
    doc.x = left
  })
  doc.addPage()
  const width = W - SIDE * 2
  const right = left + width
  const ensure = (h) => {
    if (doc.y + h > bottom()) doc.addPage()
  }

  // ---- Reference and date ------------------------------------------------------------------
  const ref = `${quotation.quotation_number}${version.version_number > 1 ? ` (Rev. ${version.version_number})` : ''}`
  text(`Ref :- ${ref}`, left, 160, { size: 10, width: width / 2 })
  text(`Date :- ${formatShortDate(version.sent_at ?? now)}`, left + width / 2, 160, { size: 10, width: width / 2 - 8, align: 'right' })
  drawStatusStamp(right - 140, 182)

  // ---- Status banner (draft, superseded, accepted, declined …) -----------------------------
  let y = 188
  if (state.banner) {
    const color = { good: C.good, bad: C.bad }[state.tone] ?? C.grey
    text(state.banner, left, y, { font: 'bold', size: 9.5, color, width: width - 170 })
    y = doc.y + 4
  }

  // ---- To ------------------------------------------------------------------------------------
  y = Math.max(y + 8, 222)
  text('To', left, y, { size: 10.5 })
  const toLines = present(
    enquiry?.contact_name && `${enquiry.contact_name}${enquiry?.company_name ? ',' : '.'}`,
    enquiry?.company_name && `${enquiry.company_name}.`,
    enquiry?.address,
    present(enquiry?.contact_phone, enquiry?.contact_email).join('  |  '),
    enquiry?.gst_number && `GSTIN: ${enquiry.gst_number}`,
  )
  doc.y += 9
  for (const [i, line] of toLines.entries()) text(line, left, doc.y + (i ? 1 : 0), { size: 10.5, width: width * 0.62 })

  // ---- Subject ---------------------------------------------------------------------------------
  const eventName = event ? (event.event_type === 'other' ? event.event_type_other : EVENT_TYPES[event.event_type]) : null
  const when = event?.event_date ? ` to be held on ${formatShortDate(event.event_date)}${event.event_time ? `, ${formatTime(event.event_time)}` : ''}` : ''
  const where = event?.venue_name ? ` at ${event.venue_name}` : ''
  const subject = ` :- Quotation for Catering event${eventName ? ` (${eventName})` : ''}${when}${where}`
  doc.y += 26
  // Centred like the letterhead when it fits on one line; otherwise wraps back under "Subject".
  doc.font('bold').fontSize(10.5)
  const fullW = doc.widthOfString('Subject', { features: NO_LIGATURES }) + doc.font('regular').widthOfString(subject, { features: NO_LIGATURES })
  const subjX = fullW < width - 60 ? left + (width - fullW) / 2 : left + 30
  text('Subject', subjX, doc.y, { font: 'bold', size: 10.5, underline: true, continued: true, width: right - subjX - 30 })
  text(subject, { size: 10.5, underline: false, width: right - subjX - 30 })

  // ---- Salutation ----------------------------------------------------------------------------
  text('Respected Sir/Madam,', left, doc.y + 16, { size: 10.5 })
  const service = event?.service_type ? SERVICE_TYPES[event.service_type]?.label : null
  const guests = `${formatQty(version.guest_count)} guests`
  text(`Given below is the quotation for the event${service ? ` (${service.toLowerCase()}, ${guests})` : ` (${guests})`} :-`, left + 2, doc.y + 12, { size: 10.5, width })
  doc.y += 12

  // ---- Table -----------------------------------------------------------------------------------
  const paxOnly = version.pricing_mode === 'package' || perPerson || items.every((it) => ['per_person', 'per_plate'].includes(it.pricing_unit))
  const cols = [
    { key: 'date', label: 'DATE', w: 92 },
    { key: 'particulars', label: 'PARTICULARS', w: 155 },
    { key: 'qty', label: paxOnly ? 'NO. OF PAX' : 'QUANTITY', w: 84 },
    { key: 'rate', label: 'RATE', w: 92 },
    { key: 'amount', label: 'AMOUNT', w: width - 92 - 155 - 84 - 92 },
  ]
  const colX = cols.map((_, i) => left + cols.slice(0, i).reduce((s, c) => s + c.w, 0))
  const PAD = 5
  const SIZE = 10
  const line = (x1, y1, x2, y2) => doc.moveTo(x1, y1).lineTo(x2, y2).lineWidth(0.75).strokeColor(C.black).stroke()

  const drawHeaderRow = () => {
    const top = doc.y
    const h = 18
    line(left, top, right, top)
    cols.forEach((c, i) => text(c.label, colX[i] + PAD, top + 3, { font: 'bold', size: SIZE, width: c.w - PAD * 2, align: 'center', underline: true, lineBreak: false }))
    for (const x of [...colX, right]) line(x, top, x, top + h)
    line(left, top + h, right, top + h)
    doc.y = top + h
  }

  // Item rows: the event date sits in the first row and its cell spans the rows below it
  // (no inner lines in the DATE column), as on the letterhead.
  const eventDate = event?.event_date ? formatShortDate(event.event_date) : ''
  const rows = perPerson
    ? [{
        particulars: present(eventName ?? 'Catering', service).join(' – ').toUpperCase(),
        qty: formatQty(version.guest_count),
        rate: formatAmount(version.per_person_rate),
        amount: formatAmount(version.subtotal),
      }]
    : items.map((it) => ({
        particulars: it.dish_name,
        qty: paxOnly ? formatQty(it.quantity) : `${formatQty(it.quantity)} ${unitLabel(it.pricing_unit, it.quantity)}`.trim(),
        rate: it.unit_price === null
          ? 'On request'
          : paxOnly ? formatAmount(it.unit_price) : `${formatAmount(it.unit_price)} ${PRICING_UNITS[it.pricing_unit] ?? ''}`.trim(),
        amount: it.unit_price === null ? '—' : formatAmount(it.line_total),
      }))

  // Package quotations: one row per function (its own date), then its add-ons and any adjustment.
  const packageMode = version.pricing_mode === 'package'
  const functions = [...(version.functions ?? [])].sort((a, b) => a.sort_order - b.sort_order)
  if (packageMode) {
    rows.length = 0
    for (const f of functions) {
      const pref = FOOD_PREFERENCES[f.food_preference] ?? ''
      rows.push({
        date: formatShortDate(f.function_date),
        particulars: `${f.name.toUpperCase()} – ${f.package_name ?? 'Package'}${pref ? ` (${pref})` : ''}`
          + (f.billable_guests > f.guest_count ? `\n${formatQty(f.guest_count)} guests, billed at minimum ${formatQty(f.billable_guests)}` : ''),
        qty: formatQty(f.billable_guests),
        rate: f.rate === null ? 'Pending' : formatAmount(f.rate),
        amount: f.package_amount === null ? '—' : formatAmount(f.package_amount),
      })
      for (const l of [...(f.lines ?? [])].sort((a, b) => a.sort_order - b.sort_order)) {
        const free = Number(l.unit_price) === 0
        rows.push({
          particulars: `+ ${l.name}`,
          qty: l.pricing_method === 'per_guest' ? formatQty(f.guest_count) : formatQty(l.quantity),
          rate: l.unit_price === null ? 'Pending' : free ? (l.is_included ? 'Included' : 'Free') : formatAmount(l.unit_price),
          amount: l.amount === null ? '—' : free ? '—' : formatAmount(l.amount),
        })
      }
      if (Number(f.adjustment)) rows.push({ particulars: `Adjustment${f.adjustment_note ? ` – ${f.adjustment_note}` : ''}`, qty: '', rate: '', amount: formatAmount(f.adjustment) })
    }
  }

  const rowHeight = (r) =>
    Math.max(
      heightOf(r.particulars, cols[1].w - PAD * 2, { size: SIZE }),
      heightOf(r.rate, cols[3].w - PAD * 2, { size: SIZE }),
      heightOf(r.label ?? '', cols[3].w - PAD * 2, { font: 'bold', size: SIZE }),
    ) + 4

  ensure(18 + rowHeight(rows[0] ?? { particulars: '', rate: '' }) + 4)
  drawHeaderRow()
  let dateShown = false
  for (const [i, r] of rows.entries()) {
    const h = rowHeight(r)
    if (doc.y + h > bottom()) {
      line(left, doc.y, colX[1], doc.y) // close the DATE cell before the break
      doc.addPage()
      drawHeaderRow()
      dateShown = false
    }
    const top = doc.y
    if (packageMode ? r.date : !dateShown && eventDate) {
      text(packageMode ? r.date : eventDate, colX[0] + PAD, top + 2, { font: 'bold', size: SIZE, underline: true, width: cols[0].w - PAD * 2, lineBreak: false })
      dateShown = true
    }
    text(r.particulars, colX[1] + PAD, top + 2, { size: SIZE, width: cols[1].w - PAD * 2, align: 'center' })
    text(r.qty, colX[2] + PAD, top + 2, { size: SIZE, width: cols[2].w - PAD * 2, align: 'center' })
    text(r.rate, colX[3] + PAD, top + 2, { size: SIZE, width: cols[3].w - PAD * 2, align: 'center' })
    text(r.amount, colX[4] + PAD, top + 2, { size: SIZE, width: cols[4].w - PAD * 2, align: 'right' })
    for (const x of [...colX, right]) line(x, top, x, top + h)
    const last = i === rows.length - 1 || (packageMode && rows[i + 1]?.date)
    line(last ? left : colX[1], top + h, right, top + h)
    doc.y = top + h
  }

  // Summary rows: label in the RATE column, amount in AMOUNT; the final one is the total.
  const charges = version.additional_charges ?? []
  const hasGst = Number(version.gst_rate) > 0
  const hasDiscount = Number(version.discount_amount) > 0
  const summary = [
    (charges.length || hasDiscount || hasGst) && { label: 'Sub Total', value: formatAmount(version.subtotal) },
    ...charges.map((c) => ({ label: c.label, value: formatAmount(c.amount) })),
    hasDiscount && {
      label: version.discount_type === 'percent' ? `Discount (${Number(version.discount_value)}%)` : 'Discount',
      value: `− ${formatAmount(version.discount_amount)}`,
    },
    hasGst && { label: `GST (${Number(version.gst_rate)}%)`, value: formatAmount(version.gst_amount) },
    { label: 'Total Amount', value: formatAmount(version.total_amount), total: true },
  ].filter(Boolean)
  for (const s of summary) {
    const font = s.total ? 'bold' : 'regular'
    const h = Math.max(heightOf(s.label, cols[3].w - PAD * 2, { font, size: SIZE }), heightOf(s.value, cols[4].w - PAD * 2, { font, size: SIZE })) + 4
    if (doc.y + h > bottom()) {
      doc.addPage()
      line(left, doc.y, right, doc.y)
    }
    const top = doc.y
    text(s.label, colX[3] + PAD, top + 2, { font, size: SIZE, width: cols[3].w - PAD * 2, align: 'center', underline: Boolean(s.total) })
    text(s.value, colX[4] + PAD, top + 2, { font, size: SIZE, width: cols[4].w - PAD * 2, align: 'right', underline: Boolean(s.total) })
    for (const x of [...colX, right]) line(x, top, x, top + h)
    line(left, top + h, right, top + h)
    doc.y = top + h
  }

  // ---- In words, advance ------------------------------------------------------------------------
  const words = `${amountInWords(version.total_amount)}.`
  ensure(30 + heightOf(words, width - 70, { font: 'bold', size: 10.5 }))
  doc.y += 24
  const wy = doc.y
  text('In Words ', left, wy, { font: 'bold', size: 10.5, underline: true, continued: true, width })
  text(`:- ${words}`, { font: 'bold', size: 10.5, underline: false, width })
  if (packageMode) {
    doc.y += 6
    text('All package rates are inclusive of GST. Standard service staff, serving ware and buffet setup are included.', left, doc.y, { size: 9.5, color: C.grey, width })
  }
  if (Number(version.advance_amount) > 0) {
    doc.y += 8
    text('Advance ', left, doc.y, { font: 'bold', size: 10.5, underline: true, continued: true, width })
    text(`:- ${formatAmount(version.advance_amount)} to be paid before the event; balance ${formatAmount(version.balance_amount)}.`, { size: 10.5, underline: false, width })
  }

  // ---- Menu per function (package quotations) ------------------------------------------------
  if (packageMode) {
    for (const f of functions) {
      const fnItems = items.filter((it) => it.quotation_function_id === f.id)
      if (!fnItems.length) continue
      ensure(60)
      doc.y += 20
      text(`${f.name} menu `, left, doc.y, { font: 'bold', size: 10.5, underline: true, continued: true })
      text(':-', { font: 'bold', size: 10.5, underline: false })
      doc.y += 6
      for (const group of groupItems(fnItems)) {
        const names = group.items.map((it) => it.dish_name).join(', ')
        const h = heightOf(`${group.name} :- ${names}`, width - 14, { size: 10 }) + 5
        ensure(h)
        const gy = doc.y
        text(`${group.name} :- `, left + 14, gy, { font: 'bold', size: 10, continued: true, width: width - 14 })
        text(names, { size: 10, width: width - 14 })
        doc.y = Math.max(doc.y, gy + h - 5) + 5
      }
    }
  }

  // ---- Menu (per-person pricing: the dishes included in the rate) ----------------------------
  if (perPerson && items.length) {
    ensure(60)
    doc.y += 20
    text('Menu ', left, doc.y, { font: 'bold', size: 10.5, underline: true, continued: true })
    text(':-', { font: 'bold', size: 10.5, underline: false })
    doc.y += 6
    for (const group of groupItems(items)) {
      const names = group.items.map((it) => it.dish_name).join(', ')
      const h = heightOf(`${group.name} :- ${names}`, width - 14, { size: 10 }) + 5
      ensure(h)
      const gy = doc.y
      text(`${group.name} :- `, left + 14, gy, { font: 'bold', size: 10, continued: true, width: width - 14 })
      text(names, { size: 10, width: width - 14 })
      doc.y = Math.max(doc.y, gy + h - 5) + 5
    }
  }

  // ---- Note from us ----------------------------------------------------------------------------
  if (version.notes_to_customer) {
    const body = version.notes_to_customer
    ensure(40 + Math.min(heightOf(body, width, { size: 10 }), 80))
    doc.y += 18
    text(body, left, doc.y, { size: 10, width, lineGap: 1.5 })
  }

  // ---- Payment details (only when filled in) ---------------------------------------------------
  const p = BUSINESS.payment ?? {}
  const payLines = [
    ['Account name', p.accountName], ['Bank', p.bankName], ['Account number', p.accountNumber],
    ['IFSC', p.ifsc], ['Branch', p.branch], ['UPI', p.upiId],
  ].filter(([, v]) => present(v).length)
  if (payLines.length) {
    ensure(36 + payLines.length * 15)
    doc.y += 18
    text('Payment Details :-', left, doc.y, { font: 'bold', size: 10.5, underline: true })
    doc.y += 4
    for (const [label, value] of payLines) {
      const py = doc.y
      text(label, left + 14, py, { size: 10, width: 110 })
      text(value, left + 124, py, { font: 'bold', size: 10, width: width - 124 })
    }
  }

  // ---- Note bullets and sign-off -------------------------------------------------------------
  const bullets = [
    version.valid_until && `This quotation is valid until ${formatShortDate(version.valid_until)}.`,
    ...termsToBullets(version.terms, version),
  ].filter(Boolean)
  // Notes stay together: on this page if they fit, otherwise on a fresh page (as on the letterhead).
  const notesH = 24 + bullets.reduce((s, b) => s + heightOf(b, width - 26, { size: 9.5 }) + 12, 0) + 70
  if (doc.y + 30 + notesH > bottom()) doc.addPage()
  else doc.y += 30
  text('Note: -', left, doc.y, { font: 'bold', size: 10 })
  doc.y += 10
  for (const b of bullets) {
    const h = heightOf(b, width - 26, { size: 9.5 }) + 12
    ensure(h)
    const by = doc.y
    doc.circle(left + 9, by + 6.2, 1.9).fill(C.ink)
    text(b, left + 22, by, { size: 9.5, width: width - 26, lineGap: 1.5 })
    doc.y = Math.max(doc.y, by) + 12
  }
  ensure(80)
  text('Looking forward to your response for the confirmation of the same.', left, doc.y + 2, { size: 9.5, width })
  const signX = right - 130
  text('Thanking you', signX, doc.y + 8, { size: 9.5, width: 130 })
  text(BUSINESS.name, signX, doc.y + 10, { size: 9.5, width: 130 })

  // ---- Footer band (page 1) and page numbers --------------------------------------------------
  const range = doc.bufferedPageRange()
  const generated = istDateTime.format(now)
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i)
    const savedBottom = doc.page.margins.bottom
    doc.page.margins.bottom = 0
    const label = `${quotation.quotation_number}${version.version_number > 1 ? ` v${version.version_number}` : ''}  ·  Page ${i - range.start + 1} of ${range.count}  ·  Generated ${generated}`
    if (i === range.start) {
      doc.rect(0, 788, W, 9).fill(C.orange)
      doc.rect(0, 797, W, H - 797).fill(C.black)
      text(label, left, 813, { size: 7.5, color: '#bdbdbd', width, align: 'center', lineBreak: false })
    } else {
      text(label, left, H - 30, { size: 7.5, color: C.grey, width, align: 'center', lineBreak: false })
    }
    doc.page.margins.bottom = savedBottom
  }

  doc.end()
  return done
}
