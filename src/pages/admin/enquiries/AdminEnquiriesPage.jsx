import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronDown, ClipboardList, Layers, Plus, Search, TriangleAlert, X } from 'lucide-react'
import Alert from '@/components/feedback/Alert.jsx'
import EmptyState from '@/components/feedback/EmptyState.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import StatusScreen from '@/components/feedback/StatusScreen.jsx'
import Button from '@/components/ui/Button.jsx'
import Field from '@/components/ui/Field.jsx'
import { FilterChip } from '@/components/ui/FilterChips.jsx'
import PageHeader from '@/components/ui/PageHeader.jsx'
import { ENQUIRY_FILTERS } from '@/constants/quotation.js'
import { useAsync } from '@/hooks/useAsync.js'
import { listAllEnquiries } from '@/services/adminEnquiryService.js'
import { listActiveSalespersons } from '@/services/staffService.js'
import { cn } from '@/utils/cn.js'
import { todayInIndia } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatPrice } from '@/utils/format.js'
import { openRequest } from '@/utils/negotiation.js'
import { latestVersion } from '@/utils/quotation.js'
import EnquiryListCard from './EnquiryListCard.jsx'

const hasOpenRequest = (enq) => enq.quotations.some((q) => openRequest(q.negotiations))
const clientKeyOf = (enq) => enq.customer_ref || enq.contact_phone || enq.id
const quoteAmountOf = (enq) => {
  const v = latestVersion(enq.quotations?.[0])
  const n = Number(v?.total_amount)
  return Number.isFinite(n) && v?.total_amount !== null && v?.total_amount !== undefined ? n : 0
}

function matches(enq, term) {
  if (!term) return true
  return [enq.enquiry_number, enq.contact_name, enq.contact_phone, enq.company_name, enq.event?.venue_name, enq.quotations[0]?.quotation_number]
    .some((v) => v?.toLowerCase().includes(term))
}

