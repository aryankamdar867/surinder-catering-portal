import { useState } from 'react'
import { ChevronDown, Plus, Trash2 } from 'lucide-react'
import DietMark from '@/components/catalogue/DietMark.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody } from '@/components/ui/Card.jsx'
import Field from '@/components/ui/Field.jsx'
import ToggleGroup from '@/components/ui/ToggleGroup.jsx'
import { FOOD_PREFERENCES, PRICE_IN_QUOTATION, SEGMENTS } from '@/constants/packages.js'
import { cn } from '@/utils/cn.js'
import { addToIsoDate, todayInIndia } from '@/utils/dates.js'
import { formatPrice } from '@/utils/format.js'
import { nextFunction } from '@/utils/eventForm.js'
import { courseOptions, eventEstimate, packageRate } from '@/utils/pricing.js'

// One event/menu builder for everyone. The parts below are used one per step by the public
// enquiry form (FunctionBasics → PackageChooser → AddonChooser + FunctionNotes) and all
// together by the staff event form (EventBuilder). Estimates only: the database prices it.

const FUNCTION_NAMES = ['Mehendi', 'Haldi', 'Sangeet', 'Wedding', 'Reception', 'Lunch', 'Dinner', 'Conference']

// An unset rate reads "On request" until that package is chosen, then the quotation message.
function rateLabel(pkg, preference, selected) {
  if (pkg.is_custom) return 'Priced by our team'
  const { rate } = packageRate(pkg, preference)
  if (rate !== null) return `${formatPrice(rate)} / guest`
  return selected ? PRICE_IN_QUOTATION : 'On request'
}

const fieldId = (fn, k) => `fn-${fn.key}-${k}`

/** Keeps only the dishes that fit a package + food preference (e.g. drops non-veg after Veg). */
function fittingDishes(fn, pkg, preference, catalogue) {
  if (!pkg) return fn.dishes
  const allowed = new Set(courseOptions(pkg, preference, catalogue).flatMap((c) => c.dishes.map((d) => d.id)))
  return fn.dishes.filter((d) => allowed.has(d))
}

