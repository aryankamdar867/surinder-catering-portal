import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Download, Search, TriangleAlert, UsersRound } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/auth/AuthContext.js'
import EmptyState from '@/components/feedback/EmptyState.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import StatusScreen from '@/components/feedback/StatusScreen.jsx'
import { NegotiationStatusBadge } from '@/components/quotation/NegotiationHistory.jsx'
import { QuotationStatusBadge } from '@/components/quotation/QuotationDocument.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody } from '@/components/ui/Card.jsx'
import Field from '@/components/ui/Field.jsx'
import PageHeader from '@/components/ui/PageHeader.jsx'
import { ENQUIRY_STATUS, EVENT_TYPES, eventTitle } from '@/constants/enquiry.js'
import { QUOTATION_STATUS } from '@/constants/quotation.js'
import { PAYMENT_STATUS, SORTS, filterRows, sortRows } from '@/export/master.js'
import { useAsync } from '@/hooks/useAsync.js'
import EnquiryStatusBadge from '@/pages/customer/enquiry/EnquiryStatusBadge.jsx'
import { createExport, loadMasterRows, saveFile } from '@/services/dataExportService.js'
import { cn } from '@/utils/cn.js'
import { formatEventDate } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatCurrency, formatDate } from '@/utils/format.js'

// Read-only. Every record is loaded (see fetchAllRows); paging here only limits what is drawn.
const PAGE_SIZE = 50
const DEFAULTS = { q: '', status: '', type: '', quote: '', from: '', to: '', sort: 'received', dir: 'desc', page: '1' }
const FILTER_KEYS = ['q', 'status', 'type', 'quote', 'from', 'to']
const COLUMNS = [
  ['customer', 'Customer'],
  ['event', 'Event'],
  ['date', 'Event date'],
  ['received', 'Received'],
  ['guests', 'Guests'],
  ['status', 'Status'],
  [null, 'Menu'],
  ['quotation', 'Quotation'],
  ['total', 'Quoted total'],
  [null, 'Payment'],
]
const count = new Intl.NumberFormat('en-IN')
const plural = (n, one, many) => `${count.format(n)} ${n === 1 ? one : many}`

const fromParams = (params) => {
  const view = Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, params.get(k) ?? v]))
  return SORTS[view.sort] ? view : { ...view, sort: DEFAULTS.sort, dir: DEFAULTS.dir }
}
const toParams = (view) => new URLSearchParams(Object.entries(view).filter(([k, v]) => v !== DEFAULTS[k]))

function SortHeader({ sortKey, label, view, onSort }) {
  if (!sortKey) return <th scope="col" className="px-4 py-3 font-semibold">{label}</th>
  const active = view.sort === sortKey
  const Icon = !active ? ArrowUpDown : view.dir === 'asc' ? ArrowUp : ArrowDown
  return (
    <th scope="col" aria-sort={active ? (view.dir === 'asc' ? 'ascending' : 'descending') : undefined} className="px-4 py-3 font-semibold">
      <button type="button" onClick={() => onSort(sortKey)} className="inline-flex items-center gap-1.5 whitespace-nowrap hover:text-maroon-900">
        {label}
        <Icon className={cn('size-3.5', !active && 'opacity-40')} aria-hidden="true" />
      </button>
    </th>
  )
}

