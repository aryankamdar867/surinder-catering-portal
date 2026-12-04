import { useEffect, useRef, useState } from 'react'
import { CalendarDays, Download, FileSpreadsheet, FileText, UsersRound } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/auth/AuthContext.js'
import Alert from '@/components/feedback/Alert.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody } from '@/components/ui/Card.jsx'
import PageHeader from '@/components/ui/PageHeader.jsx'
import { createExport, saveFile } from '@/services/dataExportService.js'
import { getErrorMessage } from '@/utils/errors.js'

const TABLE_LABELS = {
  profiles: 'customers',
  enquiries: 'enquiries',
  eventDetails: 'event details',
  menuSelections: 'selected dishes',
  statusHistory: 'status history',
  adminNotes: 'internal notes',
  quotations: 'quotations',
  quotationVersions: 'quotation versions',
  quotationItems: 'quotation items',
  quotationNegotiations: 'quotation negotiations',
  dishes: 'menu catalogue',
  categories: 'categories',
  cuisines: 'cuisines',
}

const SECTIONS = [
  {
    kind: 'customers',
    icon: UsersRound,
    title: 'Customers',
    description: 'Every registered customer with their sign-up and contact details, and a count of their enquiries and accepted quotations.',
    sheets: ['Customers'],
  },
  {
    kind: 'enquiries',
    icon: CalendarDays,
    title: 'Events & enquiries',
    description: 'Every enquiry and its event, including cancelled, declined and completed ones, with the dishes chosen, quantities and prices.',
    sheets: ['Enquiries & Events', 'Selected Dishes', 'Status History', 'Internal Notes'],
  },
  {
    kind: 'quotations',
    icon: FileText,
    title: 'Quotations',
    description: 'Every quotation with all of its versions (drafts, sent and superseded) each version’s line items and totals, and every price negotiation.',
    sheets: ['Quotations', 'Quotation Versions', 'Quotation Items', 'Quotation Negotiations'],
  },
]

const ALL_SHEETS = ['Summary', ...SECTIONS.flatMap((s) => s.sheets), 'Menu Catalogue']
const count = new Intl.NumberFormat('en-IN')

function progressText(p) {
  if (!p) return 'Preparing…'
  if (p.done === p.total) return 'Creating the Excel file…'
  return `Loading ${TABLE_LABELS[p.table] ?? p.table}… (${p.done} of ${p.total} tables, ${count.format(p.rows)} rows)`
}

function SheetList({ sheets }) {
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Sheets in this file">
      {sheets.map((s) => (
        <li key={s} className="rounded-full border border-ivory-200 bg-ivory-50 px-2.5 py-0.5 text-xs font-medium text-ink-700">
          {s}
        </li>
      ))}
    </ul>
  )
}

export default function DataExportPage() {
  const { profile } = useAuth()
  const [running, setRunning] = useState(null) // { kind, progress }
  const controller = useRef(null)

  // Stop fetching if the owner leaves the page mid-export.
  useEffect(() => () => controller.current?.abort(), [])

  async function download(kind) {
    controller.current = new AbortController()
    setRunning({ kind, progress: null })
    try {
      const { bytes, filename, sheets } = await createExport(kind, {
        signal: controller.current.signal,
        generatedBy: profile.email,
        onProgress: (progress) => setRunning((r) => (r ? { ...r, progress } : r)),
      })
      saveFile(bytes, filename)
      const rows = sheets.filter((s) => s.name !== 'Summary').reduce((n, s) => n + s.rows.length, 0)
      toast.success(`Downloaded ${filename}`, { description: `${sheets.length} sheet${sheets.length === 1 ? '' : 's'}, ${count.format(rows)} rows.` })
    } catch (err) {
      if (!controller.current?.signal.aborted) toast.error(getErrorMessage(err, "We couldn't create the export. Please try again."))
    } finally {
      setRunning(null)
    }
  }

  const busy = (kind) => running?.kind === kind
  const status = running && <p className="text-sm text-ink-500">{progressText(running.progress)}</p>

  return (
    <>
      <PageHeader
        eyebrow="Records"
        title="Data export"
        description="Download your business records as Excel workbooks. Every record is included, whatever its status, and no data is changed."
      />

      <Card>
        <CardBody className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex gap-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-forest-50 text-forest-700">
              <FileSpreadsheet className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-3">
              <div>
                <h2 className="font-sans text-base font-semibold tracking-normal text-ink-900">All data</h2>
                <p className="mt-0.5 text-sm text-ink-500">
                  One workbook with a separate sheet for customers, enquiries and events, selected dishes, quotations,
                  every quotation version and the menu catalogue.
                </p>
              </div>
              <SheetList sheets={ALL_SHEETS} />
            </div>
          </div>
          <div className="flex shrink-0 flex-col gap-2 lg:items-end">
            <Button size="lg" onClick={() => download('all')} loading={busy('all')} disabled={!!running} className="w-full sm:w-auto">
              {!busy('all') && <Download className="size-4" aria-hidden="true" />}
              {busy('all') ? 'Preparing…' : 'Download all data'}
            </Button>
          </div>
        </CardBody>
        {busy('all') && (
          <div className="border-t border-ivory-200 px-5 py-3 sm:px-6" aria-live="polite">
            {status}
          </div>
        )}
      </Card>

      <div className="mt-6 grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        {SECTIONS.map(({ kind, icon: Icon, title, description, sheets }) => (
          <Card key={kind}>
            <CardBody className="flex h-full flex-col gap-4">
              <div className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-forest-50 text-forest-700">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <h2 className="font-sans text-base font-semibold tracking-normal text-ink-900">{title}</h2>
              </div>
              <p className="text-sm text-ink-500">{description}</p>
              <SheetList sheets={sheets} />
              <div className="mt-auto space-y-2 pt-2">
                <Button
                  variant="secondary"
                  onClick={() => download(kind)}
                  loading={busy(kind)}
                  disabled={!!running}
                  className="w-full"
                  aria-label={`Download ${title} (Excel)`}
                >
                  {!busy(kind) && <Download className="size-4" aria-hidden="true" />}
                  {busy(kind) ? 'Preparing…' : 'Download Excel'}
                </Button>
                {busy(kind) && <div aria-live="polite">{status}</div>}
              </div>
            </CardBody>
          </Card>
        ))}
      </div>

      <Alert tone="info" title="Keep exported files safe" className="mt-6">
        These files contain customers’ names, phone numbers, email addresses and event details. Store them securely
        and share them only with people who need them. Times are in India Standard Time (IST).
      </Alert>
    </>
  )
}
