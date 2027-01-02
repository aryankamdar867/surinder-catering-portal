import { useId, useState } from 'react'
import { ArrowRight, TriangleAlert } from 'lucide-react'
import DietMark from '@/components/catalogue/DietMark.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import StatusScreen from '@/components/feedback/StatusScreen.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody } from '@/components/ui/Card.jsx'
import ToggleGroup from '@/components/ui/ToggleGroup.jsx'
import { FOOD_PREFERENCES, POPULAR_PACKAGE_CODE } from '@/constants/packages.js'
import { useAsync } from '@/hooks/useAsync.js'
import { getPublicCatalogue } from '@/services/packageService.js'
import { cn } from '@/utils/cn.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatCourseCount, formatPrice } from '@/utils/format.js'
import { packageRate } from '@/utils/pricing.js'
import {
  AddonCategoryIcon,
  AddonItemIcon,
  CardLeafWatermark,
  CourseIcon,
  FilledLeafMark,
  OptionCategoryIcon,
  OrnamentalRule,
  OutlineLeafMark,
  SectionLeaves,
} from './packages/PackagesDecor.jsx'

const PREFERENCE_OPTIONS = [
  { value: 'veg', label: 'Veg', icon: <DietMark labels={['vegetarian']} decorative /> },
  { value: 'non_veg', label: 'Non-Veg', icon: <DietMark labels={['non_vegetarian']} decorative /> },
  { value: 'both', label: 'Mixed' },
]

const CATEGORY_SUBTITLES = {
  beverage_bars: 'Live stations & refreshments',
  desserts: 'Sweet live finishes',
  theme_counters: 'Regional & global stations',
  dietary: 'Mention in dietary needs during enquiry',
  other: 'Additional service & arrangements',
}

function formatAddonPrice(addon) {
  if (addon.is_included) return 'Included'
  if (addon.is_dietary || addon.pricing_method === 'free') return 'No charge'
  if (addon.price === null || addon.price === undefined) return 'On request'
  return `${formatPrice(addon.price)}${addon.pricing_method === 'per_guest' ? ' / guest' : ''}`
}

function splitCourseCount(choices, label) {
  const full = formatCourseCount(choices, label)
  const idx = full.indexOf(' ')
  return idx === -1 ? { count: full, noun: '' } : { count: full.slice(0, idx), noun: full.slice(idx + 1) }
}

function StandardPackageCard({ pkg, preference, guestCount, minGuestCount, ratesIncludeGst, enquireTo }) {
  const popular = pkg.code === POPULAR_PACKAGE_CODE
  const isBasic = pkg.code === 'basic'
  const { rate, minGuests } = packageRate(pkg, preference)
  const min = minGuests ?? minGuestCount ?? 50
  const billable = Math.max(guestCount, min)
  const belowMin = guestCount > 0 && guestCount < min
  const isMixedQuote = rate === null && preference === 'both'

  return (
    <Card
      className={cn(
        'relative flex flex-col overflow-hidden transition-shadow duration-200 hover:shadow-card-hover',
        popular && 'border-maroon-800 ring-1 ring-maroon-800 shadow-card-hover',
      )}
    >
      <CardBody className="relative flex flex-1 flex-col p-6 sm:p-7">
        <CardLeafWatermark />
        <OrnamentalRule>
          {isBasic ? <OutlineLeafMark /> : <FilledLeafMark />}
        </OrnamentalRule>
        {popular && (
          <Badge tone="gold" className="mx-auto mt-3 border-gold-600/40 bg-gold-100 text-gold-700">
            Most popular
          </Badge>
        )}
        <h2 className="mt-4 text-center text-4xl font-semibold text-maroon-800">{pkg.name}</h2>
        {pkg.description && <p className="mx-auto mt-2 max-w-[26ch] text-center text-sm leading-relaxed text-ink-500">{pkg.description}</p>}

        <div className="mt-5 border-t border-ivory-200 pt-5 text-center">
          {rate === null ? (
            <div>
              <p className="font-display text-3xl font-bold text-gold-700">On request</p>
              <p className="mt-1 text-xs font-medium text-ink-500">
                {FOOD_PREFERENCES[preference]?.label} · Min. {min} guests
              </p>
            </div>
          ) : (
            <div>
              <div className="flex items-baseline justify-center gap-1.5">
                <span className="font-display text-4xl font-bold tracking-tight text-maroon-800 sm:text-[2.6rem]">
                  {formatPrice(rate)}
                </span>
                <span className="text-sm font-medium text-ink-500">/ guest</span>
              </div>
              <p className="mt-1 text-xs font-medium text-ink-500">
                {ratesIncludeGst ? 'Incl. GST' : 'Excl. GST'} · Min. {min} guests
              </p>
            </div>
          )}

          <div className="mt-4 rounded-xl border border-ivory-200 bg-ivory-100/80 px-3.5 py-2.5">
            {rate === null ? (
              <p className="text-sm font-semibold text-ink-700">Custom quote for {billable} guests</p>
            ) : (
              <p className="text-sm font-bold text-ink-900">
                {formatPrice(rate * billable)} <span className="font-medium text-ink-700">for {billable} guests</span>
              </p>
            )}
            {belowMin && <p className="mt-0.5 text-xs font-medium text-gold-700">Minimum {min} guests applies</p>}
          </div>
        </div>

        {pkg.courses.length > 0 && (
          <ul className="mt-5 space-y-2 border-t border-ivory-200 pt-5 text-sm text-ink-700">
            {pkg.courses.map((co) => {
              const { count, noun } = splitCourseCount(co.choices, co.label)
              return (
                <li key={co.label} className="flex items-center gap-2.5">
                  <CourseIcon label={co.label} />
                  <span>
                    <strong className="font-bold text-ink-900">{count}</strong>
                    {noun ? ` ${noun}` : ''}
                  </span>
                </li>
              )
            })}
          </ul>
        )}

        <div className="mt-auto pt-6">
          <Button
            to={enquireTo}
            variant={popular ? 'primary' : 'secondary'}
            className={cn('w-full', !popular && 'border-maroon-700/70')}
            aria-label={isMixedQuote ? `Request mixed quote for ${pkg.name}` : undefined}
          >
            {isMixedQuote ? 'Request mixed quote' : `Enquire about ${pkg.name}`}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </CardBody>
    </Card>
  )
}

