import { TriangleAlert } from 'lucide-react'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import StatusScreen from '@/components/feedback/StatusScreen.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody } from '@/components/ui/Card.jsx'
import { FOOD_PREFERENCES, PENDING_PRICING } from '@/constants/packages.js'
import { useAsync } from '@/hooks/useAsync.js'
import { getPublicCatalogue } from '@/services/packageService.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatCurrency } from '@/utils/format.js'
import { packageRate } from '@/utils/pricing.js'

/** Public packages and prices: only what get_public_catalogue() publishes. */
export default function PackagesPage() {
  const { data: c, error, loading, reload } = useAsync(() => getPublicCatalogue(), [])
  if (loading && !c) return <PageLoader label="Loading packages…" />
  if (error && !c) return <StatusScreen icon={TriangleAlert} tone="error" title="We couldn't load our packages" message={getErrorMessage(error)} actions={<Button onClick={reload}>Try again</Button>} />

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-burgundy-600">Packages &amp; prices</p>
      <h1 className="mt-2 text-4xl font-semibold text-forest-900 sm:text-5xl">Choose your package</h1>
      <p className="mt-2 max-w-2xl text-ink-500">
        Per-guest prices, GST included. Minimum {c.min_guest_count} guests per function. Standard service staff, serving ware and buffet setup are included in every package.
      </p>

      <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
        {c.packages.map((p) => (
          <Card key={p.id} className="flex flex-col">
            <CardBody className="flex flex-1 flex-col">
              <h2 className="text-3xl font-semibold text-forest-900">{p.name}</h2>
              {p.description && <p className="mt-1 text-sm text-ink-500">{p.description}</p>}
              <dl className="mt-4 space-y-1.5 text-sm">
                {p.is_custom ? (
                  <p className="font-semibold text-forest-700">Priced by our team for your menu</p>
                ) : (
                  Object.entries(FOOD_PREFERENCES).map(([k, pref]) => {
                    const { rate } = packageRate(p, k)
                    return (
                      <div key={k} className="flex justify-between gap-3">
                        <dt className="text-ink-500">{pref.label}</dt>
                        <dd className="font-semibold text-ink-900">{rate === null ? <span className="text-gold-600">On request</span> : `${formatCurrency(rate)} / guest`}</dd>
                      </div>
                    )
                  })
                )}
              </dl>
              {p.courses.length > 0 && (
                <ul className="mt-4 space-y-1 border-t border-ivory-200 pt-4 text-sm text-ink-700">
                  {p.courses.map((co) => <li key={co.label}>{co.choices} × {co.label.toLowerCase()}</li>)}
                </ul>
              )}
              <div className="mt-auto pt-5">
                <Button to="/enquire" size="sm" className="w-full">Enquire</Button>
              </div>
            </CardBody>
          </Card>
        ))}
      </div>

      <h2 className="mt-14 text-3xl font-semibold text-forest-900">Add-ons</h2>
      <div className="mt-4 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {c.addon_categories.map((cat) => (
          <Card key={cat.id}>
            <CardBody>
              <h3 className="font-sans text-base font-semibold text-ink-900">{cat.name}</h3>
              <ul className="mt-3 space-y-1.5 text-sm">
                {cat.addons.map((a) => (
                  <li key={a.id} className="flex justify-between gap-3">
                    <span className="text-ink-700">{a.name}</span>
                    <span className="shrink-0 text-ink-500">
                      {a.is_included ? 'Included' : a.is_dietary || a.pricing_method === 'free' ? 'No charge' : a.price === null ? 'On request' : `${formatCurrency(a.price)}${a.pricing_method === 'per_guest' ? ' / guest' : ''}`}
                    </span>
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        ))}
      </div>
      <p className="mt-6 text-sm text-ink-400">“On request” and Custom menus show as {PENDING_PRICING.toLowerCase()} until our team prices them in your quotation.</p>
    </div>
  )
}
