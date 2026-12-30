import { PackagePlus } from 'lucide-react'
import DietMark from '@/components/catalogue/DietMark.jsx'
import DishClusters from '@/components/events/DishClusters.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import { FOOD_PREFERENCES, SEGMENTS } from '@/constants/packages.js'
import { formatEventDate, formatTime } from '@/utils/dates.js'

/** The functions of an event: date, guests, preference, package, dishes, add-ons, notes. */
export default function FunctionsSummary({ functions = [], action }) {
  return (
    <Card>
      <CardHeader title={`Functions (${functions.length})`} action={action} />
      <CardBody className="space-y-5 px-4 py-4 sm:px-5">
        {functions.length === 0 && <p className="text-sm text-ink-500">No functions recorded.</p>}
        {functions.map((f) => (
          <div key={f.id} className="border-b border-ivory-200 pb-5 last:border-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-semibold text-ink-900">{f.name}</span>
              <Badge>{formatEventDate(f.function_date)}{f.function_time ? ` · ${formatTime(f.function_time)}` : ''}</Badge>
              <span className="inline-flex items-center rounded-full bg-maroon-800 px-2.5 py-0.5 text-xs font-bold text-ivory-50">
                {f.guest_count.toLocaleString('en-IN')} guests
              </span>
              {f.food_preference && <Badge tone="gold">{FOOD_PREFERENCES[f.food_preference]?.short}</Badge>}
              <Badge>{f.package?.name ?? 'No package (earlier enquiry)'}</Badge>
              {f.segment && f.segment !== 'standard' && <Badge>{SEGMENTS[f.segment]}</Badge>}
            </div>
            {f.dishes?.length > 0 && (
              <DishClusters
                className="mt-3"
                label={`${f.name} dishes by category`}
                items={[...f.dishes].sort((a, b) => a.sort_order - b.sort_order)}
                renderItem={(d) => (
                  <span className="flex items-start gap-2 text-ink-700">
                    <DietMark labels={d.dietary_labels} className="mt-px" />
                    {d.dish_name}
                  </span>
                )}
              />
            )}
            {f.addons?.length > 0 && (
              <section aria-label={`${f.name} add-ons`} className="@container mt-3 rounded-lg border border-gold-300/80 bg-gold-50/70 px-3 py-2.5">
                <h3 className="flex items-center gap-2 font-sans text-sm font-bold tracking-normal text-maroon-800">
                  <PackagePlus className="size-4 text-gold-600" aria-hidden="true" />
                  Add-ons
                  <span className="rounded-full bg-ivory-50 px-1.5 py-px text-[0.68rem] font-semibold text-ink-500">{f.addons.length}</span>
                </h3>
                <ul className="mt-2 grid gap-1.5 @lg:grid-cols-2 @3xl:grid-cols-3">
                  {[...f.addons].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)).map((a) => (
                    <li key={a.id} className="min-w-0 rounded-md border border-ivory-200 bg-ivory-50 px-2.5 py-1.5 text-[0.8125rem] leading-snug">
                      <span className="font-medium text-ink-900">{a.addon_name}</span>
                      {Number(a.quantity) !== 1 && <span className="ml-1.5 font-semibold text-maroon-800">× {Number(a.quantity)}</span>}
                      {a.notes && <span className="block break-words text-xs text-ink-500">{a.notes}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {f.notes && <p className="mt-2 whitespace-pre-line text-sm italic text-ink-500">{f.notes}</p>}
          </div>
        ))}
      </CardBody>
    </Card>
  )
}
