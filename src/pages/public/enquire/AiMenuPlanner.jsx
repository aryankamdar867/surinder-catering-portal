import { useEffect, useMemo, useRef } from 'react'
import { Check, ChevronUp, Info, ListChecks, RefreshCw, ShieldAlert, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import DietMark from '@/components/catalogue/DietMark.jsx'
import Alert from '@/components/feedback/Alert.jsx'
import Button from '@/components/ui/Button.jsx'
import ChipToggle from '@/components/ui/ChipToggle.jsx'
import Field from '@/components/ui/Field.jsx'
import { requestMenuPlan } from '@/ai/publicMenuPlan.js'
import { applyPlannedDishes, dietaryFromText } from '@/utils/menuPlan.js'
import { courseOptions } from '@/utils/pricing.js'

// The AI Menu Planner, on the PUBLIC enquiry form only (step 2, inside a function's menu).
// It suggests; the customer decides: apply all or some, regenerate, change preferences, or
// ignore it. Applying fills the form's own dish selection, which stays fully editable.
// Add-on ideas are only listed, never added (so they never change the estimate by themselves).

const DIETARY = [
  ['jain', 'Jain'],
  ['vegan', 'Vegan'],
  ['no_onion', 'No onion'],
  ['no_garlic', 'No garlic'],
]

const basisOf = (fn) => `${fn.package_id}|${fn.food_preference}`

export default function AiMenuPlanner({ fn, pkg, details, catalogue, state, setState, onApply }) {
  const abortRef = useRef(null)
  useEffect(() => () => abortRef.current?.abort(), [])

  const dishById = useMemo(() => new Map(catalogue.dishes.map((d) => [d.id, d])), [catalogue])
  const addonById = useMemo(() => new Map(catalogue.addon_categories.flatMap((c) => c.addons).map((a) => [a.id, a])), [catalogue])
  // Cuisines this package actually offers for this preference, most common first.
  const cuisines = useMemo(() => {
    const counts = new Map()
    for (const c of courseOptions(pkg, fn.food_preference, catalogue)) for (const d of c.dishes) if (d.cuisine) counts.set(d.cuisine, (counts.get(d.cuisine) ?? 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name]) => name)
  }, [pkg, fn.food_preference, catalogue])

  const options = state.options ?? { cuisines: [], dietary: dietaryFromText(details.dietary_requirements), allergies: '', preferences: '' }
  const setOptions = (patch) => setState({ options: { ...options, ...patch } })
  const stale = state.result && state.basis !== basisOf(fn)
  const loading = state.status === 'loading'
  const missing = [!details.event_type && 'event type', !(Number.parseInt(fn.guest_count, 10) > 0) && 'number of guests'].filter(Boolean)

  async function generate({ again = false } = {}) {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const avoid = again && state.result ? state.result.dishes.map((d) => d.dish_id) : []
    setState({ status: 'loading', error: '', message: '', options })
    try {
      const result = await requestMenuPlan({ details, fn, options, avoid }, { signal: controller.signal })
      setState({ status: 'done', result, basis: basisOf(fn), excluded: [] })
    } catch (err) {
      if (err.name === 'AbortError') return
      setState({ status: state.result ? 'done' : 'idle', error: err.message })
    }
  }

  function cancel() {
    abortRef.current?.abort()
    setState({ status: state.result ? 'done' : 'idle' })
  }

  function apply() {
    const ids = state.result.dishes.map((d) => d.dish_id).filter((id) => !state.excluded.includes(id))
    const { dishes, added, skipped } = applyPlannedDishes(fn, pkg, catalogue, ids)
    onApply(dishes)
    const extra = skipped.length ? ` ${skipped.length} could not be added because those courses are already full.` : ''
    setState({
      result: null, status: 'idle', open: false, excluded: [],
      message: added.length ? `Added ${added.length} dish${added.length === 1 ? '' : 'es'} to your menu. You can change any of them below.${extra}` : `No dishes were added.${extra}`,
    })
  }

  const toggleDish = (id) => setState({ excluded: state.excluded.includes(id) ? state.excluded.filter((x) => x !== id) : [...state.excluded, id] })

  // --- Collapsed --------------------------------------------------------------------
  if (!state.open && !state.result && !loading) {
    return (
      <div className="space-y-3">
        <div className="flex flex-col gap-3 rounded-2xl border border-gold-300 bg-gold-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-ivory-50 text-gold-600 ring-1 ring-gold-300">
              <Sparkles className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-maroon-800">Not sure what to choose?</p>
              <p className="text-sm text-ink-500">Get a balanced {pkg.name} menu planned for your event, then change anything you like.</p>
            </div>
          </div>
          <Button type="button" size="sm" className="w-full shrink-0 sm:w-auto" onClick={() => setState({ open: true, error: '', message: '' })}>
            <Sparkles className="size-4" aria-hidden="true" />
            Plan My Menu with AI
          </Button>
        </div>
        {state.message && <Alert tone="success">{state.message}</Alert>}
      </div>
    )
  }

  // --- Open: preferences, loading or result -----------------------------------------------
  const items = (state.result?.dishes ?? []).map((s) => ({ ...s, dish: dishById.get(s.dish_id) })).filter((s) => s.dish)
  const chosen = items.filter((s) => !state.excluded.includes(s.dish_id)).length
  const byCourse = items.reduce((groups, s) => {
    const g = groups.find((x) => x.course === s.course) ?? groups[groups.push({ course: s.course, items: [] }) - 1]
    g.items.push(s)
    return groups
  }, [])
  const addons = (state.result?.addons ?? []).map((a) => ({ ...a, addon: addonById.get(a.addon_id) })).filter((a) => a.addon)
  const showForm = !state.result && !loading
  // One shared staff check is said once in the notice, not under every dish.
  const checks = [...new Set(items.map((s) => s.verify).filter(Boolean))]
  const sharedCheck = checks.length === 1 && items.every((s) => s.verify) ? checks[0] : null

  return (
    <section aria-label="AI menu planner" className="overflow-hidden rounded-2xl border border-gold-300 bg-ivory-50 shadow-card">
      <header className="flex items-center justify-between gap-3 border-b border-gold-300/70 bg-gold-50 px-4 py-3">
        <p className="flex items-center gap-2 text-sm font-semibold text-maroon-800">
          <Sparkles className="size-4 text-gold-600" aria-hidden="true" />
          AI menu planner
          <span className="font-normal text-ink-500">· {pkg.name}</span>
        </p>
        {!loading && (
          <button type="button" onClick={() => setState({ open: false, result: null, status: 'idle', error: '' })} className="grid size-8 place-items-center rounded-lg text-ink-500 hover:bg-maroon-50 hover:text-maroon-800 pointer-coarse:size-11" aria-label="Close the menu planner">
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
      </header>

      <div className="space-y-4 p-4" aria-live="polite">
        {showForm && (
          <>
            {missing.length > 0 && <Alert tone="warning">Add the {missing.join(' and ')} in step 1 first, so the menu suits your event.</Alert>}
            {cuisines.length > 1 && (
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-ink-700">Preferred cuisines <span className="font-normal text-ink-400">(optional)</span></legend>
                <div className="flex flex-wrap gap-2">
                  {cuisines.map((c) => (
                    <ChipToggle key={c} checked={options.cuisines.includes(c)} onChange={(on) => setOptions({ cuisines: on ? [...options.cuisines, c] : options.cuisines.filter((x) => x !== c) })}>
                      {c}
                    </ChipToggle>
                  ))}
                </div>
              </fieldset>
            )}
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-ink-700">Dietary requirements <span className="font-normal text-ink-400">(for the whole menu)</span></legend>
              <div className="flex flex-wrap gap-2">
                {DIETARY.map(([key, label]) => (
                  <ChipToggle key={key} checked={options.dietary.includes(key)} onChange={(on) => setOptions({ dietary: on ? [...options.dietary, key] : options.dietary.filter((x) => x !== key) })}>
                    {label}
                  </ChipToggle>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Allergies" optional maxLength={200} value={options.allergies} onChange={(e) => setOptions({ allergies: e.target.value })} placeholder="e.g. peanuts, shellfish" />
              <Field label="Anything else?" optional maxLength={500} value={options.preferences} onChange={(e) => setOptions({ preferences: e.target.value })} placeholder="e.g. more North Indian starters, a light dessert" />
            </div>
            <p className="flex gap-2 text-xs text-ink-500">
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              Only your event and menu preferences are used, never your name or contact details. Suggestions come from our current menu and stay within your package.
            </p>
            {state.error && <Alert tone="error">{state.error}</Alert>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="ghost" size="sm" onClick={() => setState({ open: false, error: '' })}>Not now</Button>
              <Button type="button" size="sm" onClick={() => generate()} disabled={missing.length > 0}>
                <Sparkles className="size-4" aria-hidden="true" />
                Plan my menu
              </Button>
            </div>
          </>
        )}

        {loading && (
          <div>
            <p className="text-sm text-ink-700">Planning a balanced menu for your event. This usually takes 10–30 seconds…</p>
            <div className="mt-3 space-y-2" aria-hidden="true">
              {[0, 1, 2].map((i) => <div key={i} className="h-11 animate-pulse rounded-xl bg-ivory-200/70" />)}
            </div>
            <div className="mt-3 flex justify-end">
              <Button type="button" variant="ghost" size="sm" onClick={cancel}>Cancel</Button>
            </div>
          </div>
        )}

        {state.result && !loading && (
          <>
            {stale && <Alert tone="warning">You changed the package or food preference since this menu was planned. Plan again to match your new choice.</Alert>}
            {state.result.summary && <p className="text-sm leading-relaxed text-ink-700">{state.result.summary}</p>}
            {items.some((s) => s.verify) && (
              <Alert tone="warning" title="Our team will confirm your dietary needs">
                {sharedCheck && <span className="block font-medium">{sharedCheck.replace('Our team will confirm', 'For every dish, our team will confirm')}</span>}
                Full recipes and allergen details aren&rsquo;t listed on our online menu, so please don&rsquo;t treat any dish as suitable or allergy-safe until our team has checked it with the kitchen.
              </Alert>
            )}
            {state.error && <Alert tone="error">{state.error}</Alert>}
            {state.result.warnings?.length > 0 && (
              <Alert tone="warning" title="About dishes you already chose">
                <ul className="list-disc pl-4">{state.result.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
              </Alert>
            )}

            <div className="divide-y divide-ivory-200 rounded-xl border border-ivory-200">
              {byCourse.map((g) => (
                <fieldset key={g.course} className="px-3 py-3 sm:px-4">
                  <legend className="sr-only">{g.course}</legend>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gold-600" aria-hidden="true">{g.course}</p>
                  <ul className="space-y-2">
                    {g.items.map(({ dish, reason, verify }) => {
                      const on = !state.excluded.includes(dish.id)
                      return (
                        <li key={dish.id}>
                          <label className="flex cursor-pointer items-start gap-3 rounded-lg p-1 hover:bg-maroon-50/50 pointer-coarse:min-h-11">
                            <input type="checkbox" className="mt-1 size-4 shrink-0 accent-maroon-700" checked={on} disabled={stale} onChange={() => toggleDish(dish.id)} />
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-2 text-sm font-medium text-ink-900">
                                <DietMark labels={dish.dietary_labels} />
                                {dish.name}
                                {fn.dishes.includes(dish.id) && <span className="text-xs font-normal text-maroon-700">already chosen</span>}
                              </span>
                              {reason && <span className="mt-0.5 block text-sm text-ink-500">{reason}</span>}
                              {verify && !sharedCheck && (
                                <span className="mt-1 flex items-start gap-1.5 text-xs font-medium text-gold-700">
                                  <ShieldAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                                  {verify}
                                </span>
                              )}
                            </span>
                          </label>
                        </li>
                      )
                    })}
                  </ul>
                </fieldset>
              ))}
            </div>

            {state.result.unfilled?.length > 0 && (
              <p className="text-sm text-ink-500">
                Still open in your package: {state.result.unfilled.map((u) => `${u.remaining} ${u.course.toLowerCase()}`).join(', ')}. Choose these below.
              </p>
            )}
            {state.result.notes && <Alert tone="info">{state.result.notes}</Alert>}
            {addons.length > 0 && (
              <div className="rounded-xl border border-ivory-200 bg-ivory-100/60 p-3 sm:p-4">
                <p className="text-sm font-semibold text-maroon-800">Optional add-ons you might like</p>
                <p className="text-xs text-ink-500">Not added to your enquiry. You can choose them in step 3; some have an extra charge.</p>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {addons.map(({ addon, reason }) => (
                    <li key={addon.id}><span className="font-medium text-ink-900">{addon.name}</span>{reason && <span className="text-ink-500"> – {reason}</span>}</li>
                  ))}
                </ul>
              </div>
            )}

            <p className="text-xs text-ink-400">Untick anything you don't want. Our team reviews every menu before your quotation.</p>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
              <Button type="button" variant="ghost" size="sm" onClick={() => setState({ result: null, status: 'idle', error: '' })}>
                <SlidersHorizontal className="size-4" aria-hidden="true" />
                Change preferences
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={() => generate({ again: true })}>
                <RefreshCw className="size-4" aria-hidden="true" />
                Regenerate
              </Button>
              <Button type="button" size="sm" onClick={apply} disabled={stale || chosen === 0}>
                {chosen === items.length ? <ListChecks className="size-4" aria-hidden="true" /> : <Check className="size-4" aria-hidden="true" />}
                Apply {chosen} dish{chosen === 1 ? '' : 'es'}
              </Button>
            </div>
            <button type="button" onClick={() => setState({ open: false, result: null, status: 'idle', error: '' })} className="mx-auto flex items-center gap-1 text-xs font-medium text-ink-500 hover:text-maroon-800 pointer-coarse:min-h-11">
              <ChevronUp className="size-3.5" aria-hidden="true" />
              Ignore suggestions
            </button>
          </>
        )}
      </div>
    </section>
  )
}
