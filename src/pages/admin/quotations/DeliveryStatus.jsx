import { useState } from 'react'
import { CircleAlert, CircleCheck, Clock, Mail, MonitorCheck } from 'lucide-react'
import { toast } from 'sonner'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import { emailQuotation, resendQuotationEmail } from '@/services/quotationService.js'
import { formatDateTime } from '@/utils/format.js'

function Row({ icon: Icon, tone, label, children, action }) {
  const color = { good: 'text-forest-700', bad: 'text-burgundy-700', muted: 'text-ink-400' }[tone]
  return (
    <div className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
      <Icon className={`size-5 shrink-0 ${color}`} aria-hidden="true" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-ink-900">{label}</p>
        <div className="break-words text-ink-500">{children}</div>
      </div>
      {action}
    </div>
  )
}

/**
 * Owner: how the current sent version reached the customer, portal and email separately.
 * `email` is the quotation_emails row for that version (or undefined if never emailed).
 */
export default function DeliveryStatus({ quotation, version, email, onChanged }) {
  const [busy, setBusy] = useState(false)
  // Email can still be sent for an open or accepted quotation; not after it's withdrawn/declined.
  const canEmail = ['sent', 'accepted'].includes(quotation.status)

  async function sendEmail() {
    setBusy(true)
    const result = await emailQuotation(quotation.id)
    if (result.status === 'skipped') toast.info(`Skipped: ${result.recipient} is a test address. No email was sent.`)
    else if (result.status === 'sent') toast.success(result.alreadySent ? `Already emailed to ${result.recipient}. Nothing was sent again.` : `Email sent to ${result.recipient}.`)
    else if (result.status === 'sending') toast.info('The email is still being sent. Refresh in a minute.')
    else toast.error(`Email not sent: ${result.error ?? 'unknown error'}`)
    setBusy(false)
    onChanged()
  }

  async function resend() {
    setBusy(true)
    const result = await resendQuotationEmail(quotation.id)
    if (result.status === 'sent') toast.success(`Email sent again to ${result.recipient}.`)
    else if (result.status === 'skipped') toast.info(`Skipped: ${result.recipient} is a test address. No email was sent.`)
    else if (result.status === 'sending') toast.info('The email is still being sent. Refresh in a minute.')
    else toast.error(`Email not sent: ${result.error ?? 'unknown error'}`)
    setBusy(false)
    onChanged()
  }

  let emailRow
  if (email?.status === 'sent') {
    emailRow = (
      <Row
        icon={CircleCheck}
        tone="good"
        label="Email: sent"
        action={canEmail && (
          <Button variant="ghost" size="sm" onClick={resend} loading={busy} title="Send a new copy of this version">
            <Mail className="size-4" aria-hidden="true" />
            Resend
          </Button>
        )}
      >
        To {email.recipient_email} on {formatDateTime(email.sent_at)}
        {email.resend_message_id && <span className="block text-xs text-ink-400">Resend ID: {email.resend_message_id}</span>}
      </Row>
    )
  } else if (email?.status === 'skipped') {
    emailRow = (
      <Row icon={Mail} tone="muted" label="Email: skipped">
        {email.recipient_email} is a test address (@example.com), so no email was sent.
      </Row>
    )
  } else if (email?.status === 'sending') {
    emailRow = (
      <Row
        icon={Clock}
        tone="muted"
        label="Email: sending"
        action={
          <Button variant="secondary" size="sm" onClick={onChanged}>
            Refresh
          </Button>
        }
      >
        To {email.recipient_email}, started {formatDateTime(email.updated_at)}
      </Row>
    )
  } else {
    emailRow = (
      <Row
        icon={email ? CircleAlert : Mail}
        tone={email ? 'bad' : 'muted'}
        label={email ? 'Email: failed' : 'Email: not sent'}
        action={
          canEmail && (
            <Button variant="secondary" size="sm" onClick={sendEmail} loading={busy}>
              <Mail className="size-4" aria-hidden="true" />
              {email ? 'Retry email' : 'Send email'}
            </Button>
          )
        }
      >
        {email ? (
          <>
            {email.last_error ?? 'Unknown error'}
            <span className="block text-xs text-ink-400">
              To {email.recipient_email} · {email.attempts} attempt{email.attempts === 1 ? '' : 's'}
            </span>
          </>
        ) : (
          "This version hasn't been emailed to the customer."
        )}
      </Row>
    )
  }

  return (
    <Card className="mb-6">
      <CardHeader title={`Delivery of version ${version.version_number}`} />
      <CardBody className="divide-y divide-ivory-200">
        <Row icon={MonitorCheck} tone="good" label={quotation.customer_id ? 'Customer portal: delivered' : 'Approved & sent'}>
          {quotation.customer_id ? "Visible in the customer's account since " : 'Approved on '}{formatDateTime(version.sent_at)}
          {!quotation.customer_id && <span className="block text-xs text-ink-400">This customer has no portal account: email is how they receive it.</span>}
        </Row>
        {emailRow}
      </CardBody>
    </Card>
  )
}
