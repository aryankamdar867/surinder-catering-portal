import { Pencil } from 'lucide-react'
import { EVENT_TYPES, SERVICE_TYPES } from '@/constants/enquiry.js'
import { FOOD_PREFERENCES } from '@/constants/packages.js'
import { formatEventDate, formatTime } from '@/utils/dates.js'

function EditButton({ onClick, label, text = 'Edit' }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium pointer-coarse:min-h-11 text-forest-700 hover:bg-forest-50 hover:text-forest-900" aria-label={label}>
      <Pencil className="size-3.5" aria-hidden="true" />
      {text}
    </button>
  )
}

function Row({ label, children }) {
  if (children === null || children === undefined || children === '') return null
  return (
    <div className="grid gap-0.5 py-2 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
      <dt className="text-ink-500">{label}</dt>
      <dd className="whitespace-pre-line text-ink-900">{children}</dd>
    </div>
  )
}

/** Step 4: everything entered so far, with links back to the step that holds it. */
export default function ReviewSummary({ details, functions, catalogue, onEdit }) {
  const dishName = new Map(catalogue.dishes.map((d) => [d.id, d.name]))
  const addonName = new Map(catalogue.addon_categories.flatMap((c) => c.addons).map((a) => [a.id, a.name]))
  const eventType = details.event_type === 'other' ? details.event_type_other.trim() || 'Other' : EVENT_TYPES[details.event_type]

  return (
    <div className="space-y-5 text-sm">
      <section aria-labelledby="rv-event">
        <div className="flex items-center justify-between gap-3">
          <h3 id="rv-event" className="font-sans text-base font-semibold text-ink-900">Event</h3>
          <EditButton onClick={() => onEdit(0)} label="Edit event details" />
        </div>
        <dl className="divide-y divide-ivory-200">
          <Row label="Event type">{eventType}</Row>
          {details.event_type !== 'other' && <Row label="Service style">{SERVICE_TYPES[details.service_type]?.label}</Row>}
          <Row label="Location">{[details.venue_name.trim(), details.venue_address.trim()].filter(Boolean).join('\n')}</Row>
          <Row label="Dietary needs">{details.dietary_requirements.trim()}</Row>
          <Row label="Instructions">{details.special_instructions.trim()}</Row>
        </dl>
      </section>

      {functions.map((fn, i) => {
        const pkg = catalogue.packages.find((p) => p.id === fn.package_id)
        const title = `Function ${i + 1}${fn.name.trim() ? ` · ${fn.name.trim()}` : ''}`
        return (
          <section key={fn.key} aria-label={title} className="border-t border-ivory-200 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-sans text-base font-semibold text-ink-900">{title}</h3>
              <div className="flex flex-wrap gap-1">
                <EditButton onClick={() => onEdit(0)} text="Details" label={`Edit date and guests for ${title}`} />
                <EditButton onClick={() => onEdit(1)} text="Menu" label={`Edit package and dishes for ${title}`} />
                <EditButton onClick={() => onEdit(2)} text="Add-ons" label={`Edit add-ons for ${title}`} />
              </div>
            </div>
            <dl className="divide-y divide-ivory-200">
              <Row label="When">{[formatEventDate(fn.function_date), formatTime(fn.function_time)].filter(Boolean).join(', ')}</Row>
              <Row label="Guests">{fn.guest_count}</Row>
              <Row label="Food preference">{FOOD_PREFERENCES[fn.food_preference]?.label}</Row>
              <Row label="Package">{pkg?.name}</Row>
              <Row label="Dishes">{fn.dishes.length ? fn.dishes.map((d) => dishName.get(d)).filter(Boolean).join(', ') : 'None chosen yet: we can help you choose.'}</Row>
              <Row label="Add-ons">{fn.addons.length ? fn.addons.map((a) => addonName.get(a.addon_id)).filter(Boolean).join(', ') : 'None'}</Row>
              <Row label="Notes">{fn.notes.trim()}</Row>
            </dl>
          </section>
        )
      })}
    </div>
  )
}
