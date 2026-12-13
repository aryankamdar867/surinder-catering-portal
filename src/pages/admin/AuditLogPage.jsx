import { useState } from 'react'
import { History } from 'lucide-react'
import Alert from '@/components/feedback/Alert.jsx'
import EmptyState from '@/components/feedback/EmptyState.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import Card from '@/components/ui/Card.jsx'
import ChipGroup from '@/components/ui/FilterChips.jsx'
import PageHeader from '@/components/ui/PageHeader.jsx'
import { ACTOR_ROLES, AUDIT_FILTERS, auditActionLabel } from '@/constants/staff.js'
import { useAsync } from '@/hooks/useAsync.js'
import { AUDIT_PAGE_SIZE, listAuditLog } from '@/services/staffService.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatDateTime } from '@/utils/format.js'

const show = (value) => (value === null || value === undefined || value === '' ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value))

// Raw ids are kept in the log but not shown; their readable names are (e.g. assigned_to_name).
const HIDDEN = new Set(['assigned_to', 'current_version_id'])

/** Fields that differ between before and after (all of after when there is no before). */
function changes(entry) {
  const before = entry.before_data ?? {}
  const after = entry.after_data ?? {}
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])]
  return keys
    .filter((k) => !HIDDEN.has(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k]))
    .map((k) => [k.replaceAll('_', ' '), show(before[k]), show(after[k])])
}

function Entry({ entry }) {
  const rows = changes(entry)
  const meta = entry.metadata ?? {}
  const reference = meta.enquiry_number ?? meta.quotation_number ?? meta.dish_name
  const overrides = Array.isArray(meta.price_overrides) ? meta.price_overrides : []
  return (
    <li className="px-5 py-4 sm:px-6">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-ink-900">{auditActionLabel(entry.action)}</span>
        {reference && <Badge>{reference}</Badge>}
        <span className="text-xs text-ink-400">{formatDateTime(entry.occurred_at)}</span>
      </div>
      <p className="mt-0.5 break-all text-sm text-ink-500">
        By {entry.actor_email ?? ACTOR_ROLES[entry.actor_role] ?? entry.actor_role}
        {entry.actor_email && ` (${ACTOR_ROLES[entry.actor_role] ?? entry.actor_role})`} · {entry.entity_table}
        {entry.entity_id && ` ${entry.entity_id}`}
      </p>
      {rows.length > 0 && (
        <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-[10rem_minmax(0,1fr)]">
          {rows.map(([k, b, a]) => (
            <div key={k} className="contents">
              <dt className="font-semibold capitalize text-ink-500">{k}</dt>
              <dd className="break-all text-ink-700">
                {b} <span aria-label="changed to">→</span> {a}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {overrides.length > 0 && (
        <p className="mt-2 text-xs text-ink-500">
          Price overrides: {overrides.map((o) => `${o.dish_name} (catalogue ${show(o.catalogue_price)}, quoted ${show(o.quoted_price)})`).join('; ')}
        </p>
      )}
      {meta.reason && <p className="mt-2 text-xs italic text-ink-500">Reason: “{meta.reason}”</p>}
    </li>
  )
}

export default function AuditLogPage() {
  const [filter, setFilter] = useState('')
  const [extra, setExtra] = useState({ key: null, rows: [], done: false })
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreError, setMoreError] = useState(null)
  const { data: firstPage, error, loading, reload } = useAsync(() => listAuditLog({ actionPrefix: filter }), [filter])

  // Older pages belong to the current filter only.
  const more = extra.key === filter ? extra : { key: filter, rows: [], done: false }
  const entries = [...(firstPage ?? []), ...more.rows]
  const done = more.done || (firstPage && firstPage.length < AUDIT_PAGE_SIZE)

  async function loadMore() {
    setLoadingMore(true)
    setMoreError(null)
    try {
      const rows = await listAuditLog({ actionPrefix: filter, before: entries[entries.length - 1]?.id })
      setExtra({ key: filter, rows: [...more.rows, ...rows], done: rows.length < AUDIT_PAGE_SIZE })
    } catch (err) {
      setMoreError(err)
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Security"
        title="Audit log"
        description="Staff changes, assignments, booking and quotation decisions, and price changes. Entries can't be edited or deleted by anyone."
        actions={<Button variant="secondary" size="sm" onClick={reload}>Refresh</Button>}
      />
      <div className="mb-5">
        <ChipGroup label="Show" options={AUDIT_FILTERS} value={filter} onChange={setFilter} />
      </div>

      {error && <Alert tone="error" className="mb-6">{getErrorMessage(error)}</Alert>}

      {loading && !firstPage ? (
        <PageLoader label="Loading audit log…" />
      ) : entries.length === 0 ? (
        <EmptyState icon={History} title="Nothing recorded yet" message="Actions will appear here as they happen." />
      ) : (
        <Card>
          <ul className="divide-y divide-ivory-200">
            {entries.map((e) => (
              <Entry key={e.id} entry={e} />
            ))}
          </ul>
        </Card>
      )}

      {moreError && <Alert tone="error" className="mt-4">{getErrorMessage(moreError)}</Alert>}
      {entries.length > 0 && !done && (
        <div className="mt-6 flex justify-center">
          <Button variant="secondary" onClick={loadMore} loading={loadingMore}>
            Load older entries
          </Button>
        </div>
      )}
    </>
  )
}
