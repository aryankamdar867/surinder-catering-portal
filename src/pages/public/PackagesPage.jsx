import { TriangleAlert } from 'lucide-react'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import StatusScreen from '@/components/feedback/StatusScreen.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody } from '@/components/ui/Card.jsx'
import { FOOD_PREFERENCES, POPULAR_PACKAGE_CODE } from '@/constants/packages.js'
import { useAsync } from '@/hooks/useAsync.js'
import { getPublicCatalogue } from '@/services/packageService.js'
import { cn } from '@/utils/cn.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatCourseCount, formatPrice } from '@/utils/format.js'
import { packageRate } from '@/utils/pricing.js'

/** Public packages and prices: only what get_public_catalogue() publishes. */
export default function PackagesPage() {
  const { data: c, error, loading, reload } = useAsync(() => getPublicCatalogue(), [])
  if (loading && !c) return <PageLoader label="Loading packages…" />
  if (error && !c) return <StatusScreen icon={TriangleAlert} tone="error" title="We couldn't load our packages" message={getErrorMessage(error)} actions={<Button onClick={reload}>Try again</Button>} />

  const standard = c.packages.filter((p) => !p.is_custom)
  const custom = c.packages.filter((p) => p.is_custom)
  const enquireLink = (p) => `/enquire?package=${encodeURIComponent(p.code)}`

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <p className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.22em] text-gold-600">
        <span className="h-px w-6 bg-gold-500" aria-hidden="true" />
        Packages &amp; prices
      </p>
      <h1 className="mt-2 text-4xl font-semibold text-maroon-800 sm:text-5xl">Choose your package</h1>
      <p className="mt-2 max-w-2xl text-ink-500">
        Per-guest prices, GST included. Minimum {c.min_guest_count} guests per function. Standard service staff, serving ware and buffet setup are included in every package.
      </p>

      <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {standard.map((p) => (
          <Card key={p.id} className={cn('relative flex flex-col', p.code === POPULAR_PACKAGE_CODE && 'border-maroon-600 ring-1 ring-maroon-600')}>
            <CardBody className="flex flex-1 flex-col">
              {p.code === POPULAR_PACKAGE_CODE && <Badge tone="gold" className="mb-2 self-start">Most popular</Badge>}
              <h2 className="text-3xl font-semibold text-maroon-800">{p.name}</h2>
              {p.description && <p className="mt-1 text-sm text-ink-500">{p.description}</p>}
              <dl className="mt-4 space-y-1.5 text-sm">
                {Object.entries(FOOD_PREFERENCES).map(([k, pref]) => {
                  const { rate } = packageRate(p, k)
                  return (
                    <div key={k} className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <dt className="whitespace-nowrap text-ink-500">{pref.label}</dt>
                      <dd className="whitespace-nowrap font-semibold text-ink-900">{rate === null ? <span className="text-gold-600">On request</span> : `${formatPrice(rate)} / guest`}</dd>
                    </div>
                  )
                })}
              </dl>
              {p.courses.length > 0 && (
                <ul className="mt-4 space-y-1 border-t border-ivory-200 pt-4 text-sm text-ink-700">
                  {p.courses.map((co) => <li key={co.label}>{formatCourseCount(co.choices, co.label)}</li>)}
                </ul>
              )}
              <div className="mt-auto pt-5">
                <Button to={enquireLink(p)} className="w-full" aria-label={`Enquire about the ${p.name} package`}>Enquire</Button>
              </div>
            </CardBody>
          </Card>
        ))}
      </div>

      {custom.map((p) => (
        <Card key={p.id} className="mt-5">
          <CardBody className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-3xl font-semibold text-maroon-800">{p.name}</h2>
              <p className="mt-1 max-w-2xl text-sm text-ink-500">{p.description || 'Choose any dishes you like.'} <span className="font-semibold text-maroon-700">Priced by our team for your menu.</span></p>
            </div>
            <Button to={enquireLink(p)} variant="secondary" className="w-full shrink-0 sm:w-auto" aria-label={`Enquire about the ${p.name} package`}>Enquire</Button>
          </CardBody>
        </Card>
      ))}

      <h2 className="mt-14 text-3xl font-semibold text-maroon-800">Add-ons</h2>
      <div className="mt-4 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {c.addon_categories.map((cat) => (
          <Card key={cat.id}>
            <CardBody>
              <h3 className="font-sans text-base font-semibold text-ink-900">{cat.name}</h3>
              {cat.code === 'dietary' && <p className="mt-1 text-xs text-ink-400">Tell us about these in the “Dietary needs” box of your enquiry.</p>}
              <ul className="mt-3 space-y-1.5 text-sm">
                {cat.addons.map((a) => (
                  <li key={a.id} className="flex justify-between gap-3">
                    <span className="text-ink-700">{a.name}</span>
                    <span className="shrink-0 text-ink-500">
                      {a.is_included ? 'Included' : a.is_dietary || a.pricing_method === 'free' ? 'No charge' : a.price === null ? 'On request' : `${formatPrice(a.price)}${a.pricing_method === 'per_guest' ? ' / guest' : ''}`}
                    </span>
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        ))}
      </div>
      <p className="mt-6 text-sm text-ink-400">For anything marked “On request” and for Custom menus, we’ll confirm the price in your quotation.</p>
    </div>
  )
}