function DishChoices({ fn, pkg, catalogue, onToggle }) {
  const courses = courseOptions(pkg, fn.food_preference, catalogue)
  const [open, setOpen] = useState(() => (pkg.is_custom ? null : courses[0]?.label ?? null))
  if (!courses.length) return <p className="text-sm text-ink-500">This package's menu is being prepared. Add your preferences in the notes.</p>
  return (
    <div className="divide-y divide-ivory-200 rounded-xl border border-ivory-200">
      {courses.map((c) => {
        const chosen = c.dishes.filter((d) => fn.dishes.includes(d.id)).length
        const full = c.choices !== null && chosen >= c.choices
        const expanded = open === c.label
        return (
          <div key={c.label}>
            <button
              type="button"
              onClick={() => setOpen(expanded ? null : c.label)}
              aria-expanded={expanded}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm"
            >
              <span className="font-medium text-ink-900">
                {c.label}
                <span className="ml-2 font-normal text-ink-500">
                  {c.choices === null ? `${chosen} chosen` : `${chosen} of ${c.choices} chosen`}
                </span>
              </span>
              <ChevronDown className={cn('size-4 text-ink-400 transition', expanded && 'rotate-180')} aria-hidden="true" />
            </button>
            {expanded && (
              <ul className="grid gap-2 px-4 pb-4 sm:grid-cols-2">
                {c.dishes.map((d) => {
                  const on = fn.dishes.includes(d.id)
                  const disabled = !on && full
                  return (
                    <li key={d.id}>
                      <label className={cn('flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm pointer-coarse:min-h-11', on ? 'border-maroon-600 bg-maroon-50' : 'border-ivory-200 bg-ivory-50', disabled && 'cursor-not-allowed opacity-50')}>
                        <input type="checkbox" className="mt-0.5 accent-maroon-700" checked={on} disabled={disabled} onChange={() => onToggle(d.id)} />
                        <DietMark labels={d.dietary_labels} className="mt-0.5" />
                        <span className="min-w-0">
                          <span className="font-medium text-ink-900">{d.name}</span>
                          {(d.description || d.base_ingredients) && <span className="mt-0.5 block text-xs leading-snug text-ink-500">{d.description || d.base_ingredients}</span>}
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** Name, date, time, guests (with the minimum beside it), food preference; pricing segment for staff. */
export function FunctionBasics({ fn, catalogue, staff = false, minDate, minGuests, errors = {}, onChange }) {
  const set = (patch) => onChange({ ...fn, ...patch })
  const pkg = catalogue.packages.find((p) => p.id === fn.package_id)
  const id = (k) => fieldId(fn, k)
  const guests = Number.parseInt(fn.guest_count, 10)
  const below = guests > 0 && guests < minGuests
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <div className="sm:col-span-2">
        <Field id={id('name')} label="Function name" value={fn.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} error={errors.name} list={id('names')} placeholder="e.g. Mehendi" />
        <datalist id={id('names')}>
          {FUNCTION_NAMES.map((n) => <option key={n} value={n} />)}
        </datalist>
      </div>
      <Field id={id('date')} label="Date" type="date" min={minDate} max={addToIsoDate(todayInIndia(), { years: 2 })} value={fn.function_date} onChange={(e) => set({ function_date: e.target.value })} error={errors.function_date} />
      <Field id={id('time')} label="Time" optional type="time" value={fn.function_time} onChange={(e) => set({ function_time: e.target.value })} />
      <Field
        id={id('guests')}
        label="Guests"
        type="number"
        inputMode="numeric"
        min={1}
        max={100000}
        value={fn.guest_count}
        onChange={(e) => set({ guest_count: e.target.value })}
        error={errors.guest_count}
        hint={below ? `Minimum ${minGuests} guests. We'll bill for ${minGuests}.` : `Minimum ${minGuests} guests`}
      />
      <div className="sm:col-span-2 lg:col-span-3">
        <ToggleGroup
          label="Food preference"
          options={Object.entries(FOOD_PREFERENCES).map(([value, p]) => ({ value, label: p.label }))}
          value={fn.food_preference}
          onChange={(food_preference) => set({ food_preference, dishes: fittingDishes(fn, pkg, food_preference, catalogue) })}
        />
      </div>
      {staff && (
        <div className="sm:col-span-2 lg:col-span-4">
          <ToggleGroup label="Pricing segment" size="sm" options={Object.entries(SEGMENTS).map(([value, label]) => ({ value, label }))} value={fn.segment} onChange={(segment) => set({ segment })} />
        </div>
      )}
    </div>
  )
}

/**
 * Package cards and, once one is chosen, its menu. `menuTools` (optional) renders above the
 * dish list: the public enquiry form puts its AI Menu Planner there; staff forms pass nothing.
 */
export function PackageChooser({ fn, catalogue, errors = {}, onChange, menuTools = null }) {
  const set = (patch) => onChange({ ...fn, ...patch })
  const pkg = catalogue.packages.find((p) => p.id === fn.package_id)
  const errorId = fieldId(fn, 'package-error')
  const toggleDish = (dishId) => set({ dishes: fn.dishes.includes(dishId) ? fn.dishes.filter((d) => d !== dishId) : [...fn.dishes, dishId] })
  return (
    <div className="space-y-6">
      <fieldset aria-describedby={errors.package_id ? errorId : undefined}>
        <legend className="mb-2 text-sm font-medium text-ink-700">Package</legend>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {catalogue.packages.map((p) => {
            const active = p.id === fn.package_id
            return (
              <label key={p.id} className={cn('cursor-pointer rounded-2xl border p-4 transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-maroon-600', active ? 'border-maroon-700 bg-maroon-50 shadow-sm' : errors.package_id ? 'border-danger-500 bg-ivory-50' : 'border-ivory-300 bg-ivory-50 hover:border-maroon-600')}>
                <input
                  type="radio"
                  className="sr-only"
                  name={fieldId(fn, 'package')}
                  id={p === catalogue.packages[0] ? fieldId(fn, 'package') : undefined}
                  value={p.id}
                  checked={active}
                  onChange={() => {
                    const next = catalogue.packages.find((x) => x.id === p.id)
                    set({ package_id: p.id, dishes: fittingDishes(fn, next, fn.food_preference, catalogue) })
                  }}
                />
                <span className="block font-display text-2xl font-semibold text-maroon-900">{p.name}</span>
                <span className={cn('mt-1 block text-sm font-semibold', packageRate(p, fn.food_preference).rate === null && !p.is_custom ? 'text-gold-600' : 'text-maroon-700')}>{rateLabel(p, fn.food_preference, active)}</span>
                {p.description && <span className="mt-1 block text-xs text-ink-500">{p.description}</span>}
              </label>
            )
          })}
        </div>
        {errors.package_id && <p id={errorId} className="mt-1.5 text-xs font-medium text-danger-600">{errors.package_id}</p>}
      </fieldset>

      {pkg && (
        <div>
          <p className="mb-2 text-sm font-medium text-ink-700">
            {pkg.is_custom ? 'Choose your dishes' : `${pkg.name} menu – choose your dishes`}
            <span className="ml-2 font-normal text-ink-400">{fn.dishes.length} selected</span>
          </p>
          {menuTools && <div className="mb-3">{menuTools}</div>}
          <DishChoices key={`${pkg.id}-${fn.food_preference}`} fn={fn} pkg={pkg} catalogue={catalogue} onToggle={toggleDish} />
        </div>
      )}
    </div>
  )
}

// Add-ons the customer picks: not the ones included in every package, and not the dietary
// labels (dietary needs are asked once, in the event details).
const pickable = (a) => !a.is_included && !a.is_dietary
const priceKind = (a) => (a.pricing_method === 'free' ? 'free' : a.price === null || a.price === undefined ? 'request' : 'priced')
const pricedLabel = (a) => `${formatPrice(a.price)} ${a.pricing_method === 'per_guest' ? '/ guest' : a.pricing_method === 'per_function' ? '/ function' : ''}`.trim()

/** A group's shared price note, so it is said once instead of on every add-on. */
function groupNote(addons) {
  const kinds = new Set(addons.map(priceKind))
  if (kinds.size !== 1) return null
  return kinds.has('request') ? 'Prices on request' : kinds.has('free') ? 'No charge' : null
}

function AddonGroup({ fn, group, addons, onToggle }) {
  const selected = addons.filter((a) => fn.addons.some((x) => x.addon_id === a.id)).length
  const [open, setOpen] = useState(selected > 0)
  const note = groupNote(addons)
  const listId = fieldId(fn, `addons-${group.id}`)
  return (
    <div>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={listId} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm">
        <span className="min-w-0">
          <span className="font-medium text-ink-900">{group.name}</span>
          {selected > 0 && <span className="ml-2 font-semibold text-maroon-700">{selected} selected</span>}
          {note && <span className="block text-xs text-ink-400">{note}</span>}
        </span>
        <ChevronDown className={cn('size-4 shrink-0 text-ink-400 transition', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && (
        <div id={listId} role="group" aria-label={group.name} className="flex flex-wrap gap-2 px-4 pb-4">
          {addons.map((a) => {
            const on = fn.addons.some((x) => x.addon_id === a.id)
            const kind = priceKind(a)
            const label = kind === 'priced' ? pricedLabel(a) : note ? null : kind === 'free' ? 'No charge' : 'On request'
            return (
              <label key={a.id} title={a.description ?? undefined} className={cn('inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm pointer-coarse:min-h-11 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-maroon-600', on ? 'border-maroon-700 bg-maroon-800 text-ivory-50' : 'border-ivory-300 bg-ivory-50 text-ink-700 hover:border-maroon-600')}>
                <input type="checkbox" className="sr-only" checked={on} onChange={() => onToggle(a.id)} />
                {a.name}
                {label && <span className={cn('text-xs', on ? 'text-ivory-200' : 'text-ink-400')}>{label}</span>}
              </label>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Optional add-ons, one collapsible group per category. */
export function AddonChooser({ fn, catalogue, onChange }) {
  const toggle = (addonId) =>
    onChange({ ...fn, addons: fn.addons.some((a) => a.addon_id === addonId) ? fn.addons.filter((a) => a.addon_id !== addonId) : [...fn.addons, { addon_id: addonId, quantity: 1 }] })
  const groups = catalogue.addon_categories.map((c) => ({ group: c, addons: c.addons.filter(pickable) })).filter((g) => g.addons.length)
  const included = catalogue.addon_categories.flatMap((c) => c.addons).filter((a) => a.is_included).map((a) => a.name.toLowerCase())
  return (
    <div className="space-y-2">
      <div className="divide-y divide-ivory-200 rounded-xl border border-ivory-200 bg-ivory-50">
        {groups.map(({ group, addons }) => <AddonGroup key={group.id} fn={fn} group={group} addons={addons} onToggle={toggle} />)}
      </div>
      <p className="text-xs text-ink-400">Included in every package: {included.join(', ') || 'standard service'}.</p>
    </div>
  )
}

export function FunctionNotes({ fn, onChange }) {
  return <Field id={fieldId(fn, 'notes')} label="Notes for this function" optional as="textarea" rows={2} maxLength={2000} value={fn.notes} onChange={(e) => onChange({ ...fn, notes: e.target.value })} placeholder="Timings, serving details, anything else" />
}

/** The estimate line for one function. */
export function FunctionEstimateLine({ estimate, className }) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-2 rounded-xl bg-ivory-100 px-4 py-3 text-sm', className)}>
      <span className="text-ink-500">
        {estimate.rate !== null && `${formatPrice(estimate.rate)} × ${estimate.billable} guests`}
        {estimate.addonsAmount > 0 && ` + add-ons ${formatPrice(estimate.addonsAmount)}`}
      </span>
      {!estimate.hasPackage ? (
        <span className="text-ink-500">Choose a package to see an estimate</span>
      ) : estimate.pending ? (
        <span className="font-semibold text-gold-600">{PRICE_IN_QUOTATION}</span>
      ) : (
        <span className="font-semibold text-maroon-800">Estimate {formatPrice(estimate.total)}</span>
      )}
    </div>
  )
}

/** "Function 2 · Wedding" heading with an optional remove button. */
export function FunctionHeading({ fn, index, onRemove, as: H = 'h3' }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <H className="font-sans text-base font-semibold text-ink-900">Function {index + 1}{fn.name.trim() ? ` · ${fn.name.trim()}` : ''}</H>
      {onRemove && (
        <Button type="button" variant="ghost" size="sm" onClick={onRemove} aria-label={`Remove function ${index + 1}`}>
          <Trash2 className="size-4" aria-hidden="true" />
          Remove
        </Button>
      )}
    </div>
  )
}

/**
 * Staff event form: every part of every function on one page. `functions` is the builder state
 * (see newFunction()); `staff` shows the pricing segment; `errors` comes from validateFunctions().
 */
export default function EventBuilder({ catalogue, functions, onChange, staff = false, minDate, errors = {} }) {
  const estimate = eventEstimate(functions, catalogue)
  const update = (i, fn) => onChange(functions.map((f, j) => (j === i ? fn : f)))
  return (
    <div className="space-y-5">
      {functions.map((fn, i) => (
        <Card key={fn.key}>
          <CardBody className="space-y-6">
            <FunctionHeading fn={fn} index={i} onRemove={functions.length > 1 ? () => onChange(functions.filter((_, j) => j !== i)) : undefined} />
            <FunctionBasics fn={fn} catalogue={catalogue} staff={staff} minDate={minDate} minGuests={estimate.parts[i].minGuests} errors={errors[i]} onChange={(next) => update(i, next)} />
            <PackageChooser fn={fn} catalogue={catalogue} errors={errors[i]} onChange={(next) => update(i, next)} />
            <div>
              <p className="mb-2 text-sm font-medium text-ink-700">Add-ons <span className="font-normal text-ink-400">(optional)</span></p>
              <AddonChooser fn={fn} catalogue={catalogue} onChange={(next) => update(i, next)} />
            </div>
            <FunctionNotes fn={fn} onChange={(next) => update(i, next)} />
            <FunctionEstimateLine estimate={estimate.parts[i]} />
          </CardBody>
        </Card>
      ))}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="secondary" onClick={() => onChange([...functions, nextFunction(functions)])} disabled={functions.length >= 20}>
          <Plus className="size-4" aria-hidden="true" />
          Add another function
        </Button>
        <p className="text-sm text-ink-500">
          {functions.length} function{functions.length === 1 ? '' : 's'} ·{' '}
          <EstimateTotalText estimate={estimate} />
          <span className="block text-xs text-ink-400 sm:text-right">Package rates include GST. Final prices are confirmed in your quotation.</span>
        </p>
      </div>
    </div>
  )
}

/** The event total, or why there isn't one yet. */
export function EstimateTotalText({ estimate }) {
  if (estimate.parts.every((p) => !p.hasPackage)) return <span className="text-ink-500">Choose a package to see an estimated total</span>
  if (estimate.unpriced) {
    return (
      <span className="font-semibold text-gold-600">
        {estimate.total > 0 ? `${formatPrice(estimate.total)} so far. ` : ''}
        {PRICE_IN_QUOTATION}
      </span>
    )
  }
  return <span className="font-semibold text-maroon-800">Estimated total {formatPrice(estimate.total)}{estimate.missingPackage ? ' so far' : ''}</span>
}
