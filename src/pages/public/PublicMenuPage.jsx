import { useMemo, useState } from 'react'
import { Search, TriangleAlert } from 'lucide-react'
import DietMark from '@/components/catalogue/DietMark.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import StatusScreen from '@/components/feedback/StatusScreen.jsx'
import Button from '@/components/ui/Button.jsx'
import Field from '@/components/ui/Field.jsx'
import ToggleGroup from '@/components/ui/ToggleGroup.jsx'
import { useAsync } from '@/hooks/useAsync.js'
import { getPublicCatalogue } from '@/services/packageService.js'
import { getErrorMessage } from '@/utils/errors.js'

/** Public menu: browse every available dish by course. No prices (packages carry the price). */
export default function PublicMenuPage() {
  const { data: c, error, loading, reload } = useAsync(() => getPublicCatalogue(), [])
  const [diet, setDiet] = useState('all')
  const [term, setTerm] = useState('')
  const groups = useMemo(() => {
    if (!c) return []
    const t = term.trim().toLowerCase()
    const ok = (d) => (diet === 'all' || (diet === 'veg' ? !d.dietary_labels.includes('non_vegetarian') : d.dietary_labels.includes('non_vegetarian'))) && (!t || d.name.toLowerCase().includes(t))
    return c.categories.map((cat) => ({ ...cat, dishes: c.dishes.filter((d) => d.category_id === cat.id && ok(d)) })).filter((g) => g.dishes.length)
  }, [c, diet, term])

  if (loading && !c) return <PageLoader label="Loading the menu…" />
  if (error && !c) return <StatusScreen icon={TriangleAlert} tone="error" title="We couldn't load the menu" message={getErrorMessage(error)} actions={<Button onClick={reload}>Try again</Button>} />

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-burgundy-600">Our menu</p>
      <h1 className="mt-2 text-4xl font-semibold text-forest-900 sm:text-5xl">{c.dishes.length} dishes to choose from</h1>
      <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-end">
        <ToggleGroup label="Show" options={[{ value: 'all', label: 'All' }, { value: 'veg', label: 'Veg' }, { value: 'non_veg', label: 'Non-Veg' }]} value={diet} onChange={setDiet} />
        <Field label="Search dishes" className="sm:w-72" placeholder="e.g. paneer" value={term} onChange={(e) => setTerm(e.target.value)} trailing={<Search className="mr-2 size-4 text-ink-400" aria-hidden="true" />} />
        <Button to="/enquire" className="sm:ml-auto">Plan my menu</Button>
      </div>
      <div className="mt-8 space-y-8">
        {groups.map((g) => (
          <section key={g.id}>
            <h2 className="font-sans text-lg font-semibold text-ink-900">{g.name} <span className="font-normal text-ink-400">({g.dishes.length})</span></h2>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {g.dishes.map((d) => (
                <li key={d.id} className="flex items-start gap-2 rounded-xl border border-ivory-200 bg-white/80 px-3 py-2 text-sm">
                  <DietMark labels={d.dietary_labels} className="mt-0.5" />
                  <span>
                    <span className="font-medium text-ink-900">{d.name}</span>
                    {d.base_ingredients && <span className="block text-xs text-ink-400">{d.base_ingredients}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {!groups.length && <p className="text-ink-500">No dishes match.</p>}
      </div>
    </div>
  )
}
