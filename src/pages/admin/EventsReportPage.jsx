import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { FileSpreadsheet } from 'lucide-react'
import { toast } from 'sonner'
import Alert from '@/components/feedback/Alert.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import Card from '@/components/ui/Card.jsx'
import Field from '@/components/ui/Field.jsx'
import PageHeader from '@/components/ui/PageHeader.jsx'
import { ENQUIRY_STATUS, eventTitle } from '@/constants/enquiry.js'
import { APPROVAL_STATUS, EVENT_SOURCES, FOOD_PREFERENCES } from '@/constants/packages.js'
import { buildWorkbook, XLSX_MIME } from '@/export/xlsx.js'
import { useAsync } from '@/hooks/useAsync.js'
import { supabase } from '@/lib/supabase.js'
import { fetchAllRows } from '@/export/fetchAll.js'
import { listPaymentSummaries } from '@/services/paymentService.js'
import { listActiveSalespersons } from '@/services/staffService.js'
import { formatEventDate, todayInIndia } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatCurrency } from '@/utils/format.js'

const COLUMNS =
  'id, enquiry_number, status, source, contact_name, contact_phone, contact_email, company_name, submitted_at, assigned_to, ' +
  'assignee:profiles!enquiries_assigned_to_fkey(full_name), event:event_details(event_type, event_type_other, event_date, venue_name, guest_count), ' +
  'functions:event_functions(name, function_date, guest_count, food_preference, package:packages(name)), ' +
  'quotations(quotation_number, status, approval_status, versions:quotation_versions!quotation_versions_quotation_id_fkey(status, total_amount, pricing_pending))'

async function load() {
  const [events, payments, staff] = await Promise.all([fetchAllRows(supabase, 'enquiries', { select: COLUMNS }), listPaymentSummaries(), listActiveSalespersons()])
  const pay = Object.fromEntries(payments.map((p) => [p.enquiry_id, p]))
  return { events: events.map((e) => ({ ...e, pay: pay[e.id] })).sort((a, b) => (b.event?.event_date ?? '').localeCompare(a.event?.event_date ?? '')), staff }
}

const selectClass = 'block w-full rounded-xl border border-ivory-300 bg-ivory-50 px-3 py-2.5 text-sm'

