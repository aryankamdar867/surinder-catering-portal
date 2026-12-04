import { useState } from 'react'
import { Check, MessageSquareReply, X } from 'lucide-react'
import { toast } from 'sonner'
import ConfirmDialog from '@/components/feedback/ConfirmDialog.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import Field from '@/components/ui/Field.jsx'
import { rejectQuotationRequest } from '@/services/quotationService.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatCurrency, formatDateTime } from '@/utils/format.js'
import { requestSummary } from '@/utils/negotiation.js'

/**
 * The customer's open request and the owner's three answers. Accept and counter-propose open a
 * revision in the quotation editor (`onRevise`); sending it is what answers the customer.
 */
export default function NegotiationRequestCard({ quotation, request, current, editing, canRevise, busy, onRevise, onRejected }) {
  const [rejecting, setRejecting] = useState(false)
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)

  async function reject() {
    setSaving(true)
    try {
      await rejectQuotationRequest(quotation.id, message)
      toast.success('The customer has been told.')
      onRejected()
    } catch (err) {
      toast.error(getErrorMessage(err))
      setSaving(false)
    }
  }

  return (
    <Card className="mb-6 border-gold-300 bg-gold-300/10">
      <CardHeader title="The customer has asked for changes" description={formatDateTime(request.created_at)} />
      <CardBody className="space-y-4 text-sm">
        <div className="space-y-1">
          <p className="text-base font-semibold text-ink-900">{requestSummary(request)}</p>
          <p className="text-ink-700">
            Current quotation: {formatCurrency(current?.total_amount)} for {current?.guest_count.toLocaleString('en-IN')} guests
            {request.amount !== null && Number(current?.total_amount) > Number(request.amount) &&
              ` (${formatCurrency(Number(current.total_amount) - Number(request.amount))} above their budget)`}
          </p>
          <p className="whitespace-pre-line break-words italic text-ink-700">“{request.message}”</p>
        </div>
        {editing && <p className="text-ink-700">Edit the revision below and send it as your answer, or reject the request.</p>}
        <div className="flex flex-wrap gap-2">
          {!editing && canRevise && (
            <>
              <Button size="sm" onClick={() => onRevise('accept')} disabled={busy}>
                <Check className="size-4" aria-hidden="true" />
                Accept request
              </Button>
              <Button size="sm" variant="secondary" onClick={() => onRevise('counter')} disabled={busy}>
                <MessageSquareReply className="size-4" aria-hidden="true" />
                Counter-propose
              </Button>
            </>
          )}
          <Button size="sm" variant="danger" onClick={() => setRejecting(true)} disabled={busy}>
            <X className="size-4" aria-hidden="true" />
            Reject request
          </Button>
        </div>
        {!editing && canRevise && (
          <p className="text-xs text-ink-500">Accepting or counter-proposing opens a revision. Nothing reaches the customer until you send it.</p>
        )}
      </CardBody>

      <ConfirmDialog
        open={rejecting}
        title="Reject this request?"
        message={
          <>
            <p>The quotation stays open at {formatCurrency(current?.total_amount)}. The customer can accept it, decline it or ask again.</p>
            <Field
              className="mt-4"
              label="Message to the customer"
              optional
              as="textarea"
              rows={3}
              maxLength={1000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </>
        }
        confirmLabel="Reject request"
        cancelLabel="Back"
        loading={saving}
        onConfirm={reject}
        onCancel={() => setRejecting(false)}
      />
    </Card>
  )
}