function FeaturedAddonCard({ category }) {
  const subtitle = CATEGORY_SUBTITLES[category.code]
  return (
    <Card className="relative flex flex-col overflow-hidden transition-shadow duration-200 hover:shadow-card-hover">
      <CardBody className="relative flex flex-1 flex-col p-6 sm:p-7">
        <CardLeafWatermark />
        <OrnamentalRule>
          <AddonCategoryIcon code={category.code} />
        </OrnamentalRule>
        <h3 className="mt-4 text-center text-3xl font-semibold text-maroon-800">{category.name}</h3>
        {subtitle && <p className="mt-1 text-center text-xs text-ink-500">{subtitle}</p>}

        <ul className="mt-5 space-y-2.5 text-sm">
          {category.addons.map((a) => (
            <li key={a.id} className="flex items-start justify-between gap-3">
              <span className="flex min-w-0 items-start gap-2.5 text-ink-700">
                <AddonItemIcon name={a.name} categoryCode={category.code} />
                <span className="leading-snug">{a.name}</span>
              </span>
              <span className="shrink-0 font-semibold text-gold-700">{formatAddonPrice(a)}</span>
            </li>
          ))}
        </ul>

        <div className="mt-auto pt-6">
          <Button to="/enquire" variant="secondary" className="w-full border-maroon-700/70" aria-label={`Enquire about ${category.name}`}>
            Enquire
            <ArrowRight className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </CardBody>
    </Card>
  )
}

function OptionAddonCard({ category }) {
  const subtitle = CATEGORY_SUBTITLES[category.code]
  const showIcons = category.code === 'dietary'
  const selectable = category.addons.filter((a) => !a.is_included)
  const included = category.addons.filter((a) => a.is_included)

  return (
    <Card className="relative flex flex-col overflow-hidden">
      <CardBody className="relative flex flex-1 flex-col p-6 sm:p-7">
        <div className="flex items-center gap-3.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-ivory-100 text-maroon-700 ring-1 ring-gold-600/25">
            <OptionCategoryIcon code={category.code} />
          </span>
          <div>
            <h3 className="text-2xl font-semibold text-maroon-800">{category.name}</h3>
            {subtitle && <p className="text-xs text-ink-500">{subtitle}</p>}
          </div>
        </div>

        {selectable.length > 0 && (
          <ul className="mt-5 space-y-2.5 border-t border-ivory-200/80 pt-4 text-sm">
            {selectable.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2.5 text-ink-700">
                  {showIcons && <AddonItemIcon name={a.name} categoryCode={category.code} />}
                  <span>{a.name}</span>
                </span>
                <span className="shrink-0 font-semibold text-gold-700">{formatAddonPrice(a)}</span>
              </li>
            ))}
          </ul>
        )}

        {included.length > 0 && (
          <div className="mt-auto pt-5">
            <p className="rounded-xl bg-ivory-100 px-3.5 py-2.5 text-xs leading-relaxed text-ink-700">
              <strong className="font-semibold text-ink-900">Included in every package:</strong>{' '}
              {included.map((a) => a.name).join(' · ')}
            </p>
          </div>
        )}
      </CardBody>
    </Card>
  )
}