/** All events and functions with filters (event date, status, salesperson, package, source, search) and an Excel export. */
export default function EventsReportPage() {
  const { data, error, loading } = useAsync(load, [])
  const [f, setF] = useState({ from: '', to: '', status: '', salesperson: '', pkg: '', source: '', q: '' })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const packages = useMemo(() => [...new Set((data?.events ?? []).flatMap((e) => e.functions.map((x) => x.package?.name).filter(Boolean)))], [data])
  const rows = useMemo(() => (data?.events ?? []).filter((e) => {
    const d = e.event?.event_date ?? ''
    const t = f.q.trim().toLowerCase()
    return (!f.from || d >= f.from) && (!f.to || d <= f.to) && (!f.status || e.status === f.status) &&
      (!f.salesperson || (f.salesperson === 'none' ? !e.assigned_to : e.assigned_to === f.salesperson)) &&
      (!f.pkg || e.functions.some((x) => x.package?.name === f.pkg)) && (!f.source || e.source === f.source) &&
      (!t || [e.enquiry_number, e.contact_name, e.contact_phone, e.contact_email, e.company_name].some((v) => v?.toLowerCase().includes(t)))
  }), [data, f])
  const totals = rows.reduce((s, e) => ({ quoted: s.quoted + Number(e.pay?.quotation_total ?? 0), paid: s.paid + Number(e.pay?.paid_amount ?? 0), balance: s.balance + Number(e.pay?.balance_amount ?? 0) }), { quoted: 0, paid: 0, balance: 0 })

  function exportXlsx() {
    const fnRows = rows.flatMap((e) => e.functions.map((x) => ({ e, x })))
    const bytes = buildWorkbook([
      { name: 'Events', rows, columns: [
        { header: 'Event', value: (e) => e.enquiry_number }, { header: 'Customer', value: (e) => e.contact_name }, { header: 'Phone', value: (e) => e.contact_phone },
        { header: 'Email', value: (e) => e.contact_email }, { header: 'Company', value: (e) => e.company_name }, { header: 'Event type', value: (e) => eventTitle(e.event) },
        { header: 'Event date', type: 'date', value: (e) => e.event?.event_date }, { header: 'Location', value: (e) => e.event?.venue_name },
        { header: 'Guests (max)', type: 'integer', value: (e) => e.event?.guest_count }, { header: 'Functions', type: 'integer', value: (e) => e.functions.length },
        { header: 'Packages', value: (e) => [...new Set(e.functions.map((x) => x.package?.name).filter(Boolean))].join(', ') },
        { header: 'Status', value: (e) => (e.status === 'confirmed' ? 'Final' : ENQUIRY_STATUS[e.status]?.label) }, { header: 'Source', value: (e) => EVENT_SOURCES[e.source] },
        { header: 'Salesperson', value: (e) => e.assignee?.full_name }, { header: 'Quotation', value: (e) => e.quotations[0]?.quotation_number },
        { header: 'Approval', value: (e) => APPROVAL_STATUS[e.quotations[0]?.approval_status]?.label },
        { header: 'Quotation total', type: 'money', value: (e) => e.pay?.quotation_total }, { header: 'Advance paid', type: 'money', value: (e) => e.pay?.paid_amount },
        { header: 'Outstanding', type: 'money', value: (e) => e.pay?.balance_amount }, { header: 'Received', type: 'datetime', value: (e) => e.submitted_at },
      ] },
      { name: 'Functions', rows: fnRows, columns: [
        { header: 'Event', value: (r) => r.e.enquiry_number }, { header: 'Customer', value: (r) => r.e.contact_name }, { header: 'Function', value: (r) => r.x.name },
        { header: 'Date', type: 'date', value: (r) => r.x.function_date }, { header: 'Guests', type: 'integer', value: (r) => r.x.guest_count },
        { header: 'Food', value: (r) => FOOD_PREFERENCES[r.x.food_preference]?.label }, { header: 'Package', value: (r) => r.x.package?.name },
        { header: 'Salesperson', value: (r) => r.e.assignee?.full_name },
      ] },
    ])
    const url = URL.createObjectURL(new Blob([bytes], { type: XLSX_MIME }))
    const a = Object.assign(document.createElement('a'), { href: url, download: `surinder-events-${todayInIndia()}.xlsx` })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    toast.success(`Exported ${rows.length} events.`)
  }

  if (loading && !data) return <PageLoader label="Loading events…" />
  return (
    <>
      <PageHeader eyebrow="Reports" title="All events" description="Every event and function, with quotation and payment totals. Filters apply to the Excel file too." actions={<Button onClick={exportXlsx} disabled={!rows.length}><FileSpreadsheet className="size-4" aria-hidden="true" />Export Excel</Button>} />
      {error && <Alert tone="error" className="mb-6">{getErrorMessage(error)}</Alert>}
      <div className="mb-5 grid gap-3 sm:grid-cols-3 lg:grid-cols-7">
        <Field label="Event from" type="date" value={f.from} onChange={set('from')} />
        <Field label="Event to" type="date" value={f.to} onChange={set('to')} />
        {[['status', 'Status', Object.entries(ENQUIRY_STATUS).map(([k, s]) => [k, k === 'confirmed' ? 'Final' : s.label])],
          ['salesperson', 'Salesperson', [['none', 'Unassigned'], ...(data?.staff ?? []).map((s) => [s.id, s.full_name || s.email])]],
          ['pkg', 'Package', packages.map((p) => [p, p])], ['source', 'Source', Object.entries(EVENT_SOURCES)]].map(([k, label, opts]) => (
          <div key={k} className="space-y-1.5">
            <label htmlFor={`f-${k}`} className="block text-sm font-medium text-ink-700">{label}</label>
            <select id={`f-${k}`} className={selectClass} value={f[k]} onChange={set(k)}>
              <option value="">All</option>
              {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
        ))}
        <Field label="Search" value={f.q} onChange={set('q')} placeholder="Name, phone, ref" />
      </div>
      <p className="mb-3 text-sm text-ink-500">{rows.length} events · quoted {formatCurrency(totals.quoted)} · paid {formatCurrency(totals.paid)} · outstanding <span className="font-semibold text-danger-700">{formatCurrency(totals.balance)}</span></p>
      <Card className="overflow-x-auto" data-allow-overflow>
        <table className="w-full min-w-[56rem] text-sm">
          <thead><tr className="border-b border-ivory-200 bg-ivory-100/70 text-left text-xs uppercase tracking-wide text-ink-500">
            {['Event', 'Customer', 'Date', 'Functions', 'Status', 'Salesperson', 'Total', 'Outstanding'].map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}
          </tr></thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id} className="border-b border-ivory-200 transition-colors last:border-0 hover:bg-maroon-50/50">
                <td className="px-4 py-3"><Link className="font-medium text-maroon-700 hover:underline" to={`/admin/enquiries/${e.id}`}>{e.enquiry_number}</Link><span className="block text-xs text-ink-400">{EVENT_SOURCES[e.source]}</span></td>
                <td className="px-4 py-3">{e.contact_name}<span className="block text-xs text-ink-400">{eventTitle(e.event)}</span></td>
                <td className="px-4 py-3">{formatEventDate(e.event?.event_date)}</td>
                <td className="px-4 py-3">{e.functions.map((x) => x.name).join(', ')}</td>
                <td className="px-4 py-3">{e.status === 'confirmed' ? <Badge tone="success">Final</Badge> : <Badge tone={ENQUIRY_STATUS[e.status]?.tone}>{ENQUIRY_STATUS[e.status]?.label}</Badge>}</td>
                <td className="px-4 py-3">{e.assignee?.full_name ?? '—'}</td>
                <td className="px-4 py-3 text-right">{e.pay?.quotation_total ? formatCurrency(e.pay.quotation_total) : '—'}</td>
                <td className="px-4 py-3 text-right">{e.pay?.quotation_total ? formatCurrency(e.pay.balance_amount) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  )
}
