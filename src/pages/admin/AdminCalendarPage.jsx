import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarDays, ChevronLeft, ChevronRight, ExternalLink, Loader2 } from 'lucide-react'
import Alert from '@/components/feedback/Alert.jsx'
import Modal from '@/components/feedback/Modal.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import Card from '@/components/ui/Card.jsx'
import PageHeader from '@/components/ui/PageHeader.jsx'
import { eventTitle } from '@/constants/enquiry.js'
import { FOOD_PREFERENCES } from '@/constants/packages.js'
import { useAsync } from '@/hooks/useAsync.js'
import { getCalendarEvent, listCalendarEntries } from '@/services/calendarService.js'
import { WEEKDAYS, gridRange, monthGrid, monthKey, monthLabel, monthOf, parseMonth, shiftMonth } from '@/utils/calendar.js'
import { cn } from '@/utils/cn.js'
import { formatEventDate, formatTime, todayInIndia } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatCurrency } from '@/utils/format.js'

const MAX_IN_CELL = 3
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

function StatusBadge({ status }) {
  return status === 'completed' ? <Badge>Completed</Badge> : <Badge tone="success">Final</Badge>
}

/** One event on a date: time, function name and customer. */
function EntryButton({ entry, onOpen, compact = false }) {
  const time = formatTime(entry.time)
  return (
    <button
      type="button"
      onClick={(ev) => {
        ev.stopPropagation()
        onOpen(entry)
      }}
      title={`${entry.name} · ${entry.customer}${time ? ` · ${time}` : ''}`}
      className={cn(
        'block w-full rounded-md border-l-[3px] text-left transition',
        entry.status === 'completed'
          ? 'border-ink-400 bg-ivory-100 text-ink-500 hover:bg-ivory-200'
          : 'border-maroon-600 bg-maroon-50 text-maroon-900 hover:bg-maroon-100',
        compact ? 'px-1.5 py-0.5 text-xs' : 'px-3 py-2 text-sm',
      )}
    >
      <span className={cn('block truncate font-medium', compact && 'leading-snug')}>
        {compact && time && <span className="font-normal text-ink-500">{time.replace(' ', '')} </span>}
        {entry.name}
      </span>
      <span className={cn('block truncate', compact ? 'text-[0.68rem] text-ink-500' : 'text-xs text-ink-500')}>
        {entry.customer}
        {!compact && ` · ${entry.enquiryNumber}${time ? ` · ${time}` : ''}`}
      </span>
    </button>
  )
}

function Detail({ label, children }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-ink-400">{label}</dt>
      <dd className="mt-0.5 text-sm text-ink-900">{children || '—'}</dd>
    </div>
  )
}