/** Public packages and prices: only what get_public_catalogue() publishes. */
export default function PackagesPage() {
  const { data: c, error, loading, reload } = useAsync(() => getPublicCatalogue(), [])
  const [preference, setPreference] = useState('veg')
  const [guestText, setGuestText] = useState('100')
  const guestInputId = useId()

  if (loading && !c) return <PageLoader label="Loading packages…" />
  if (error && !c) return <StatusScreen icon={TriangleAlert} tone="error" title="We couldn't load our packages" message={getErrorMessage(error)} actions={<Button onClick={reload}>Try again</Button>} />

  const minGuestCount = c.min_guest_count ?? 50
  const parsedGuests = Number.parseInt(guestText, 10)
  const guestCount = Number.isFinite(parsedGuests) && parsedGuests > 0 ? parsedGuests : minGuestCount

  const standard = c.packages.filter((p) => !p.is_custom)
  const custom = c.packages.filter((p) => p.is_custom)
  const featuredAddons = c.addon_categories.filter((cat) => cat.code !== 'dietary' && cat.code !== 'other')
  const optionAddons = c.addon_categories.filter((cat) => cat.code === 'dietary' || cat.code === 'other')
  const enquireLink = (p) => `/enquire?package=${encodeURIComponent(p.code)}`

  return (
    <>
      <div className="mx-auto max-w-6xl px-4 pb-12 pt-10 sm:px-6">
        <p className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.22em] text-gold-700">
          <span className="h-px w-6 bg-gold-600" aria-hidden="true" />
          Packages &amp; prices
        </p>
        <h1 className="mt-2 text-4xl font-semibold text-maroon-800 sm:text-5xl">Choose your package</h1>
        <p className="mt-2 max-w-2xl text-ink-500">
          Per-guest prices, {c.rates_include_gst ? 'GST included' : 'excluding GST'}. Minimum {minGuestCount} guests per function. Standard service staff, serving ware and buffet setup are included in every package.
        </p>

        <div className="mt-7 flex flex-col gap-4 rounded-2xl border border-ivory-200 bg-ivory-50 p-4 shadow-card sm:flex-row sm:items-end sm:justify-between sm:px-5">
          <ToggleGroup
            label="Menu preference"
            options={PREFERENCE_OPTIONS}
            value={preference}
            onChange={setPreference}
          />
          <div className="flex items-end gap-3">
            <div>
              <label htmlFor={guestInputId} className="mb-1.5 block text-sm font-medium text-ink-700">
                Guests
              </label>
              <input
                id={guestInputId}
                type="number"
                min={1}
                max={10000}
                inputMode="numeric"
                value={guestText}
                onChange={(e) => setGuestText(e.target.value)}
                onBlur={() => {
                  if (!Number.isFinite(parsedGuests) || parsedGuests < 1) setGuestText(String(minGuestCount))
                }}
                className="h-11 w-32 rounded-xl border border-ivory-300 bg-ivory-50 px-3.5 text-sm font-semibold text-ink-900 focus:border-maroon-600 focus:outline-none focus:ring-2 focus:ring-maroon-600/20"
              />
            </div>
            <p className="pb-2.5 text-xs font-medium text-ink-500">Min. {minGuestCount} guests</p>
          </div>
        </div>

        <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {standard.map((p) => (
            <StandardPackageCard
              key={p.id}
              pkg={p}
              preference={preference}
              guestCount={guestCount}
              minGuestCount={minGuestCount}
              ratesIncludeGst={c.rates_include_gst}
              enquireTo={enquireLink(p)}
            />
          ))}
        </div>

        {custom.map((p) => (
          <Card key={p.id} className="relative mt-6 overflow-hidden">
            <CardBody className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
              <CardLeafWatermark />
              <div>
                <h2 className="text-3xl font-semibold text-maroon-800">{p.name}</h2>
                <p className="mt-1 max-w-2xl text-sm text-ink-500">
                  {p.description || 'Choose any dishes you like.'}{' '}
                  <span className="font-semibold text-maroon-700">Priced by our team for your menu</span>
                  {c.addon_categories.length > 0 && (
                    <>
                      {' '}
                      — pair with live stations &amp;{' '}
                      <a href="#addons-heading" className="font-semibold text-gold-700 underline decoration-gold-600/50 underline-offset-2 hover:text-maroon-800">
                        add-ons below
                      </a>
                      .
                    </>
                  )}
                </p>
              </div>
              <Button to={enquireLink(p)} variant="secondary" className="w-full shrink-0 border-maroon-700/70 sm:w-auto">
                Enquire about {p.name}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            </CardBody>
          </Card>
        ))}
      </div>

      <section aria-labelledby="addons-heading" className="relative overflow-hidden border-t border-ivory-200/80 bg-ivory-100/70 py-14 sm:py-16">
        <SectionLeaves />
        <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-xl text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.26em] text-gold-700">Add-ons</p>
            <h2 id="addons-heading" className="mt-2 text-4xl font-semibold text-maroon-800 sm:text-5xl">
              Enhance your event
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-ink-500 sm:text-base">
              Live stations, special arrangements, and dietary options tailored to your gathering. Prices on request.
            </p>
          </div>

          {featuredAddons.length > 0 && (
            <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {featuredAddons.map((cat) => (
                <FeaturedAddonCard key={cat.id} category={cat} />
              ))}
            </div>
          )}

          {optionAddons.length > 0 && (
            <div className="mt-6 grid gap-6 md:grid-cols-2">
              {optionAddons.map((cat) => (
                <OptionAddonCard key={cat.id} category={cat} />
              ))}
            </div>
          )}

          <p className="mt-8 text-center text-sm text-ink-400">
            For anything marked “On request” and for Custom menus, we’ll confirm the price in your quotation.
          </p>
        </div>
      </section>
    </>
  )
}
