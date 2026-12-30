import { useId, useMemo, useRef, useState } from 'react'
import { ChevronDown, Search, SearchX, TriangleAlert, X } from 'lucide-react'
import BestsellerBadge from '@/components/catalogue/BestsellerBadge.jsx'
import DietMark from '@/components/catalogue/DietMark.jsx'
import DishImage from '@/components/catalogue/DishImage.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import StatusScreen from '@/components/feedback/StatusScreen.jsx'
import Button from '@/components/ui/Button.jsx'
import { orderMenuCategories } from '@/constants/menuDisplay.js'
import { useAsync } from '@/hooks/useAsync.js'
import { getPublicCatalogue } from '@/services/packageService.js'
import { splitBestsellers } from '@/utils/catalogue.js'
import { cn } from '@/utils/cn.js'
import { dietLabel } from '@/utils/diet.js'
import { getErrorMessage } from '@/utils/errors.js'

const DIETS = [
  { value: 'all', label: 'All' },
  { value: 'veg', label: 'Veg' },
  { value: 'non_veg', label: 'Non-Veg' },
]

const matchesDiet = (d, diet) =>
  diet === 'all' || (diet === 'veg' ? !d.dietary_labels.includes('non_vegetarian') : d.dietary_labels.includes('non_vegetarian'))

const matchesTerm = (d, t) => !t || d.name.toLowerCase().includes(t) || (d.base_ingredients ?? '').toLowerCase().includes(t)

/** Bestseller: photograph, Bestseller badge, name and short description. */
function BestsellerCard({ dish: d }) {
  const label = dietLabel(d.dietary_labels)
  return (
    <li className="flex flex-col overflow-hidden rounded-2xl border border-gold-300 bg-ivory-50 shadow-card">
      <div className="relative">
        <DishImage path={d.image_path} alt={d.name} className="aspect-[4/3] w-full" />
        <BestsellerBadge className="absolute left-2 top-2" />
      </div>
      <div className="flex items-start gap-2 p-3 text-sm">
        {label ? <DietMark labels={d.dietary_labels} decorative className="mt-0.5" /> : <span className="size-[18px] shrink-0" aria-hidden="true" />}
        <span className="min-w-0">
          <span className="font-semibold text-ink-900">{d.name}</span>
          {label && <span className="sr-only">, {label.toLowerCase()}, bestseller</span>}
          {(d.description || d.base_ingredients) && <span className="mt-0.5 block text-xs leading-snug text-ink-500">{d.description || d.base_ingredients}</span>}
        </span>
      </div>
    </li>
  )
}

/** Every other dish: name and short description, no photograph. */
function DishRow({ dish: d }) {
  const label = dietLabel(d.dietary_labels)
  return (
    <li className="flex items-start gap-2.5 border-t border-ivory-200/70 py-2.5 text-sm">
      {label ? <DietMark labels={d.dietary_labels} decorative className="mt-0.5" /> : <span className="size-[18px] shrink-0" aria-hidden="true" />}
      <span className="min-w-0">
        <span className="font-medium text-ink-900">{d.name}</span>
        {label && <span className="sr-only">, {label.toLowerCase()}</span>}
        {(d.description || d.base_ingredients) && <span className="mt-0.5 block text-xs leading-snug text-ink-500">{d.description || d.base_ingredients}</span>}
      </span>
    </li>
  )
}

/**
 * Public menu: every available dish by course, in meal order. No prices (packages carry the
 * price). A sticky bar holds search, the diet filter and category shortcuts. Categories are
 * collapsible: while browsing only the first is open; a search opens every category with a match.
 * Bestsellers come first in each category, with their photograph; the rest are compact lines.
 */