/** Everything about one Final event, loaded when opened. */
function EventDetails({ entry }) {
  const { data, error, loading } = useAsync(() => getCalendarEvent(entry.enquiryId), [entry.enquiryId])
  if (loading && !data) {
    return <p className="flex items-center gap-2 text-sm text-ink-500"><Loader2 className="size-4 animate-spin" aria-hidden="true" />Loading event…</p>
  }
  if (error) return <Alert tone="error">{getErrorMessage(error)}</Alert>

  const { event: e, assignee, payments } = data
  const customer = e.customer ?? {}
  const quotation = e.quotations.find((q) => q.status === 'accepted') ?? e.quotations[0]
  const version = quotation?.versions.find((v) => v.id === quotation.current_version_id)
  const summary = payments.summary
  const activePayments = payments.payments.filter((p) => !p.voided_at)
  const functions = e.functions.length
    ? e.functions
    : [{ id: 'event', name: eventTitle(e.event), function_date: e.event?.event_date, function_time: e.event?.event_time, guest_count: e.event?.guest_count }]

  return (
    <div className="space-y-6">
      <section aria-labelledby="cal-customer">
        <h3 id="cal-customer" className="mb-3 font-sans text-sm font-semibold text-maroon-800">Customer</h3>
        <dl className="grid gap-4 sm:grid-cols-2">
          <Detail label="Name">{customer.full_name ?? e.contact_name}{(customer.company_name ?? e.company_name) && <span className="block text-ink-500">{customer.company_name ?? e.company_name}</span>}</Detail>
          <Detail label="Phone">{(customer.phone ?? e.contact_phone) && <a className="text-maroon-700 hover:underline" href={`tel:${(customer.phone ?? e.contact_phone).replace(/[^0-9+]/g, '')}`}>{customer.phone ?? e.contact_phone}</a>}</Detail>
          <Detail label="Email">{(customer.email ?? e.contact_email) && <a className="break-all text-maroon-700 hover:underline" href={`mailto:${customer.email ?? e.contact_email}`}>{customer.email ?? e.contact_email}</a>}</Detail>
          <Detail label="Salesperson">{assignee ? assignee.full_name || assignee.email : 'Not assigned'}</Detail>
        </dl>
      </section>

      <section aria-labelledby="cal-event">
        <h3 id="cal-event" className="mb-3 font-sans text-sm font-semibold text-maroon-800">Event</h3>
        <dl className="grid gap-4 sm:grid-cols-2">
          <Detail label="Event">{eventTitle(e.event)} <span className="text-ink-500">· {e.enquiry_number}</span></Detail>
          <Detail label="Venue">{e.event?.venue_name}{e.event?.venue_address && <span className="block whitespace-pre-line text-ink-500">{e.event.venue_address}</span>}</Detail>
        </dl>
        <ul className="mt-4 divide-y divide-ivory-200 rounded-xl border border-ivory-200 bg-ivory-50" aria-label="Functions">
          {functions.map((f) => (
            <li key={f.id} className={cn('px-4 py-3', f.id === entry.functionId && 'bg-maroon-50/60')}>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="font-semibold text-ink-900">{f.name}</span>
                <span className="text-sm text-ink-700">{formatEventDate(f.function_date)}{f.function_time ? ` · ${formatTime(f.function_time)}` : ''}</span>
              </div>
              <p className="mt-1 text-sm text-ink-500">
                {[f.guest_count && `${Number(f.guest_count).toLocaleString('en-IN')} guests`, f.package?.name && `${f.package.name} package`, FOOD_PREFERENCES[f.food_preference]?.short].filter(Boolean).join(' · ')}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="cal-money">
        <h3 id="cal-money" className="mb-3 font-sans text-sm font-semibold text-maroon-800">Quotation & payments</h3>
        <dl className="grid gap-4 sm:grid-cols-3">
          <Detail label="Quotation">
            {quotation ? <Link className="text-maroon-700 hover:underline" to={`/admin/quotations/${quotation.id}`}>{quotation.quotation_number}{version ? ` · v${version.version_number}` : ''}</Link> : 'No quotation'}
          </Detail>
          <Detail label="Quotation total">{summary?.quotation_total != null ? formatCurrency(summary.quotation_total) : version?.total_amount != null ? formatCurrency(version.total_amount) : null}</Detail>
          <Detail label="Advance paid">{summary?.quotation_total != null ? `${formatCurrency(summary.paid_amount)}${activePayments.length ? ` (${plural(activePayments.length, 'payment')})` : ''}` : null}</Detail>
          <Detail label="Outstanding">{summary?.quotation_total != null && <span className="font-semibold text-danger-700">{formatCurrency(summary.balance_amount)}</span>}</Detail>
        </dl>
      </section>

      <div className="flex justify-end border-t border-ivory-200 pt-4">
        <Button to={`/admin/enquiries/${e.id}`} size="sm"><ExternalLink className="size-4" aria-hidden="true" />Open full event</Button>
      </div>
    </div>
  )
}

/**
 * Owner's booking calendar: every Final (confirmed) event's functions on their dates, read live
 * from the booking records. No calendar entries of its own; see src/utils/calendar.js.
 */
export default function AdminCalendarPage() {
  const today = todayInIndia()
  const [params, setParams] = useSearchParams()
  const month = parseMonth(params.get('month')) ?? monthOf(today)
  const key = monthKey(month)
  const range = gridRange(month)
  const weeks = useMemo(() => monthGrid(month), [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const { data: byDate, error, loading, reload } = useAsync(() => listCalendarEntries(range), [range.from, range.to])
  const [day, setDay] = useState(null) // date whose events are listed
  const [open, setOpen] = useState(null) // entry whose details are shown

  // Confirmations, cancellations and date changes happen elsewhere (other tabs, the sales
  // portal, customers): fetch again whenever the owner comes back to this tab.
  useEffect(() => {
    const refresh = () => document.visibilityState === 'visible' && reload()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [reload])

  const goTo = (m) => {
    const next = monthKey(m)
    setParams(next === monthKey(monthOf(today)) ? {} : { month: next }, { replace: true })
  }
  const entriesOn = (date) => byDate?.get(date) ?? []
  const inMonth = weeks.flat().filter((d) => d.inMonth)
  const monthEntries = inMonth.flatMap((d) => entriesOn(d.date))
  const eventCount = new Set(monthEntries.map((x) => x.enquiryId)).size

  return (
    <>
      <PageHeader
        eyebrow="Bookings"
        title="Calendar"
        description="Every confirmed (Final) event, with each function on its own date. Events appear here as soon as they are confirmed and leave if they are cancelled."
      />
      {error && <Alert tone="error" className="mb-6">{getErrorMessage(error)}</Alert>}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ivory-200 px-3 py-3 sm:px-5">
          <div className="flex items-center gap-1 sm:gap-2">
            <button type="button" onClick={() => goTo(shiftMonth(month, -1))} className="grid size-10 place-items-center rounded-full text-maroon-800 hover:bg-maroon-50" aria-label="Previous month">
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
            <h2 className="min-w-[9.5rem] text-center font-sans text-lg font-semibold tracking-normal text-ink-900 sm:min-w-[11rem] sm:text-xl" aria-live="polite">
              {monthLabel(month)}
            </h2>
            <button type="button" onClick={() => goTo(shiftMonth(month, 1))} className="grid size-10 place-items-center rounded-full text-maroon-800 hover:bg-maroon-50" aria-label="Next month">
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm text-ink-500" data-testid="month-summary">
              {loading ? <Loader2 className="size-4 animate-spin" aria-label="Loading" /> : `${plural(eventCount, 'event')} · ${plural(monthEntries.length, 'function')}`}
            </span>
            <Button variant="secondary" size="sm" onClick={() => goTo(monthOf(today))} disabled={key === monthKey(monthOf(today))}>Today</Button>
          </div>
        </div>

        <div className="grid grid-cols-7 border-b border-ivory-200 bg-ivory-100/70 text-center text-xs font-semibold uppercase tracking-wide text-ink-500" aria-hidden="true">
          {WEEKDAYS.map((w) => (
            <div key={w} className="py-2"><span className="sm:hidden">{w[0]}</span><span className="hidden sm:inline">{w}</span></div>
          ))}
        </div>

        <div role="list" aria-label={`Days of ${monthLabel(month)}`}>
          {weeks.map((week) => (
            <div key={week[0].date} className="grid grid-cols-7 border-b border-ivory-200 last:border-0">
              {week.map((d) => {
                const entries = entriesOn(d.date)
                const isToday = d.date === today
                const label = `${formatEventDate(d.date)}${entries.length ? `, ${plural(entries.length, 'event')}` : ', no events'}`
                return (
                  <div
                    key={d.date}
                    role="listitem"
                    data-date={d.date}
                    onClick={() => setDay(d.date)}
                    className={cn(
                      'min-h-16 cursor-pointer border-r border-ivory-200 p-1 last:border-r-0 sm:min-h-28 sm:p-1.5',
                      d.inMonth ? 'bg-ivory-50 hover:bg-ivory-100/80' : 'bg-ivory-100/70 hover:bg-ivory-100',
                    )}
                  >
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation()
                        setDay(d.date)
                      }}
                      aria-label={label}
                      aria-current={isToday ? 'date' : undefined}
                      className={cn(
                        'grid size-7 place-items-center rounded-full text-sm',
                        isToday ? 'bg-maroon-800 font-semibold text-ivory-50 ring-2 ring-gold-500 ring-offset-1 ring-offset-ivory-50' : d.inMonth ? 'font-medium text-ink-900 hover:bg-maroon-50' : 'text-ink-400',
                      )}
                    >
                      {d.day}
                    </button>
                    {entries.length > 0 && (
                      <>
                        {/* Phone: a count; names are in the list below the calendar. */}
                        <span className="mt-1 flex justify-center sm:hidden">
                          <span className="min-w-5 rounded-full bg-maroon-700 px-1.5 text-center text-[0.7rem] font-semibold leading-5 text-ivory-50">{entries.length}</span>
                        </span>
                        <div className="mt-1 hidden space-y-1 sm:block">
                          {entries.slice(0, MAX_IN_CELL).map((x) => <EntryButton key={x.key} entry={x} onOpen={setOpen} compact />)}
                          {entries.length > MAX_IN_CELL && (
                            <button type="button" onClick={(ev) => { ev.stopPropagation(); setDay(d.date) }} className="w-full rounded-md px-1.5 text-left text-xs font-semibold text-maroon-700 hover:bg-maroon-50">
                              +{entries.length - MAX_IN_CELL} more
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </Card>

      {/* Phone: the month's events by date, with names (the grid only shows counts). */}
      <section className="mt-6 sm:hidden" aria-labelledby="month-list">
        <h2 id="month-list" className="mb-3 font-sans text-base font-semibold tracking-normal text-ink-900">Events in {monthLabel(month)}</h2>
        {monthEntries.length === 0 ? (
          <p className="text-sm text-ink-500">{loading ? 'Loading…' : 'No confirmed events this month.'}</p>
        ) : (
          <ul className="space-y-4">
            {inMonth.filter((d) => entriesOn(d.date).length).map((d) => (
              <li key={d.date}>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-500">{formatEventDate(d.date)}</p>
                <div className="space-y-1.5">{entriesOn(d.date).map((x) => <EntryButton key={x.key} entry={x} onOpen={setOpen} />)}</div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {!loading && monthEntries.length === 0 && (
        <p className="mt-6 hidden items-center gap-2 text-sm text-ink-500 sm:flex"><CalendarDays className="size-4" aria-hidden="true" />No confirmed events in {monthLabel(month)}.</p>
      )}

      <Modal open={Boolean(day) && !open} title={day ? formatEventDate(day) : ''} subtitle={day && plural(entriesOn(day).length, 'confirmed event')} onClose={() => setDay(null)}>
        {day && (entriesOn(day).length ? (
          <ul className="space-y-2">
            {entriesOn(day).map((x) => (
              <li key={x.key}><EntryButton entry={x} onOpen={setOpen} /></li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-500">No confirmed events on this date.</p>
        ))}
      </Modal>

      <Modal
        open={Boolean(open)}
        title={open?.name ?? ''}
        subtitle={open && <span className="flex flex-wrap items-center gap-2">{formatEventDate(open.date)}{open.time ? ` · ${formatTime(open.time)}` : ''} <StatusBadge status={open.status} /></span>}
        onClose={() => setOpen(null)}
      >
        {open && <EventDetails key={open.key} entry={open} />}
      </Modal>
    </>
  )
}
