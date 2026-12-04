import Badge from '@/components/ui/Badge.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import { WHATSAPP_SOURCES, whatsappStatus } from '@/constants/whatsapp.js'
import { DetailList } from '@/pages/customer/enquiry/ReviewStep.jsx'
import { formatDateTime } from '@/utils/format.js'

/** Read-only: only the customer can give or withdraw consent. */
export default function WhatsappCard({ customer }) {
  const status = whatsappStatus(customer)
  return (
    <Card>
      <CardHeader title="WhatsApp consent" action={<Badge tone={status.tone} className="self-start sm:self-auto">{status.label}</Badge>} />
      <CardBody className="space-y-4">
        {status.key !== 'opted_in' && (
          <p className="text-sm text-ink-500">
            {status.key === 'withdrawn' ? 'The customer withdrew consent.' : 'The customer hasn’t agreed to WhatsApp messages.'}{' '}
            Don’t message them on WhatsApp.
          </p>
        )}
        {customer?.whatsapp_consent_at && (
          <DetailList
            items={[
              ['Number', status.key === 'opted_in' ? customer.phone : null, true],
              ['Consent given', formatDateTime(customer.whatsapp_consent_at), true],
              ['Given on', WHATSAPP_SOURCES[customer.whatsapp_consent_source], true],
              ['Withdrawn', customer.whatsapp_withdrawn_at && formatDateTime(customer.whatsapp_withdrawn_at), true],
            ]}
          />
        )}
      </CardBody>
    </Card>
  )
}