function ClientGroup({ group, today, salespersons, onAssigned }) {
  const [open, setOpen] = useState(true)
  return (
    <section className="rounded-2xl border border-ivory-200 bg-ivory-100/60 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-left"
        >
          <ChevronDown className={cn('size-4 shrink-0 text-ink-500 transition-transform', !open && '-rotate-90')} aria-hidden="true" />
          <span className="text-base font-semibold text-maroon-800">{group.name}</span>
          <span className="rounded-full bg-ivory-50 px-2.5 py-0.5 text-xs font-semibold text-ink-700 ring-1 ring-ivory-300">
            {group.items.length} {group.items.length === 1 ? 'enquiry' : 'enquiries'}
          </span>
          <span className="text-xs font-medium text-ink-500 tabular-nums">
            {group.totalGuests.toLocaleString('en-IN')} guests
          </span>
          {group.totalValue > 0 && (
            <span className="text-sm font-bold text-maroon-800 tabular-nums">{formatPrice(group.totalValue)}</span>
          )}
        </button>
      </div>
      {open && (
        <ul className="space-y-2.5">
          {group.items.map((enq) => (
            <EnquiryListCard
              key={enq.id}
              enq={enq}
              clientCount={group.items.length}
              today={today}
              salespersons={salespersons}
              onAssigned={onAssigned}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

export default function AdminEnquiriesPage() {
  const { data: enquiries, error, loading, reload } = useAsync(listAllEnquiries)
  const { data: salespersons } = useAsync(() => listActiveSalespersons().catch(() => []), [])
  const [params] = useSearchParams()
  // The dashboard links straight to the price requests.
  const [filter, setFilter] = useState(params.get('filter') === 'requests' ? 'requests' : 'open')
  const [query, setQuery] = useState('')
  const [sortBy, setSortBy] = useState('default')
  const [groupByClient, setGroupByClient] = useState(false)
  const [passedOnly, setPassedOnly] = useState(false)
  const [clientFilter, setClientFilter] = useState(null) // { key, name }

  const today = todayInIndia()

  const counts = useMemo(() => {
    const result = {}
    for (const [key, , statuses] of ENQUIRY_FILTERS) {
      result[key] = enquiries?.filter((e) => statuses.includes(e.status)).length ?? 0
    }
    result.requests = enquiries?.filter(hasOpenRequest).length ?? 0
    return result
  }, [enquiries])

  const passedActiveCount = useMemo(
    () =>
      (enquiries ?? []).filter(
        (e) => ['submitted', 'under_review', 'quoted'].includes(e.status) && e.event?.event_date && e.event.event_date < today,
      ).length,
    [enquiries, today],
  )

  const clientCounts = useMemo(() => {
    const map = new Map()
    for (const e of enquiries ?? []) {
      const k = clientKeyOf(e)
      map.set(k, (map.get(k) ?? 0) + 1)
    }
    return map
  }, [enquiries])

  const visible = useMemo(() => {
    if (!enquiries) return []
    const statuses = ENQUIRY_FILTERS.find(([key]) => key === filter)?.[2]
    const term = query.trim().toLowerCase()
    const list = enquiries.filter((e) => {
      if (passedOnly) {
        if (!['submitted', 'under_review', 'quoted'].includes(e.status) || !e.event?.event_date || e.event.event_date >= today) return false
      } else if (filter === 'requests') {
        if (!hasOpenRequest(e)) return false
      } else if (statuses && !statuses.includes(e.status)) {
        return false
      }
      if (clientFilter && clientKeyOf(e) !== clientFilter.key) return false
      return matches(e, term)
    })

    const mode = sortBy === 'default' ? (filter === 'open' || filter === 'confirmed' || filter === 'quoted' ? 'nearest' : 'newest') : sortBy
    if (mode === 'nearest') {
      return [...list].sort((a, b) => (a.event?.event_date ?? '9999-99-99').localeCompare(b.event?.event_date ?? '9999-99-99'))
    }
    if (mode === 'highest') {
      return [...list].sort((a, b) => quoteAmountOf(b) - quoteAmountOf(a))
    }
    return list
  }, [enquiries, filter, query, sortBy, passedOnly, clientFilter, today])

  const queueSummary = useMemo(() => {
    let totalValue = 0
    let quotedCount = 0
    let unassignedCount = 0
    for (const e of visible) {
      const amt = quoteAmountOf(e)
      if (amt > 0) {
        totalValue += amt
        quotedCount += 1
      }
      if (!e.assignee) unassignedCount += 1
    }
    return { totalValue, quotedCount, unassignedCount }
  }, [visible])

  const grouped = useMemo(() => {
    if (!groupByClient) return []
    const map = new Map()
    for (const e of visible) {
      const key = clientKeyOf(e)
      if (!map.has(key)) {
        map.set(key, { key, name: e.contact_name, items: [], totalGuests: 0, totalValue: 0 })
      }
      const g = map.get(key)
      g.items.push(e)
      g.totalGuests += Number(e.event?.guest_count) || 0
      g.totalValue += quoteAmountOf(e)
    }
    return [...map.values()]
  }, [visible, groupByClient])

  if (loading && !enquiries) return <PageLoader label="Loading enquiries…" />
  if (error) {
    return (
      <StatusScreen
        icon={TriangleAlert}
        tone="error"
        title="Couldn't load enquiries"
        message={getErrorMessage(error)}
        actions={<Button onClick={reload}>Try again</Button>}
      />
    )
  }

  return (
    <>
      <PageHeader
        eyebrow="Bookings"
        title="Enquiries"
        description={`${counts.quoted} awaiting customer · ${counts.confirmed} confirmed · ${counts.closed} closed · ${counts.open} need action`}
        actions={
          <Button to="/admin/events/new" size="sm">
            <Plus className="size-4" aria-hidden="true" />
            New enquiry
          </Button>
        }
      />

      {enquiries.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No enquiries yet"
          message="When customers send an enquiry from their account, it will appear here."
        />
      ) : (
        <>
          {passedActiveCount > 0 && (
            <Alert tone="warning" className="mb-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>
                  {passedActiveCount} {passedActiveCount === 1 ? 'event has' : 'events have'} already passed. Close them or move the date.
                </span>
                <Button
                  size="sm"
                  variant={passedOnly ? 'primary' : 'secondary'}
                  onClick={() => setPassedOnly((v) => !v)}
                >
                  {passedOnly ? 'Showing passed · Reset' : 'Review'}
                </Button>
              </div>
            </Alert>
          )}

          <div className="mb-4 space-y-3">
            <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
              {ENQUIRY_FILTERS.map(([key, label]) => (
                <FilterChip
                  key={key}
                  active={!passedOnly && filter === key}
                  onClick={() => {
                    setPassedOnly(false)
                    setFilter(key)
                  }}
                >
                  {label} <span className="opacity-70">({counts[key]})</span>
                </FilterChip>
              ))}
              <FilterChip
                active={!passedOnly && filter === 'requests'}
                onClick={() => {
                  setPassedOnly(false)
                  setFilter('requests')
                }}
              >
                Price requests <span className="opacity-70">({counts.requests})</span>
              </FilterChip>
              <FilterChip
                active={!passedOnly && filter === 'all'}
                onClick={() => {
                  setPassedOnly(false)
                  setFilter('all')
                }}
              >
                All <span className="opacity-70">({enquiries.length})</span>
              </FilterChip>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <Field
                label="Search"
                type="search"
                className="flex-1"
                placeholder="Name, phone, venue or number"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                trailing={<Search className="mr-2.5 size-4 text-ink-400" aria-hidden="true" />}
              />
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label htmlFor="enq-sort" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-ink-500">
                    Sort
                  </label>
                  <select
                    id="enq-sort"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="h-11 rounded-xl border border-ivory-300 bg-ivory-50 px-3 text-sm font-medium text-ink-900 focus:border-maroon-600 focus:outline-none"
                  >
                    <option value="default">Smart order</option>
                    <option value="nearest">Nearest event first</option>
                    <option value="newest">Newest enquiry first</option>
                    <option value="highest">Highest quote value</option>
                  </select>
                </div>

                <button
                  type="button"
                  aria-pressed={groupByClient}
                  onClick={() => setGroupByClient((v) => !v)}
                  className={cn(
                    'inline-flex h-11 items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition',
                    groupByClient
                      ? 'border-maroon-800 bg-maroon-800 text-ivory-50'
                      : 'border-ivory-300 bg-ivory-50 text-ink-700 hover:border-maroon-600 hover:text-maroon-800',
                  )}
                >
                  <Layers className="size-4" aria-hidden="true" />
                  Group by client
                </button>
              </div>
            </div>
          </div>

          {visible.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ivory-200 bg-ivory-50 px-4 py-2.5 text-sm shadow-sm">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="font-semibold text-ink-900 tabular-nums">
                  {visible.length} {visible.length === 1 ? 'enquiry' : 'enquiries'}
                </span>
                {queueSummary.totalValue > 0 && (
                  <span className="text-ink-700">
                    Total quoted value:{' '}
                    <strong className="font-bold text-maroon-800 tabular-nums">{formatPrice(queueSummary.totalValue)}</strong>
                    <span className="ml-1 text-xs text-ink-500">({queueSummary.quotedCount} priced)</span>
                  </span>
                )}
                {queueSummary.unassignedCount > 0 && (
                  <span className="text-xs font-semibold text-[#7c3f00]">{queueSummary.unassignedCount} unassigned</span>
                )}
              </div>

              {(clientFilter || passedOnly) && (
                <div className="flex flex-wrap items-center gap-2">
                  {clientFilter && (
                    <button
                      type="button"
                      onClick={() => setClientFilter(null)}
                      className="inline-flex items-center gap-1 rounded-full border border-maroon-600/35 bg-maroon-50 px-2.5 py-0.5 text-xs font-semibold text-maroon-800 hover:bg-maroon-100"
                    >
                      Client: {clientFilter.name}
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {passedOnly && (
                    <button
                      type="button"
                      onClick={() => setPassedOnly(false)}
                      className="inline-flex items-center gap-1 rounded-full border border-amber-700/35 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-[#7c3f00]"
                    >
                      Passed events only
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {visible.length === 0 ? (
            <EmptyState
              icon={Search}
              title="Nothing here"
              message={query ? 'No enquiries match your search.' : filter === 'requests' ? 'No customer is waiting for an answer on price or changes.' : 'No enquiries have this status.'}
              action={
                (query || filter !== 'all' || passedOnly || clientFilter) && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setQuery('')
                      setPassedOnly(false)
                      setClientFilter(null)
                      setFilter('all')
                    }}
                  >
                    Show all enquiries
                  </Button>
                )
              }
            />
          ) : groupByClient ? (
            <div className="space-y-4" aria-label="Enquiries grouped by client">
              {grouped.map((group) => (
                <ClientGroup
                  key={group.key}
                  group={group}
                  today={today}
                  salespersons={salespersons}
                  onAssigned={reload}
                />
              ))}
            </div>
          ) : (
            <ul className="space-y-2.5" aria-label="Enquiries">
              {visible.map((enq) => (
                <EnquiryListCard
                  key={enq.id}
                  enq={enq}
                  clientCount={clientCounts.get(clientKeyOf(enq)) ?? 1}
                  today={today}
                  salespersons={salespersons}
                  onAssigned={reload}
                  onSelectClient={
                    clientFilter
                      ? undefined
                      : (key, name) => setClientFilter({ key, name })
                  }
                />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  )
}
