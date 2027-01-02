import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import Alert from '@/components/feedback/Alert.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import Field from '@/components/ui/Field.jsx'
import Switch from '@/components/ui/Switch.jsx'
import { FOOD_PREFERENCES, SEGMENTS } from '@/constants/packages.js'
import { useAsync } from '@/hooks/useAsync.js'
import { deleteCourse, getPricingAdmin, saveCourse, saveMinGuests, savePackage, saveRate } from '@/services/packageService.js'
import { cn } from '@/utils/cn.js'
import { getErrorMessage } from '@/utils/errors.js'

const str = (v) => (v === null || v === undefined ? '' : String(Number(v)))

function RateCell({ pkg, pref, segment, onSaved }) {
  const row = pkg.rates.find((r) => r.food_preference === pref && r.segment === segment)
  const [value, setValue] = useState(str(row?.rate))
  const [busy, setBusy] = useState(false)
  const dirty = value !== str(row?.rate)
  const hasValue = value.trim() !== ''

  async function save() {
    setBusy(true)
    try {
      await saveRate({ id: row?.id, package_id: pkg.id, food_preference: pref, segment, rate: value, min_guests: row?.min_guests })
      toast.success(`${pkg.name} · ${FOOD_PREFERENCES[pref].short} · ${SEGMENTS[segment]} saved.`)
      onSaved()
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <td className="p-1.5">
      <div className="flex items-center gap-1">
        <label className="sr-only" htmlFor={`r-${pkg.id}-${pref}-${segment}`}>
          {pkg.name} {FOOD_PREFERENCES[pref].label} {SEGMENTS[segment]} rate
        </label>
        <input
          id={`r-${pkg.id}-${pref}-${segment}`}
          type="number"
          min="0"
          step="1"
          inputMode="decimal"
          placeholder="Not set"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className={cn(
            'w-24 rounded-lg border px-2.5 py-1.5 text-right text-sm tabular-nums transition focus:border-maroon-600 focus:outline-none focus:ring-2 focus:ring-maroon-600/15',
            hasValue
              ? 'border-ivory-300 bg-ivory-50 font-semibold text-ink-900'
              : 'border-ivory-200 bg-ivory-100/70 text-ink-700 placeholder:text-ink-400',
          )}
        />
        {dirty && (
          <Button size="sm" onClick={save} loading={busy}>
            Save
          </Button>
        )}
      </div>
    </td>
  )
}

function Courses({ pkg, categories, onSaved }) {
  const [draft, setDraft] = useState(null)

  async function run(fn, ok) {
    try {
      await fn()
      toast.success(ok)
      setDraft(null)
      onSaved()
    } catch (err) {
      toast.error(getErrorMessage(err))
    }
  }

  return (
    <div className="space-y-3">
      {pkg.courses.length > 0 && (
        <div className="divide-y divide-ivory-200 overflow-hidden rounded-xl border border-ivory-200 bg-ivory-50">
          {pkg.courses.map((c) => {
            const matchedCategories = c.category_ids
              .map((id) => categories.find((x) => x.id === id)?.name)
              .filter(Boolean)

            return (
              <div
                key={c.id}
                className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-sm transition hover:bg-ivory-100/60 sm:items-center"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                  <span className="shrink-0 font-semibold text-ink-900 sm:w-36">{c.label}</span>
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                    <span className="text-xs text-ink-500">
                      choose <strong className="font-semibold text-ink-900 tabular-nums">{c.choices}</strong> from
                    </span>
                    {matchedCategories.length > 0 ? (
                      matchedCategories.map((name) => (
                        <span
                          key={name}
                          className="rounded-full border border-ivory-200 bg-ivory-100 px-2 py-0.5 text-xs font-medium text-ink-700"
                        >
                          {name}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs italic text-ink-400">no categories</span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDraft({ ...c, category_ids: [...c.category_ids] })}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Delete ${c.label}`}
                    className="text-ink-500 hover:bg-danger-50 hover:text-danger-600"
                    onClick={() => run(() => deleteCourse(c.id), 'Course removed.')}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {draft ? (
        <div className="space-y-3 rounded-xl border border-ivory-200 bg-ivory-100/50 p-3.5">
          <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
            <Field label="Course" maxLength={80} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
            <Field label="Choices" type="number" min="0" max="50" value={draft.choices} onChange={(e) => setDraft({ ...draft, choices: e.target.value })} />
          </div>
          <fieldset>
            <legend className="mb-1 text-sm font-medium text-ink-700">Dish categories</legend>
            <div className="flex flex-wrap gap-2">
              {categories.map((cat) => {
                const on = draft.category_ids.includes(cat.id)
                return (
                  <label
                    key={cat.id}
                    className={`cursor-pointer rounded-full border px-3 py-1 text-xs ${
                      on ? 'border-maroon-700 bg-maroon-800 text-ivory-50' : 'border-ivory-300 bg-ivory-50 text-ink-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={on}
                      onChange={() =>
                        setDraft({
                          ...draft,
                          category_ids: on ? draft.category_ids.filter((x) => x !== cat.id) : [...draft.category_ids, cat.id],
                        })
                      }
                    />
                    {cat.name}
                  </label>
                )
              })}
            </div>
          </fieldset>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => run(() => saveCourse(draft), 'Course saved.')}>
              Save course
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setDraft(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        !pkg.is_custom && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              setDraft({
                package_id: pkg.id,
                label: '',
                choices: 1,
                category_ids: [],
                sort_order: (pkg.courses.at(-1)?.sort_order ?? 0) + 10,
              })
            }
          >
            <Plus className="size-4" aria-hidden="true" />
            Add course
          </Button>
        )
      )}
    </div>
  )
}

/** Packages, per-guest rates (GST included) for every preference and segment, minimum guests, menus. */
export default function PackagesAdminPage() {
  const { data, error, loading, reload } = useAsync(() => getPricingAdmin(), [])
  const [min, setMin] = useState(null)
  if (loading && !data) return <PageLoader />
  if (error && !data) return <Alert tone="error">{getErrorMessage(error)}</Alert>

  async function saveMin() {
    try {
      await saveMinGuests(min)
      toast.success('Minimum guest count saved.')
      setMin(null)
      reload()
    } catch (err) {
      toast.error(getErrorMessage(err))
    }
  }

  return (
    <>
      <div className="mb-8">
        <p className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.22em] text-gold-600">
          <span className="h-px w-6 bg-gold-500" aria-hidden="true" />
          Pricing
        </p>
        <h1 className="mt-2 text-4xl font-semibold text-maroon-800 sm:text-5xl">Packages &amp; prices</h1>
        <p className="mt-2 max-w-2xl text-ink-500">
          Per-guest rates include GST. Leave a rate empty for “pending admin pricing”. The Mixed rate is separate and never taken from Non-Veg. Every change is in the audit log.
        </p>
      </div>
      <Card className="mb-6">
        <CardBody className="flex flex-wrap items-end gap-3">
          <Field
            label="Minimum billable guests per function"
            type="number"
            min="1"
            className="w-64"
            value={min ?? String(data.minGuests)}
            onChange={(e) => setMin(e.target.value)}
          />
          {min !== null && <Button onClick={saveMin}>Save</Button>}
        </CardBody>
      </Card>
      <Card className="mb-6">
        <CardHeader
          title="Rates per guest (₹, GST included)"
          description="Standard rates are published on the website. Corporate and small-event rates are for staff quotations."
        />
        <CardBody className="overflow-x-auto" data-allow-overflow>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-ink-500">
                <th className="p-1.5">Package</th>
                <th className="p-1.5">Segment</th>
                {Object.values(FOOD_PREFERENCES).map((p) => (
                  <th key={p.label} className="p-1.5">
                    {p.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.packages
                .filter((p) => !p.is_custom)
                .flatMap((p, pkgIndex) =>
                  Object.keys(SEGMENTS).map((seg) => (
                    <tr
                      key={`${p.id}-${seg}-${p.rates.map((r) => r.rate).join()}`}
                      className={cn(
                        'transition-colors hover:bg-ivory-100/50',
                        seg === 'standard' && pkgIndex > 0 ? 'border-t-2 border-ivory-300' : 'border-t border-ivory-200',
                      )}
                    >
                      <td className="p-1.5 font-semibold text-ink-900">{seg === 'standard' ? p.name : ''}</td>
                      <td className="p-1.5 text-ink-500">{SEGMENTS[seg]}</td>
                      {Object.keys(FOOD_PREFERENCES).map((pref) => (
                        <RateCell key={pref} pkg={p} pref={pref} segment={seg} onSaved={reload} />
                      ))}
                    </tr>
                  )),
                )}
            </tbody>
          </table>
          <p className="mt-2.5 text-xs text-ink-400">Corporate / small-event cells left empty fall back to the standard rate.</p>
        </CardBody>
      </Card>
      <div className="space-y-6">
        {data.packages.map((p) => (
          <PackageCard key={`${p.id}-${p.updated_at}`} pkg={p} categories={data.categories} onSaved={reload} />
        ))}
      </div>
    </>
  )
}

function PackageCard({ pkg, categories, onSaved }) {
  const [v, setV] = useState({ name: pkg.name, description: pkg.description ?? '', is_active: pkg.is_active })
  const dirty = v.name !== pkg.name || v.description !== (pkg.description ?? '') || v.is_active !== pkg.is_active

  async function save() {
    try {
      await savePackage(pkg.id, v)
      toast.success('Package saved.')
      onSaved()
    } catch (err) {
      toast.error(getErrorMessage(err))
    }
  }

  return (
    <Card>
      <CardHeader
        title={`${pkg.name}${pkg.tier_label ? ` · ${pkg.tier_label}` : ''}`}
        description={pkg.is_custom ? 'Customers choose any dishes; you price each quotation.' : 'Menu: how many dishes customers choose from each course.'}
      />
      <CardBody className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
          <Field label="Display name" maxLength={60} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
          <Field label="Description" maxLength={1000} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
          <Switch label="Active" showLabel checked={v.is_active} onChange={(is_active) => setV({ ...v, is_active })} className="sm:pb-3" />
        </div>
        {dirty && (
          <Button size="sm" onClick={save}>
            Save package
          </Button>
        )}
        <Courses pkg={pkg} categories={categories} onSaved={onSaved} />
      </CardBody>
    </Card>
  )
}
