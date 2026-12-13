import { useState } from 'react'
import { ChevronDown, Plus, Trash2 } from 'lucide-react'
import DietMark from '@/components/catalogue/DietMark.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody } from '@/components/ui/Card.jsx'
import Field from '@/components/ui/Field.jsx'
import ToggleGroup from '@/components/ui/ToggleGroup.jsx'
import { ADDON_METHODS, FOOD_PREFERENCES, PENDING_PRICING, SEGMENTS } from '@/constants/packages.js'
import { cn } from '@/utils/cn.js'
import { addToIsoDate, todayInIndia } from '@/utils/dates.js'
import { formatCurrency } from '@/utils/format.js'
import { newFunction } from '@/utils/eventForm.js'
import { courseOptions, eventEstimate, packageRate } from '@/utils/pricing.js'

// One event/menu builder for everyone: the public enquiry form and the salesperson's
// walk-in / phone events. Steps per function: food preference → package → its menu
// (dishes within the package's course allowances; any dish for Custom) → add-ons →
// guests, date and notes, with a live estimate. Estimates only: the database prices it.

const FUNCTION_NAMES = ['Mehendi', 'Haldi', 'Sangeet', 'Wedding', 'Reception', 'Lunch', 'Dinner', 'Conference']

function rateLabel(pkg, preference) {
  if (pkg.is_custom) return 'Priced by our team'
  const { rate } = packageRate(pkg, preference)
  return rate === null ? PENDING_PRICING : `${formatCurrency(rate)} / guest`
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
                      <label className={cn('flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm', on ? 'border-forest-600 bg-forest-50' : 'border-ivory-200 bg-white', disabled && 'cursor-not-allowed opacity-50')}>
                        <input type="checkbox" className="mt-0.5 accent-forest-700" checked={on} disabled={disabled} onChange={() => onToggle(d.id)} />
                        <DietMark labels={d.dietary_labels} className="mt-0.5" />
                        <span className="min-w-0">
                          <span className="font-medium text-ink-900">{d.name}</span>
                          {d.base_ingredients && <span className="block text-xs text-ink-400">{d.base_ingredients}</span>}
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

function addonPriceLabel(a) {
  if (a.is_included) return 'Included'
  if (a.is_dietary || a.pricing_method === 'free') return 'No charge'
  if (a.price === null || a.price === undefined) return 'Price on request'
  return `${formatCurrency(a.price)} ${a.pricing_method === 'per_guest' ? '/ guest' : a.pricing_method === 'per_function' ? '/ function' : ''}`.trim()
}

function FunctionCard({ fn, index, catalogue, staff, minDate, errors = {}, estimate, onChange, onRemove, canRemove }) {
  const set = (patch) => onChange({ ...fn, ...patch })
  const pkg = catalogue.packages.find((p) => p.id === fn.package_id)
  const id = (k) => `fn-${fn.key}-${k}`

  function setPreference(food_preference) {
    // Leaving the dishes that no longer fit (e.g. non-veg dishes after choosing Veg) out.
    const allowed = new Set(courseOptions(pkg, food_preference, catalogue).flatMap((c) => c.dishes.map((d) => d.id)))
    set({ food_preference, dishes: pkg ? fn.dishes.filter((d) => allowed.has(d)) : fn.dishes })
  }
  function setPackage(package_id) {
    const next = catalogue.packages.find((p) => p.id === package_id)
    const allowed = new Set(courseOptions(next, fn.food_preference, catalogue).flatMap((c) => c.dishes.map((d) => d.id)))
    set({ package_id, dishes: fn.dishes.filter((d) => allowed.has(d)) })
  }
  const toggleDish = (dishId) => set({ dishes: fn.dishes.includes(dishId) ? fn.dishes.filter((d) => d !== dishId) : [...fn.dishes, dishId] })
  const toggleAddon = (addonId) =>
    set({ addons: fn.addons.some((a) => a.addon_id === addonId) ? fn.addons.filter((a) => a.addon_id !== addonId) : [...fn.addons, { addon_id: addonId, quantity: 1 }] })

  return (
    <Card>
      <CardBody className="space-y-6">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-sans text-base font-semibold text-ink-900">Function {index + 1}{fn.name ? ` · ${fn.name}` : ''}</h3>
          {canRemove && (
            <Button variant="ghost" size="sm" onClick={onRemove} aria-label={`Remove function ${index + 1}`}>
              <Trash2 className="size-4" aria-hidden="true" />
              Remove
            </Button>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <Field id={id('name')} label="Function name" value={fn.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} error={errors.name} list={id('names')} placeholder="e.g. Mehendi" />
            <datalist id={id('names')}>
              {FUNCTION_NAMES.map((n) => <option key={n} value={n} />)}
            </datalist>
          </div>
          <Field id={id('date')} label="Date" type="date" min={minDate} max={addToIsoDate(todayInIndia(), { years: 2 })} value={fn.function_date} onChange={(e) => set({ function_date: e.target.value })} error={errors.function_date} />
          <Field id={id('time')} label="Time" optional type="time" value={fn.function_time} onChange={(e) => set({ function_time: e.target.value })} />
          <Field id={id('guests')} label="Guests" type="number" inputMode="numeric" min={1} max={100000} value={fn.guest_count} onChange={(e) => set({ guest_count: e.target.value })} error={errors.guest_count} hint={estimate.belowMinimum ? `Billed for a minimum of ${estimate.minGuests} guests.` : undefined} />
          <div className="sm:col-span-2 lg:col-span-3">
            <ToggleGroup label="Food preference" options={Object.entries(FOOD_PREFERENCES).map(([value, p]) => ({ value, label: p.label }))} value={fn.food_preference} onChange={setPreference} />
          </div>
          {staff && (
            <div className="sm:col-span-2 lg:col-span-4">
              <ToggleGroup label="Pricing segment" size="sm" options={Object.entries(SEGMENTS).map(([value, label]) => ({ value, label }))} value={fn.segment} onChange={(segment) => set({ segment })} />
            </div>
          )}
        </div>

        <fieldset>
          <legend className="mb-2 text-sm font-medium text-ink-700">Package</legend>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {catalogue.packages.map((p) => {
              const active = p.id === fn.package_id
              return (
                <label key={p.id} className={cn('cursor-pointer rounded-2xl border p-4 transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-forest-600', active ? 'border-forest-700 bg-forest-50 shadow-sm' : 'border-ivory-300 bg-white hover:border-forest-600')}>
                  <input type="radio" className="sr-only" name={id('package')} value={p.id} checked={active} onChange={() => setPackage(p.id)} />
                  <span className="block font-display text-2xl font-semibold text-forest-900">{p.name}</span>
                  <span className={cn('mt-1 block text-sm font-semibold', packageRate(p, fn.food_preference).rate === null && !p.is_custom ? 'text-gold-600' : 'text-forest-700')}>{rateLabel(p, fn.food_preference)}</span>
                  {p.description && <span className="mt-1 block text-xs text-ink-500">{p.description}</span>}
                </label>
              )
            })}
          </div>
          {errors.package_id && <p className="mt-1.5 text-xs font-medium text-burgundy-600">{errors.package_id}</p>}
        </fieldset>

        {pkg && (
          <div>
            <p className="mb-2 text-sm font-medium text-ink-700">
              {pkg.is_custom ? 'Choose your dishes' : `${pkg.name} menu – choose your dishes`}
              <span className="ml-2 font-normal text-ink-400">{fn.dishes.length} selected</span>
            </p>
            <DishChoices key={`${pkg.id}-${fn.food_preference}`} fn={fn} pkg={pkg} catalogue={catalogue} onToggle={toggleDish} />
          </div>
        )}

        <div>
          <p className="mb-2 text-sm font-medium text-ink-700">Add-ons <span className="font-normal text-ink-400">(optional)</span></p>
          <div className="space-y-4">
            {catalogue.addon_categories.map((c) => (
              <fieldset key={c.id}>
                <legend className="mb-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-ink-400">{c.name}</legend>
                <div className="flex flex-wrap gap-2">
                  {c.addons.filter((a) => !a.is_included).map((a) => {
                    const on = fn.addons.some((x) => x.addon_id === a.id)
                    return (
                      <label key={a.id} title={a.description ?? ADDON_METHODS[a.pricing_method]} className={cn('inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-forest-600', on ? 'border-forest-700 bg-forest-800 text-ivory-50' : 'border-ivory-300 bg-white text-ink-700 hover:border-forest-600')}>
                        <input type="checkbox" className="sr-only" checked={on} onChange={() => toggleAddon(a.id)} />
                        {a.name}
                        <span className={cn('text-xs', on ? 'text-ivory-200' : 'text-ink-400')}>{addonPriceLabel(a)}</span>
                      </label>
                    )
                  })}
                </div>
              </fieldset>
            ))}
            <p className="text-xs text-ink-400">
              Included in every package: {catalogue.addon_categories.flatMap((c) => c.addons).filter((a) => a.is_included).map((a) => a.name.toLowerCase()).join(', ') || 'standard service'}.
            </p>
          </div>
        </div>

        <Field id={id('notes')} label="Notes for this function" optional as="textarea" rows={2} maxLength={2000} value={fn.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Dietary needs, timings, anything else" />

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-ivory-100 px-4 py-3 text-sm">
          <span className="text-ink-500">
            {estimate.rate !== null && `${formatCurrency(estimate.rate)} × ${estimate.billable} guests`}
            {estimate.addonsAmount > 0 && ` + add-ons ${formatCurrency(estimate.addonsAmount)}`}
          </span>
          {estimate.pending ? (
            <Badge tone="gold">{PENDING_PRICING}</Badge>
          ) : (
            <span className="font-semibold text-forest-800">Estimate {formatCurrency(estimate.total)}</span>
          )}
        </div>
      </CardBody>
    </Card>
  )
}

/**
 * `functions` is the builder state (see newFunction()). `staff` shows the pricing segment.
 * `errors` comes from validateFunctions().
 */
export default function EventBuilder({ catalogue, functions, onChange, staff = false, minDate, errors = {} }) {
  const estimate = eventEstimate(functions, catalogue)
  const update = (i, fn) => onChange(functions.map((f, j) => (j === i ? fn : f)))
  return (
    <div className="space-y-5">
      {functions.map((fn, i) => (
        <FunctionCard
          key={fn.key}
          fn={fn}
          index={i}
          catalogue={catalogue}
          staff={staff}
          minDate={minDate}
          errors={errors[i]}
          estimate={estimate.parts[i]}
          onChange={(next) => update(i, next)}
          onRemove={() => onChange(functions.filter((_, j) => j !== i))}
          canRemove={functions.length > 1}
        />
      ))}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Button
          variant="secondary"
          onClick={() => onChange([...functions, newFunction({ food_preference: functions.at(-1)?.food_preference ?? 'veg', package_id: functions.at(-1)?.package_id ?? '', function_date: functions.at(-1)?.function_date ?? '' })])}
          disabled={functions.length >= 20}
        >
          <Plus className="size-4" aria-hidden="true" />
          Add another function
        </Button>
        <p className="text-sm text-ink-500">
          {functions.length} function{functions.length === 1 ? '' : 's'} ·{' '}
          {estimate.pending ? (
            <span className="font-semibold text-gold-600">
              {estimate.total > 0 ? `${formatCurrency(estimate.total)} so far + ` : ''}
              {PENDING_PRICING.toLowerCase()}
            </span>
          ) : (
            <span className="font-semibold text-forest-800">Estimated total {formatCurrency(estimate.total)}</span>
          )}
          <span className="block text-xs text-ink-400 sm:text-right">Package rates include GST. Final prices are confirmed in your quotation.</span>
        </p>
      </div>
    </div>
  )
}
