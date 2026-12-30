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
      <CardBody className="space-y-5">
        {functions.length === 0 && <p className="text-sm text-ink-500">No functions recorded.</p>}
        {functions.map((f) => (
          <div key={f.id} className="border-b border-ivory-200 pb-5 last:border-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-ink-900">{f.name}</span>
              <Badge>{formatEventDate(f.function_date)}{f.function_time ? ` · ${formatTime(f.function_time)}` : ''}</Badge>
              <Badge tone="maroon" className="font-bold">{f.guest_count.toLocaleString('en-IN')} guests</Badge>
              {f.food_preference && <Badge tone="gold">{FOOD_PREFERENCES[f.food_preference]?.short}</Badge>}
              <Badge>{f.package?.name ?? 'No package (earlier enquiry)'}</Badge>
              {f.segment && f.segment !== 'standard' && <Badge>{SEGMENTS[f.segment]}</Badge>}
            </div>
            {f.dishes?.length > 0 && (
              <DishClusters
                className="mt-4"
                label={`${f.name} dishes by category`}
                items={[...f.dishes].sort((a, b) => a.sort_order - b.sort_order)}
                renderItem={(d) => (
                  <span className="flex items-center gap-2 text-ink-700">
                    <DietMark labels={d.dietary_labels} />
                    {d.dish_name}
                  </span>
                )}
              />
            )}
            {f.addons?.length > 0 && <p className="mt-2 text-sm text-ink-500">Add-ons: {f.addons.map((a) => a.addon_name + (Number(a.quantity) !== 1 ? ` × ${Number(a.quantity)}` : '')).join(', ')}</p>}
            {f.notes && <p className="mt-2 whitespace-pre-line text-sm italic text-ink-500">{f.notes}</p>}
          </div>
        ))}
      </CardBody>
    </Card>
  )
}