function MasterRow({ row, search }) {
  const { customer, enquiry, event, quotation, version, menu } = row
  const record = `/admin/master/${customer.id}`
  const state = { search }
  return (
    <tr className="border-t border-ivory-200 align-top transition-colors hover:bg-maroon-50/50">
      <td className="max-w-64 px-4 py-3">
        <Link to={record} state={state} className="font-semibold text-maroon-800 hover:underline">
          {customer.full_name || customer.email}
        </Link>
        <span className="block truncate text-xs text-ink-500" title={customer.email}>{customer.email}</span>
        <span className="block text-xs text-ink-500">{customer.phone || 'No phone'}</span>
      </td>
      {!enquiry ? (
        <td colSpan={COLUMNS.length - 1} className="px-4 py-3 text-ink-500">
          No events yet{customer.created_at && ` · registered ${formatDate(customer.created_at)}`}
        </td>
      ) : (
        <>
          <td className="max-w-64 px-4 py-3">
            <Link to={`${record}?event=${enquiry.id}`} state={state} className="font-medium text-ink-900 hover:underline">
              {eventTitle(event)}
            </Link>
            <span className="block text-xs text-ink-500">{enquiry.enquiry_number}</span>
            <span className="block truncate text-xs text-ink-500" title={event?.venue_name}>{event?.venue_name}</span>
          </td>
          <td className="whitespace-nowrap px-4 py-3">{formatEventDate(event?.event_date)}</td>
          <td className="whitespace-nowrap px-4 py-3">{formatDate(enquiry.submitted_at)}</td>
          <td className="px-4 py-3 tabular-nums">{event ? count.format(event.guest_count) : '—'}</td>
          <td className="px-4 py-3"><EnquiryStatusBadge status={enquiry.status} /></td>
          <td className="whitespace-nowrap px-4 py-3">{menu.length ? plural(menu.length, 'dish', 'dishes') : 'None chosen'}</td>
          <td className="px-4 py-3">
            {quotation ? (
              <>
                <span className="block whitespace-nowrap">{quotation.quotation_number}</span>
                <QuotationStatusBadge status={row.quotationStatus} className="mt-1" />
                <NegotiationStatusBadge entries={row.negotiations} className="mt-1" />
              </>
            ) : (
              '—'
            )}
          </td>
          <td className="whitespace-nowrap px-4 py-3 tabular-nums">{version ? formatCurrency(version.total_amount) : '—'}</td>
          <td className="whitespace-nowrap px-4 py-3">{row.payment === 'none' ? '—' : PAYMENT_STATUS[row.payment].label}</td>
        </>
      )}
    </tr>
  )
}

