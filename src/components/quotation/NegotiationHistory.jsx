import Badge from '@/components/ui/Badge.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import { NEGOTIATION_KINDS, NEGOTIATION_STATUS } from '@/constants/quotation.js'
import { cn } from '@/utils/cn.js'
import { formatCurrency, formatDateTime } from '@/utils/format.js'
import { negotiationStatus, negotiationTimeline, requestSummary } from '@/utils/negotiation.js'

export function NegotiationStatusBadge({ entries, className }) {
  const meta = NEGOTIATION_STATUS[negotiationStatus(entries)]
  if (!meta) return null
  return (
    <Badge tone={meta.tone} className={className}>
      {meta.label}
    </Badge>
  )
}

function who(entry, viewer) {
  if (entry.actor_role === 'customer') return viewer === 'customer' ? 'You' : entry.actor?.full_name || 'Customer'
  return viewer === 'admin' ? entry.actor?.full_name || 'Owner' : 'Surinder Caterers'
}

/** The timeline on its own, for pages that already have a heading. */
export function NegotiationTimeline({ quotation, viewer }) {
  const timeline = negotiationTimeline(quotation)
  return (
    <ol className="relative space-y-5 border-l border-ivory-300 pl-5" aria-label="Negotiation history">
      {timeline.map((entry) => (
        <li key={entry.id} className="relative text-sm">
          <span
            className={cn(
              'absolute -left-[1.6rem] top-1 size-2.5 rounded-full ring-4 ring-white',
              entry.actor_role === 'customer' ? 'bg-gold-600' : 'bg-forest-600',
            )}
            aria-hidden="true"
          />
          <p className="font-semibold text-ink-900">{NEGOTIATION_KINDS[entry.kind] ?? entry.kind}</p>
          <p className="text-ink-700">
            {entry.kind === 'request' ? requestSummary(entry) : `Version ${entry.version_number} · ${formatCurrency(entry.amount)}`}
          </p>
          {entry.message && <p className="mt-1 whitespace-pre-line break-words italic text-ink-700">“{entry.message}”</p>}
          <p className="mt-0.5 text-xs text-ink-500">
            {who(entry, viewer)} · {formatDateTime(entry.created_at)}
          </p>
        </li>
      ))}
    </ol>
  )
}

/** Card with the full history. Renders nothing for quotations that were never negotiated. */
export default function NegotiationHistory({ quotation, viewer, className }) {
  if (!quotation.negotiations?.length) return null
  return (
    <Card className={className}>
      <CardHeader title="Negotiation" action={<NegotiationStatusBadge entries={quotation.negotiations} className="self-start" />} />
      <CardBody>
        <NegotiationTimeline quotation={quotation} viewer={viewer} />
      </CardBody>
    </Card>
  )
}
