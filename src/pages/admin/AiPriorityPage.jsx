import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Plus, Search, Sparkles, Trash2, TriangleAlert } from 'lucide-react'
import DietMark from '@/components/catalogue/DietMark.jsx'
import Alert from '@/components/feedback/Alert.jsx'
import EmptyState from '@/components/feedback/EmptyState.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import StatusScreen from '@/components/feedback/StatusScreen.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import Field from '@/components/ui/Field.jsx'
import PageHeader from '@/components/ui/PageHeader.jsx'
import Switch from '@/components/ui/Switch.jsx'
import { useAsync } from '@/hooks/useAsync.js'
import { addPriorityDishes, listPriorityDishes, removePriorityDish, setPriorityActive } from '@/services/aiPriorityService.js'
import { listDishes } from '@/services/catalogueService.js'
import { getErrorMessage } from '@/utils/errors.js'

const MAX_RESULTS = 40

async function load() {
  const [dishes, priorities] = await Promise.all([listDishes(), listPriorityDishes()])
  return { dishes, priorities }
}

/** Why the planner can't suggest a dish right now (it only offers dishes on the public menu). */
const unavailableReason = (d) =>
  !d.is_available ? 'Marked unavailable' : d.category?.is_active === false ? 'Category hidden' : d.cuisine?.is_active === false ? 'Cuisine hidden' : null

/**
 * Admin: dishes the public AI Menu Planner should favour when they genuinely suit an event
 * (e.g. to use stock and reduce wastage). Internal only; never shown to customers.
 */