export default function PublicMenuPage() {
  const { data: c, error, loading, reload } = useAsync(() => getPublicCatalogue(), [])
  const [diet, setDiet] = useState('all')
  const [term, setTerm] = useState('')
  // Categories the visitor opened or closed: one map while browsing, one per search term.
  const [browseOpen, setBrowseOpen] = useState({})
  const [searchOpen, setSearchOpen] = useState({ term: '', map: {} })
  const barRef = useRef(null)
  const uid = useId()

  const t = term.trim().toLowerCase()
  const searching = t.length > 0

  const groups = useMemo(() => {
    if (!c) return []
    return orderMenuCategories(c.categories)
      .map((cat) => ({ ...cat, dishes: c.dishes.filter((d) => d.category_id === cat.id && matchesDiet(d, diet) && matchesTerm(d, t)) }))
      .filter((g) => g.dishes.length)
      .map((g) => ({ ...g, ...splitBestsellers(g.dishes) }))
  }, [c, diet, t])

  if (loading && !c) return <PageLoader label="Loading the menu…" />
  if (error && !c) return <StatusScreen icon={TriangleAlert} tone="error" title="We couldn't load the menu" message={getErrorMessage(error)} actions={<Button onClick={reload}>Try again</Button>} />

  const overrides = searching ? (searchOpen.term === t ? searchOpen.map : {}) : browseOpen
  const isOpen = (g) => overrides[g.id] ?? (searching || g.id === groups[0]?.id)
  const setOpen = (id, open) => {
    if (searching) setSearchOpen({ term: t, map: { ...overrides, [id]: open } })
    else setBrowseOpen((m) => ({ ...m, [id]: open }))
  }

  function jumpTo(g) {
    setOpen(g.id, true)
    const el = document.getElementById(`${uid}-cat-${g.id}`)
    if (!el) return
    // Opening only adds content below the heading, so its position is already final.
    const top = el.getBoundingClientRect().top + window.scrollY - (barRef.current?.offsetHeight ?? 0) - 8
    window.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    el.querySelector('button')?.focus({ preventScroll: true })
  }

  const shown = groups.reduce((n, g) => n + g.dishes.length, 0)

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6">
      <p className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.22em] text-gold-600">
        <span className="h-px w-6 bg-gold-500" aria-hidden="true" />
        Our menu
      </p>
      <div className="mt-2 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="font-sans text-3xl font-semibold tracking-tight text-maroon-800 sm:text-4xl">{c.dishes.length} dishes to choose from</h1>
        <Button to="/enquire" className="self-start sm:self-auto">Plan my menu</Button>
      </div>

      <div ref={barRef} className="sticky top-0 z-20 -mx-4 mt-6 border-b border-gold-300/50 bg-ivory-100/95 px-4 pb-2.5 pt-3 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-0 flex-1 basis-36">
            <span className="sr-only">Search dishes</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-400" aria-hidden="true" />
            <input
              type="search"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="Search dishes"
              className="h-11 w-full rounded-full border pointer-coarse:h-12 border-ivory-300 bg-ivory-50 pl-9 pr-9 text-sm text-ink-900 placeholder:text-ink-400 focus:border-maroon-600 focus:outline-none focus:ring-2 focus:ring-maroon-600/20 [&::-webkit-search-cancel-button]:hidden"
            />
            {term && (
              <button type="button" onClick={() => setTerm('')} className="absolute right-2 top-1/2 grid size-7 -translate-y-1/2 pointer-coarse:right-0.5 pointer-coarse:size-11 place-items-center rounded-full text-ink-400 hover:bg-ivory-100 hover:text-ink-700" aria-label="Clear search">
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </label>
          <div role="group" aria-label="Show" className="flex h-11 shrink-0 items-center rounded-full border border-ivory-300 bg-ivory-50 p-1 pointer-coarse:h-auto">
            {DIETS.map((o) => (
              <button
                key={o.value}
                type="button"
                aria-pressed={diet === o.value}
                onClick={() => setDiet(o.value)}
                className={cn('h-full rounded-full px-3 text-sm font-medium transition pointer-coarse:min-h-11 sm:px-4', diet === o.value ? 'bg-maroon-800 text-ivory-50' : 'text-ink-700 hover:text-maroon-800')}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
        {groups.length > 0 && (
          <nav aria-label="Menu categories" className="scrollbar-subtle -mx-4 mt-2.5 overflow-x-auto px-4 sm:-mx-6 sm:px-6" data-allow-overflow>
            <ul className="flex w-max gap-1.5 pb-1.5">
              {groups.map((g) => (
                <li key={g.id}>
                  <button type="button" onClick={() => jumpTo(g)} className="whitespace-nowrap rounded-full border border-ivory-300 bg-ivory-50 px-3 py-1 text-xs font-medium pointer-coarse:min-h-11 pointer-coarse:text-sm text-ink-700 transition hover:border-maroon-600 hover:text-maroon-800">
                    {g.displayName}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>

      <p className="sr-only" aria-live="polite">
        {searching || diet !== 'all' ? `${shown} ${shown === 1 ? 'dish' : 'dishes'} in ${groups.length} ${groups.length === 1 ? 'category' : 'categories'}` : ''}
      </p>

      {groups.length === 0 ? (
        <div className="mt-12 flex flex-col items-center text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-ivory-100 text-ink-400">
            <SearchX className="size-6" aria-hidden="true" />
          </span>
          <h2 className="mt-4 font-sans text-lg font-semibold text-ink-900">
            {searching ? `No dishes match “${term.trim()}”` : 'No dishes to show'}
          </h2>
          <p className="mt-1 max-w-sm text-sm text-ink-500">
            {searching
              ? `We searched every category${diet !== 'all' ? ` for ${diet === 'veg' ? 'veg' : 'non-veg'} dishes` : ''}. Try another word, or ask for it in your enquiry.`
              : 'Try a different filter.'}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {searching && <Button variant="secondary" size="sm" onClick={() => setTerm('')}>Clear search</Button>}
            {diet !== 'all' && <Button variant="secondary" size="sm" onClick={() => setDiet('all')}>Show veg and non-veg</Button>}
          </div>
        </div>
      ) : (
        <div className="mt-2">
          {groups.map((g) => {
            const open = isOpen(g)
            const listId = `${uid}-list-${g.id}`
            return (
              <section key={g.id} id={`${uid}-cat-${g.id}`} className="border-b border-ivory-200">
                <h2 className="font-sans">
                  <button
                    type="button"
                    onClick={() => setOpen(g.id, !open)}
                    aria-expanded={open}
                    aria-controls={listId}
                    className="flex w-full items-center justify-between gap-3 py-4 text-left"
                  >
                    <span className="text-lg font-semibold text-ink-900">
                      {g.displayName}
                      <span className="ml-2 text-sm font-normal text-ink-400">
                        {g.dishes.length}
                        <span className="sr-only"> {g.dishes.length === 1 ? 'dish' : 'dishes'}</span>
                      </span>
                    </span>
                    <ChevronDown className={cn('size-5 shrink-0 text-ink-400 transition', open && 'rotate-180')} aria-hidden="true" />
                  </button>
                </h2>
                {open && (
                  <div id={listId} className="pb-4">
                    {g.bestsellers.length > 0 && (
                      <ul className="grid grid-cols-2 gap-3 pb-4 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4" aria-label={`${g.displayName} bestsellers`}>
                        {g.bestsellers.map((d) => (
                          <BestsellerCard key={d.id} dish={d} />
                        ))}
                      </ul>
                    )}
                    {g.others.length > 0 && (
                      <ul className="grid sm:grid-cols-2 sm:gap-x-10 lg:grid-cols-3" aria-label={g.bestsellers.length > 0 ? `More ${g.displayName}` : undefined}>
                        {g.others.map((d) => (
                          <DishRow key={d.id} dish={d} />
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
