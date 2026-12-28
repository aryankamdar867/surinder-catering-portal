import Field from '@/components/ui/Field.jsx'
import { EVENT_TYPES, SERVICE_TYPES } from '@/constants/enquiry.js'

const selectClass = 'block w-full rounded-xl border border-ivory-300 bg-ivory-50 px-4 py-3 text-sm text-ink-900 focus:border-maroon-600 focus:outline-none focus:ring-4 focus:ring-maroon-600/10'

/** Event-level details shared by every function: type, location, service style, dietary needs, instructions. */
export default function EventDetailsFields({ value, onChange, errors = {} }) {
  const set = (k) => (ev) => onChange({ ...value, [k]: ev.target.value })
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <label htmlFor="ev-type" className="block text-sm font-medium text-ink-700">Event type</label>
        <select id="ev-type" className={selectClass} value={value.event_type} onChange={set('event_type')} aria-invalid={errors.event_type ? true : undefined}>
          <option value="">Choose…</option>
          {Object.entries(EVENT_TYPES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        {errors.event_type && <p className="text-xs font-medium text-danger-600">{errors.event_type}</p>}
      </div>
      {value.event_type === 'other' ? (
        <Field label="Describe the event" maxLength={80} value={value.event_type_other} onChange={set('event_type_other')} error={errors.event_type_other} />
      ) : (
        <div className="space-y-1.5">
          <label htmlFor="ev-service" className="block text-sm font-medium text-ink-700">Service style</label>
          <select id="ev-service" className={selectClass} value={value.service_type} onChange={set('service_type')}>
            {Object.entries(SERVICE_TYPES).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
          </select>
        </div>
      )}
      <Field label="Event location" maxLength={200} value={value.venue_name} onChange={set('venue_name')} error={errors.venue_name} placeholder="Venue name or area, city" />
      <Field label="Full address" optional maxLength={500} value={value.venue_address} onChange={set('venue_address')} />
      <Field label="Dietary needs" optional as="textarea" rows={2} maxLength={1000} value={value.dietary_requirements} onChange={set('dietary_requirements')} placeholder="e.g. Jain food for 20 guests, no onion or garlic, no ghee" hint="Jain, onion-free, garlic-free, allergies or anything else we should know." />
      <Field label="Additional instructions" optional as="textarea" rows={2} maxLength={2000} value={value.special_instructions} onChange={set('special_instructions')} />
    </div>
  )
}