export default function AiPriorityPage() {
  const { data, error, loading, reload, setData } = useAsync(load)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState([])
  const [adding, setAdding] = useState(false)
  const [pendingId, setPendingId] = useState(null)

  const dishById = useMemo(() => new Map((data?.dishes ?? []).map((d) => [d.id, d])), [data])
  const priorityIds = useMemo(() => new Set((data?.priorities ?? []).map((p) => p.dish_id)), [data])
  const rows = useMemo(
    () => (data?.priorities ?? []).map((p) => ({ ...p, dish: dishById.get(p.dish_id) })).filter((p) => p.dish)
      .sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.dish.name.localeCompare(b.dish.name)),
    [data, dishById],
  )
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q || !data) return []
    return data.dishes
      .filter((d) => [d.name, d.category?.name, d.cuisine?.name, d.base_ingredients].some((v) => v?.toLowerCase().includes(q)))
      .slice(0, MAX_RESULTS)
  }, [data, query])

  if (loading && !data) return <PageLoader label="Loading dishes…" />
  if (error && !data) {
    return <StatusScreen icon={TriangleAlert} tone="error" title="We couldn't load the priority dishes" message={getErrorMessage(error)} actions={<Button onClick={reload}>Try again</Button>} />
  }

  const active = rows.filter((r) => r.is_active).length
  const replace = (saved) => setData((d) => ({ ...d, priorities: [...d.priorities.filter((p) => !saved.some((s) => s.dish_id === p.dish_id)), ...saved] }))

  async function addPicked() {
    setAdding(true)
    try {
      const saved = await addPriorityDishes(picked)
      replace(saved)
      toast.success(`${saved.length} dish${saved.length === 1 ? '' : 'es'} added to AI priorities.`)
      setPicked([])
      setQuery('')
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setAdding(false)
    }
  }

  async function toggle(row) {
    setPendingId(row.dish_id)
    try {
      replace([await setPriorityActive(row.dish_id, !row.is_active)])
      toast.success(`Priority ${row.is_active ? 'paused' : 'enabled'} for ${row.dish.name}.`)
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setPendingId(null)
    }
  }

  async function remove(row) {
    setPendingId(row.dish_id)
    try {
      await removePriorityDish(row.dish_id)
      setData((d) => ({ ...d, priorities: d.priorities.filter((p) => p.dish_id !== row.dish_id) }))
      toast.success(`${row.dish.name} removed from AI priorities.`)
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setPendingId(null)
    }
  }

  const togglePick = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))

  return (
    <>
      <PageHeader
        eyebrow="AI menu planner"
        title="AI priority dishes"
        description="Dishes the website's AI Menu Planner should favour when they genuinely suit an event, for example to use available stock and reduce wastage."
      />

      <Alert tone="info" className="mb-6" title="How priority works">
        The planner still puts the event first. Dietary needs, allergies, food preference, package limits and availability always apply, and a
        priority dish is only chosen when it fits a balanced menu. This list is internal: customers never see it, and they can change any
        suggested dish. With no active priorities, the planner works as usual.
      </Alert>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
        <Card>
          <CardHeader title="Add dishes" description="Search the menu by dish, category, cuisine or ingredient, then select one or more." />
          <CardBody className="space-y-4">
            <Field
              label="Search dishes"
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. paneer, Mocktails, Oriental"
              trailing={<Search className="mr-2.5 size-4 text-ink-400" aria-hidden="true" />}
            />
            {query.trim() && (
              results.length === 0 ? (
                <p className="text-sm text-ink-500">No dishes match "{query.trim()}".</p>
              ) : (
                <ul className="max-h-[26rem] divide-y divide-ivory-200 overflow-y-auto rounded-xl border border-ivory-200" aria-label="Search results">
                  {results.map((d) => {
                    const already = priorityIds.has(d.id)
                    const reason = unavailableReason(d)
                    return (
                      <li key={d.id}>
                        <label className={`flex items-start gap-3 px-3 py-2.5 text-sm pointer-coarse:min-h-11 ${already ? 'cursor-default bg-ivory-100/60' : 'cursor-pointer hover:bg-maroon-50/50'}`}>
                          <input type="checkbox" className="mt-1 size-4 shrink-0 accent-maroon-700" checked={already || picked.includes(d.id)} disabled={already} onChange={() => togglePick(d.id)} />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-2 font-medium text-ink-900">
                              <DietMark labels={d.dietary_labels} />
                              {d.name}
                              {already && <Badge tone="gold">Already a priority</Badge>}
                              {reason && <Badge>{reason}</Badge>}
                            </span>
                            <span className="block text-xs text-ink-500">{[d.category?.name, d.cuisine?.name].filter(Boolean).join(' · ')}</span>
                          </span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
              )
            )}
            {results.length === MAX_RESULTS && <p className="text-xs text-ink-400">Showing the first {MAX_RESULTS} matches. Refine your search to see more.</p>}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-ink-500">{picked.length ? `${picked.length} selected` : 'Nothing selected yet'}</p>
              <Button onClick={addPicked} loading={adding} disabled={!picked.length}>
                <Plus className="size-4" aria-hidden="true" />
                Add {picked.length || ''} to priorities
              </Button>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Priority dishes" description={rows.length ? `${active} active of ${rows.length}. Switch one off to pause it without removing it.` : undefined} />
          <CardBody>
            {rows.length === 0 ? (
              <EmptyState icon={Sparkles} title="No priority dishes" message="The planner chooses from the whole menu as usual. Search for dishes to add some." className="border-0 py-8" />
            ) : (
              <ul className="divide-y divide-ivory-200" aria-label="Priority dishes">
                {rows.map((row) => {
                  const reason = unavailableReason(row.dish)
                  return (
                    <li key={row.dish_id} className="flex items-center gap-3 py-3">
                      <DietMark labels={row.dish.dietary_labels} />
                      <div className="min-w-0 flex-1">
                        <p className={`truncate text-sm font-medium ${row.is_active ? 'text-ink-900' : 'text-ink-500'}`}>{row.dish.name}</p>
                        <p className="text-xs text-ink-500">
                          {[row.dish.category?.name, row.dish.cuisine?.name].filter(Boolean).join(' · ')}
                          {reason && <span className="text-gold-700"> · {reason}: not suggested until it's back on the menu</span>}
                        </p>
                      </div>
                      <Switch checked={row.is_active} onChange={() => toggle(row)} disabled={pendingId === row.dish_id} label={`Priority for ${row.dish.name}`} />
                      <Button variant="ghost" size="sm" className="px-2 text-danger-600 hover:bg-danger-50" onClick={() => remove(row)} disabled={pendingId === row.dish_id} aria-label={`Remove ${row.dish.name} from priorities`}>
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    </li>
                  )
                })}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  )
}
