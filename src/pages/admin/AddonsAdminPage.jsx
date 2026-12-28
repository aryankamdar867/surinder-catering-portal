import { useState } from 'react'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import Alert from '@/components/feedback/Alert.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import Field from '@/components/ui/Field.jsx'
import { ADDON_METHODS } from '@/constants/packages.js'
import { useAsync } from '@/hooks/useAsync.js'
import { getAddonsAdmin, saveAddon } from '@/services/packageService.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatCurrency } from '@/utils/format.js'

const selectClass = 'block w-full rounded-xl border border-ivory-300 bg-ivory-50 px-3 py-2.5 text-sm'

function AddonForm({ initial, dishCategories, onDone }) {
  const [a, setA] = useState({ ...initial, price: initial.price === null || initial.price === undefined ? '' : String(Number(initial.price)) })
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setA({ ...a, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  async function save(ev) {
    ev.preventDefault()
    setBusy(true)
    try {
      await saveAddon(a)
      toast.success(`${a.name} saved.`)
      onDone(true)
    } catch (err) {
      toast.error(getErrorMessage(err))
      setBusy(false)
    }
  }
  return (
    <form onSubmit={save} className="grid gap-3 rounded-xl border border-ivory-200 bg-ivory-50 p-3 sm:grid-cols-2">
      <Field label="Name" maxLength={100} required value={a.name} onChange={set('name')} />
      <div className="space-y-1.5">
        <label htmlFor={`m-${a.id ?? 'new'}`} className="block text-sm font-medium text-ink-700">Pricing method</label>
        <select id={`m-${a.id ?? 'new'}`} className={selectClass} value={a.pricing_method} onChange={set('pricing_method')}>
          {Object.entries(ADDON_METHODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      <Field label="Price (₹)" optional type="number" min="0" step="0.01" value={a.price} onChange={set('price')} hint="Empty = price on request (pending admin pricing)." disabled={a.pricing_method === 'free'} />
      <div className="space-y-1.5">
        <label htmlFor={`d-${a.id ?? 'new'}`} className="block text-sm font-medium text-ink-700">Reuses dishes from</label>
        <select id={`d-${a.id ?? 'new'}`} className={selectClass} value={a.dish_category_id ?? ''} onChange={set('dish_category_id')}>
          <option value="">—</option>
          {dishCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <Field className="sm:col-span-2" label="Description" optional maxLength={1000} value={a.description ?? ''} onChange={set('description')} />
      <div className="flex flex-wrap gap-4 text-sm sm:col-span-2">
        {[['is_active', 'Available'], ['is_included', 'Included in every package (never charged)'], ['is_dietary', 'Dietary label (never charged)'], ['free_when_confirmed', 'Free once the booking is final']].map(([k, l]) => (
          <label key={k} className="inline-flex items-center gap-2"><input type="checkbox" className="accent-maroon-700" checked={Boolean(a[k])} onChange={set(k)} />{l}</label>
        ))}
      </div>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" size="sm" loading={busy}>Save</Button>
        <Button size="sm" variant="secondary" onClick={() => onDone(false)} disabled={busy}>Cancel</Button>
      </div>
    </form>
  )
}

/** Add-on categories and items: names, prices, methods, availability, included / dietary flags. */
export default function AddonsAdminPage() {
  const { data, error, loading, reload } = useAsync(() => getAddonsAdmin(), [])
  const [editing, setEditing] = useState(null)
  if (loading && !data) return <PageLoader />
  if (error && !data) return <Alert tone="error">{getErrorMessage(error)}</Alert>
  const done = (saved) => { setEditing(null); if (saved) reload() }

  return (
    <>
      <div className="mb-8">
        <p className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.22em] text-gold-600">
          <span className="h-px w-6 bg-gold-500" aria-hidden="true" />
          Pricing
        </p>
        <h1 className="mt-2 text-4xl font-semibold text-maroon-800 sm:text-5xl">Add-ons</h1>
        <p className="mt-2 max-w-2xl text-ink-500">Customers and salespersons can choose add-ons but never change their prices. Price changes are audited.</p>
      </div>
      <div className="space-y-6">
        {data.categories.map((c) => (
          <Card key={c.id}>
            <CardHeader title={c.name} action={<Button size="sm" variant="secondary" onClick={() => setEditing({ category_id: c.id, name: '', pricing_method: 'per_guest', price: null, is_active: true, sort_order: (c.addons.at(-1)?.sort_order ?? 0) + 10 })}><Plus className="size-4" aria-hidden="true" />Add</Button>} />
            <CardBody className="space-y-2">
              {editing && !editing.id && editing.category_id === c.id && <AddonForm initial={editing} dishCategories={data.dishCategories} onDone={done} />}
              {c.addons.map((a) => editing?.id === a.id ? (
                <AddonForm key={a.id} initial={editing} dishCategories={data.dishCategories} onDone={done} />
              ) : (
                <div key={a.id} className="flex flex-wrap items-center gap-2 border-b border-ivory-100 py-2 text-sm last:border-0">
                  <span className="font-medium text-ink-900">{a.name}</span>
                  <span className="text-ink-500">{ADDON_METHODS[a.pricing_method]}</span>
                  <span className="text-ink-700">{a.is_included ? 'Included' : a.is_dietary || a.pricing_method === 'free' ? 'No charge' : a.price === null ? 'Price on request' : formatCurrency(a.price)}</span>
                  {!a.is_active && <Badge tone="danger">Unavailable</Badge>}
                  {a.free_when_confirmed && <Badge>Free when final</Badge>}
                  <Button className="ml-auto" variant="ghost" size="sm" onClick={() => setEditing(a)}>Edit</Button>
                </div>
              ))}
            </CardBody>
          </Card>
        ))}
      </div>
    </>
  )
}