function ExportButton() {
  const { profile } = useAuth()
  const [busy, setBusy] = useState(false)
  const controller = useRef(null)
  useEffect(() => () => controller.current?.abort(), [])

  async function download() {
    const current = new AbortController()
    controller.current = current
    setBusy(true)
    try {
      const { bytes, filename, sheets } = await createExport('master', { signal: current.signal, generatedBy: profile.email })
      saveFile(bytes, filename)
      toast.success(`Downloaded ${filename}`, { description: sheets.map((s) => `${s.name}: ${count.format(s.rows.length)}`).join(' · ') })
    } catch (err) {
      if (!current.signal.aborted) toast.error(getErrorMessage(err, "We couldn't create the export. Please try again."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Button onClick={download} loading={busy} title="Always contains every record, whatever filters are set">
      {!busy && <Download className="size-4" aria-hidden="true" />}
      {busy ? 'Preparing…' : 'Download all (Excel)'}
    </Button>
  )
}

export default function CustomerEventMasterPage() {
  const { data: rows, error, loading, reload } = useAsync(loadMasterRows)
  const [params, setParams] = useSearchParams()
  // Kept in state so typing stays smooth, and mirrored in the URL so going back restores it.
  const [view, setView] = useState(() => fromParams(params))

  function update(changes) {
    const next = { ...view, page: '1', ...changes }
    setView(next)
    setParams(toParams(next), { replace: true })
  }
  const onFilter = (e) => update({ [e.target.name]: e.target.value })
  const onSort = (key) => update({ sort: key, dir: view.sort === key && view.dir === 'asc' ? 'desc' : 'asc' })
  const clear = () => update(Object.fromEntries(FILTER_KEYS.map((k) => [k, ''])))

  const visible = useMemo(() => sortRows(filterRows(rows ?? [], view), view.sort, view.dir), [rows, view])
  const totals = useMemo(() => {
    const list = rows ?? []
    return {
      customers: new Set(list.map((r) => r.customer.id)).size,
      events: list.filter((r) => r.enquiry).length,
      withoutEvents: list.filter((r) => !r.enquiry).length,
    }
  }, [rows])

  if (loading && !rows) return <PageLoader label="Loading every customer and event…" />
  if (error) {
    return (
      <StatusScreen
        icon={TriangleAlert}
        tone="error"
        title="Couldn't load the master sheet"
        message={getErrorMessage(error)}
        actions={<Button onClick={reload}>Try again</Button>}
      />
    )
  }

  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const page = Math.min(Math.max(1, Number.parseInt(view.page, 10) || 1), pages)
  const start = (page - 1) * PAGE_SIZE
  const filtered = FILTER_KEYS.some((k) => view[k])
  const search = toParams(view).toString()

  return (
    <>
      <PageHeader
        eyebrow="Records"
        title="Customer & Event Master"
        description={`${plural(totals.customers, 'customer', 'customers')} · ${plural(totals.events, 'event', 'events')} · ${count.format(totals.withoutEvents)} without an event. Read-only.`}
        actions={<ExportButton />}
      />

      <Card className="mb-5">
        <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <Field
            label="Search"
            name="q"
            type="search"
            className="sm:col-span-2 lg:col-span-3"
            placeholder="Name, phone, email, venue, dish or number"
            value={view.q}
            onChange={onFilter}
            trailing={<Search className="mr-2.5 size-4 text-ink-400" aria-hidden="true" />}
          />
          <Field label="Status" name="status" as="select" className="lg:col-span-3" value={view.status} onChange={onFilter}>
            <option value="">All customers and events</option>
            {Object.entries(ENQUIRY_STATUS).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
            <option value="none">Customers without events</option>
          </Field>
          <Field label="Event type" name="type" as="select" className="lg:col-span-2" value={view.type} onChange={onFilter}>
            <option value="">All types</option>
            {Object.entries(EVENT_TYPES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </Field>
          <Field label="Quotation" name="quote" as="select" className="lg:col-span-2" value={view.quote} onChange={onFilter}>
            <option value="">Any</option>
            {Object.entries(QUOTATION_STATUS).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
            <option value="none">No quotation</option>
          </Field>
          <Field label="Event from" name="from" type="date" inputClassName="px-3" value={view.from} onChange={onFilter} />
          <Field label="Event to" name="to" type="date" inputClassName="px-3" value={view.to} onChange={onFilter} />
        </CardBody>
      </Card>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-sm text-ink-500">
        <p role="status">
          {visible.length
            ? `Showing ${count.format(start + 1)}–${count.format(Math.min(start + PAGE_SIZE, visible.length))} of ${plural(visible.length, 'row', 'rows')}`
            : 'No matching rows'}
          {filtered && ` (filtered from ${count.format(rows.length)})`}
        </p>
        {filtered && <Button variant="ghost" size="sm" onClick={clear}>Clear filters</Button>}
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={rows.length ? Search : UsersRound}
          title={rows.length ? 'Nothing matches' : 'No customers yet'}
          message={rows.length ? 'Try a different search or clear the filters.' : 'Customers appear here as soon as they register.'}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="relative overflow-x-auto" data-allow-overflow tabIndex={0} role="region" aria-label="Customer and event table, scrolls sideways">
            <table className="w-full min-w-[76rem] text-left text-sm text-ink-700">
              <caption className="sr-only">One row per event, plus customers without events</caption>
              <thead className="bg-ivory-100 text-xs text-ink-700">
                <tr>
                  {COLUMNS.map(([key, label]) => <SortHeader key={label} sortKey={key} label={label} view={view} onSort={onSort} />)}
                </tr>
              </thead>
              <tbody>
                {visible.slice(start, start + PAGE_SIZE).map((row) => <MasterRow key={row.id} row={row} search={search} />)}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {pages > 1 && (
        <nav aria-label="Pages" className="mt-5 flex items-center justify-center gap-4 text-sm text-ink-700">
          <Button variant="secondary" size="sm" disabled={page === 1} onClick={() => update({ page: String(page - 1) })}>
            <ChevronLeft className="size-4" aria-hidden="true" />
            Previous
          </Button>
          Page {count.format(page)} of {count.format(pages)}
          <Button variant="secondary" size="sm" disabled={page === pages} onClick={() => update({ page: String(page + 1) })}>
            Next
            <ChevronRight className="size-4" aria-hidden="true" />
          </Button>
        </nav>
      )}

      <p className="mt-5 text-xs text-ink-500">
        Payments aren’t recorded in this portal yet, so events with an accepted quotation show “Not recorded”. The Excel file always
        contains every record, whatever filters are set, and includes the advance and balance payable.
      </p>
    </>
  )
}
