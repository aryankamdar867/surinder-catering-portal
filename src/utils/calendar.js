// Month grid and calendar entries for the owner's booking calendar. Pure functions (no
// imports) so they are unit-tested in tests/unit/calendar.test.js.
//
// The calendar has no table of its own. It is built from the live booking records:
//  * an event is on the calendar while its enquiry status is 'confirmed' (shown as "Final")
//    or 'completed' (a Final event that has taken place). Every confirmation path ends there:
//    the customer accepting (respond_to_quotation) and the owner or the assigned salesperson
//    marking it Final (mark_event_final). Cancelling moves it to 'cancelled', so it drops off.
//  * each function (event_functions) is shown on its own date;
//  * an event with no functions (a customer-account enquiry, written by submit_enquiry,
//    which only records event_details) is shown once, on its event date.

/** Enquiry statuses that put an event on the calendar. */
export const CALENDAR_STATUSES = ['confirmed', 'completed']

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/

const pad = (n) => String(n).padStart(2, '0')

/** "2027-02" → { year: 2027, month: 2 }, or null when it isn't a valid month. */
export function parseMonth(value) {
  const m = MONTH_RE.exec(value ?? '')
  if (!m) return null
  const year = Number(m[1])
  return year >= 2000 && year <= 2200 ? { year, month: Number(m[2]) } : null
}

export const monthKey = ({ year, month }) => `${year}-${pad(month)}`

/** The month of a YYYY-MM-DD date. */
export const monthOf = (iso) => parseMonth(iso.slice(0, 7))

/** { year, month } moved by `delta` months. */
export function shiftMonth({ year, month }, delta) {
  const index = year * 12 + (month - 1) + delta
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

const monthFormatter = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** "February 2027" */
export const monthLabel = ({ year, month }) => monthFormatter.format(new Date(Date.UTC(year, month - 1, 1)))

const isoOf = (date) => date.toISOString().slice(0, 10)

/**
 * The weeks shown for a month, Monday first: whole weeks from the one holding the 1st to the
 * one holding the last day (4–6 weeks). Each day: { date: 'YYYY-MM-DD', day, inMonth }.
 */
export function monthGrid({ year, month }) {
  const first = new Date(Date.UTC(year, month - 1, 1))
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const lead = (first.getUTCDay() + 6) % 7 // days before the 1st, Monday-based
  const total = Math.ceil((lead + daysInMonth) / 7) * 7
  const weeks = []
  for (let i = 0; i < total; i++) {
    const d = new Date(Date.UTC(year, month - 1, 1 - lead + i))
    if (i % 7 === 0) weeks.push([])
    weeks.at(-1).push({ date: isoOf(d), day: d.getUTCDate(), inMonth: d.getUTCMonth() === month - 1 })
  }
  return weeks
}

/** First and last date shown in the month grid (includes the neighbouring months' days). */
export function gridRange(m) {
  const weeks = monthGrid(m)
  return { from: weeks[0][0].date, to: weeks.at(-1)[6].date }
}

/**
 * Calendar entries from the two queries in calendarService: functions of Final events, and
 * Final events without functions. Every entry is one row on one date:
 * { key, date, time, name, enquiryId, functionId, enquiryNumber, customer, status, guests, venue }.
 * Returns a Map date → entries, each day sorted by time (untimed last), then name.
 */
export function buildEntries({ functions = [], eventsWithoutFunctions = [] }) {
  const entries = []
  for (const f of functions) {
    const e = f.enquiry
    if (!e || !CALENDAR_STATUSES.includes(e.status)) continue
    entries.push({
      key: `f:${f.id}`,
      date: f.function_date,
      time: f.function_time ?? null,
      name: f.name,
      functionId: f.id,
      enquiryId: e.id,
      enquiryNumber: e.enquiry_number,
      customer: e.contact_name,
      status: e.status,
      guests: f.guest_count,
      venue: e.event?.venue_name ?? null,
    })
  }
  for (const e of eventsWithoutFunctions) {
    if (!CALENDAR_STATUSES.includes(e.status) || e.functions?.length || !e.event?.event_date) continue
    entries.push({
      key: `e:${e.id}`,
      date: e.event.event_date,
      time: e.event.event_time ?? null,
      name: e.event.title,
      functionId: null,
      enquiryId: e.id,
      enquiryNumber: e.enquiry_number,
      customer: e.contact_name,
      status: e.status,
      guests: e.event.guest_count,
      venue: e.event.venue_name ?? null,
    })
  }

  const byDate = new Map()
  for (const entry of entries) {
    if (!byDate.has(entry.date)) byDate.set(entry.date, [])
    byDate.get(entry.date).push(entry)
  }
  for (const list of byDate.values()) {
    list.sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99') || a.name.localeCompare(b.name) || a.key.localeCompare(b.key))
  }
  return byDate
}
