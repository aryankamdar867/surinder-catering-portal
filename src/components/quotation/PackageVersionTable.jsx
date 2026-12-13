import Badge from '@/components/ui/Badge.jsx'
import { FOOD_PREFERENCES, PENDING_PRICING } from '@/constants/packages.js'
import { formatEventDate } from '@/utils/dates.js'
import { formatCurrency } from '@/utils/format.js'

const money = (v) => (v === null || v === undefined ? '—' : formatCurrency(v))

/** Read-only pricing of a package quotation version, function by function. */
export default function PackageVersionTable({ version }) {
  return (
    <div className="space-y-4">
      <div className="overflow-x-auto" data-allow-overflow>
        <table className="w-full min-w-[34rem] text-sm">
          <thead>
            <tr className="border-b border-ivory-300 text-left text-xs uppercase tracking-wide text-ink-400">
              <th className="py-2 pr-3 font-semibold">Function</th>
              <th className="py-2 pr-3 text-right font-semibold">Guests</th>
              <th className="py-2 pr-3 text-right font-semibold">Rate</th>
              <th className="py-2 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody>
            {version.functions.map((f) => (
              <FunctionRows key={f.id} f={f} />
            ))}
          </tbody>
        </table>
      </div>
      <dl className="ml-auto max-w-sm space-y-1 text-sm">
        {Number(version.discount_amount) > 0 && (
          <div className="flex justify-between"><dt className="text-ink-500">Discount</dt><dd>− {money(version.discount_amount)}</dd></div>
        )}
        <div className="flex justify-between border-t border-ivory-300 pt-1 font-semibold text-forest-900">
          <dt>Total (GST included)</dt>
          <dd>{version.pricing_pending ? <Badge tone="gold">{PENDING_PRICING}</Badge> : money(version.total_amount)}</dd>
        </div>
        {Number(version.advance_amount) > 0 && <div className="flex justify-between text-ink-500"><dt>Advance requested</dt><dd>{money(version.advance_amount)}</dd></div>}
      </dl>
    </div>
  )
}

function FunctionRows({ f }) {
  return (
    <>
      <tr className="border-b border-ivory-200 align-top">
        <td className="py-2 pr-3">
          <span className="font-medium text-ink-900">{f.name}</span>
          <span className="block text-xs text-ink-400">
            {formatEventDate(f.function_date)} · {f.package_name} · {FOOD_PREFERENCES[f.food_preference]?.short ?? '—'}
            {f.rate_override !== null && f.rate_override !== undefined && ' · custom rate'}
          </span>
        </td>
        <td className="py-2 pr-3 text-right">
          {f.billable_guests}
          {f.billable_guests > f.guest_count && <span className="block text-xs text-ink-400">({f.guest_count} actual)</span>}
        </td>
        <td className="py-2 pr-3 text-right">{f.rate === null ? <Badge tone="gold">Pending</Badge> : money(f.rate)}</td>
        <td className="py-2 text-right">{money(f.package_amount)}</td>
      </tr>
      {f.lines.map((l) => (
        <tr key={l.id} className="border-b border-ivory-100 text-ink-500">
          <td className="py-1.5 pl-3 pr-3">+ {l.name}</td>
          <td className="py-1.5 pr-3 text-right">{l.pricing_method === 'per_guest' ? f.guest_count : Number(l.quantity)}</td>
          <td className="py-1.5 pr-3 text-right">{l.unit_price === null ? <Badge tone="gold">Pending</Badge> : Number(l.unit_price) === 0 ? (l.is_included ? 'Included' : 'Free') : money(l.unit_price)}</td>
          <td className="py-1.5 text-right">{l.amount === null ? '—' : money(l.amount)}</td>
        </tr>
      ))}
      {Number(f.adjustment) !== 0 && (
        <tr className="border-b border-ivory-100 text-ink-500">
          <td className="py-1.5 pl-3" colSpan={3}>Adjustment{f.adjustment_note ? ` – ${f.adjustment_note}` : ''}</td>
          <td className="py-1.5 text-right">{money(f.adjustment)}</td>
        </tr>
      )}
      <tr className="border-b border-ivory-300">
        <td className="py-1.5 text-xs font-semibold uppercase tracking-wide text-ink-400" colSpan={3}>{f.name} total</td>
        <td className="py-1.5 text-right font-semibold">{f.pricing_pending ? <Badge tone="gold">Pending</Badge> : money(f.total)}</td>
      </tr>
    </>
  )
}
