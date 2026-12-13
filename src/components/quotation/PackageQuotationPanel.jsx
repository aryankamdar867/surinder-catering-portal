import { useState } from 'react'
import { CircleCheck, FilePlus2, RefreshCw, Send } from 'lucide-react'
import { toast } from 'sonner'
import Alert from '@/components/feedback/Alert.jsx'
import ConfirmDialog from '@/components/feedback/ConfirmDialog.jsx'
import DownloadPdfButton from '@/components/quotation/DownloadPdfButton.jsx'
import PackageVersionTable from '@/components/quotation/PackageVersionTable.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import Field from '@/components/ui/Field.jsx'
import { APPROVAL_STATUS, REVIEW_ACTIONS, TENTATIVE_TEXT } from '@/constants/packages.js'
import { useAsync } from '@/hooks/useAsync.js'
import { createQuotation, createRevision, getPackageVersion, markEventFinal, refreshPackageQuotation, savePackageQuotation, submitForApproval } from '@/services/quotationService.js'
import { formatEventDate } from '@/utils/dates.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatCurrency, formatDateTime } from '@/utils/format.js'

const OPEN = ['submitted', 'under_review', 'quoted']

/**
 * The quotation of an event, for the event page. Salesperson: prepare from the event's
 * functions, add notes, submit for approval, see the admin's decision, download the PDF,
 * mark Final. Admin: the same view plus a link to the full editor (prices, approval).
 * Every rule is enforced by the database; buttons only reflect it.
 */
export default function PackageQuotationPanel({ event, role, onChanged }) {
  const q = event.quotations?.[0]
  const draft = q?.versions?.find((v) => v.status === 'draft')
  const current = q?.versions?.find((v) => v.id === q.current_version_id)
  const shown = draft ?? current
  const { data: version, reload } = useAsync(
    () => (shown && shown.pricing_mode === 'package' ? getPackageVersion(shown.id) : Promise.resolve(null)),
    [shown?.id, shown?.updated_at],
  )
  const [busy, setBusy] = useState(null)
  const [notes, setNotes] = useState(null)
  const [dialog, setDialog] = useState(null) // 'submit' | 'final'
  const [message, setMessage] = useState('')
  const hasPackages = event.functions?.some((f) => f.package_id)
  const open = OPEN.includes(event.status)
  const approval = q ? APPROVAL_STATUS[q.approval_status] : null
  const editable = draft && (role === 'admin' || ['draft', 'changes_requested', 'rejected'].includes(q.approval_status))

  async function act(name, fn, success) {
    setBusy(name)
    try {
      await fn()
      if (success) toast.success(success)
      setDialog(null)
      setMessage('')
      setNotes(null)
      onChanged()
      reload()
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  if (!q) {
    return (
      <Card>
        <CardHeader title="Quotation" />
        <CardBody className="space-y-3 text-sm">
          {open && hasPackages ? (
            <>
              <p className="text-ink-500">Prepare a tentative quotation from this event's functions. Prices come from the package and add-on rates; the owner approves it before it goes to the customer.</p>
              <Button onClick={() => act('create', () => createQuotation(event.id), 'Tentative quotation prepared.')} loading={busy === 'create'}>
                <FilePlus2 className="size-4" aria-hidden="true" />
                Prepare tentative quotation
              </Button>
            </>
          ) : (
            <p className="text-ink-500">{open ? 'Add a package to at least one function to prepare a quotation.' : 'No quotation was prepared for this event.'}</p>
          )}
        </CardBody>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader
        title={`Quotation ${q.quotation_number}`}
        action={
          <div className="flex flex-wrap gap-2">
            {shown && <DownloadPdfButton quotationId={q.id} versionId={shown.id} label={draft ? 'Tentative PDF' : 'Approved PDF'} />}
            {role === 'admin' && <Button to={`/admin/quotations/${q.id}`} size="sm">Open editor</Button>}
          </div>
        }
      />
      <CardBody className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={approval?.tone}>{approval?.label}</Badge>
          {q.status === 'accepted' && <Badge tone="forest">Final</Badge>}
          {draft && current && <Badge>Revision {draft.version_number} in progress · customer has version {current.version_number}</Badge>}
        </div>

        {['changes_requested', 'rejected'].includes(q.approval_status) && q.review_message && (
          <Alert tone="warning" title={q.approval_status === 'rejected' ? 'Rejected by the owner' : 'The owner asked for changes'}>
            <span className="whitespace-pre-line">{q.review_message}</span>
          </Alert>
        )}
        {draft && <p className="rounded-lg bg-burgundy-50 px-3 py-2 text-xs font-semibold tracking-wide text-burgundy-700">{TENTATIVE_TEXT}</p>}

        {shown?.pricing_mode !== 'package' ? (
          <p className="text-ink-500">
            Classic quotation{current ? ` · ${formatCurrency(current.total_amount)} · valid until ${formatEventDate(current.valid_until)}` : ''}.
          </p>
        ) : version ? (
          <PackageVersionTable version={version} />
        ) : (
          <p className="text-ink-400">Loading prices…</p>
        )}

        {editable && version && (
          <div className="space-y-2">
            <Field
              label="Note to the customer"
              optional
              as="textarea"
              rows={2}
              maxLength={2000}
              value={notes ?? version.notes_to_customer ?? ''}
              onChange={(e) => setNotes(e.target.value)}
            />
            {notes !== null && (
              <Button size="sm" variant="secondary" loading={busy === 'notes'} onClick={() => act('notes', () => savePackageQuotation(q.id, { notes_to_customer: notes }), 'Note saved.')}>
                Save note
              </Button>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {editable && version && (
            <Button size="sm" variant="secondary" loading={busy === 'refresh'} onClick={() => act('refresh', () => refreshPackageQuotation(q.id), 'Updated from the event and current rates.')}>
              <RefreshCw className="size-4" aria-hidden="true" />
              Update from event
            </Button>
          )}
          {role === 'salesperson' && draft && ['draft', 'changes_requested', 'rejected'].includes(q.approval_status) && (
            <Button size="sm" onClick={() => setDialog('submit')}>
              <Send className="size-4" aria-hidden="true" />
              Submit for approval
            </Button>
          )}
          {!draft && open && q.status === 'sent' && (
            <Button size="sm" variant="secondary" loading={busy === 'revise'} onClick={() => act('revise', () => createRevision(q.id), 'Revision started.')}>
              Start a revision
            </Button>
          )}
          {event.status === 'quoted' && q.status === 'sent' && q.approval_status === 'approved' && (
            <Button size="sm" onClick={() => setDialog('final')}>
              <CircleCheck className="size-4" aria-hidden="true" />
              Mark event Final
            </Button>
          )}
        </div>

        {q.reviews?.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-[0.14em] text-ink-400">Approval history</p>
            <ol className="space-y-1.5">
              {q.reviews.map((r) => (
                <li key={r.id} className="text-ink-700">
                  <span className="font-medium">{REVIEW_ACTIONS[r.action] ?? r.action}</span>
                  <span className="text-ink-400"> · {r.actor?.full_name ?? 'Staff'} · {formatDateTime(r.created_at)}{r.total_amount !== null ? ` · ${formatCurrency(r.total_amount)}` : ''}</span>
                  {r.message && <span className="block whitespace-pre-line text-xs italic text-ink-500">“{r.message}”</span>}
                </li>
              ))}
            </ol>
          </div>
        )}
      </CardBody>

      <ConfirmDialog
        open={dialog === 'submit'}
        tone="primary"
        title="Submit for approval?"
        message={<><p>The owner reviews the prices and either approves and sends it to the customer, or asks for changes. You can't edit it while it waits.</p><Field className="mt-4" label="Message to the owner" optional as="textarea" rows={2} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} /></>}
        confirmLabel="Submit"
        cancelLabel="Back"
        loading={busy === 'submit'}
        onConfirm={() => act('submit', () => submitForApproval(q.id, message), 'Submitted for approval.')}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialog === 'final'}
        tone="primary"
        title="Mark this event Final?"
        message={<><p>Confirm that the customer has accepted the approved quotation. The booking becomes final and the owner is notified.</p><Field className="mt-4" label="How did the customer confirm?" optional as="textarea" rows={2} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="e.g. Confirmed by phone on 12 Dec" /></>}
        confirmLabel="Mark Final"
        cancelLabel="Back"
        loading={busy === 'final'}
        onConfirm={() => act('final', () => markEventFinal(event.id, message), 'The event is Final.')}
        onCancel={() => setDialog(null)}
      />
    </Card>
  )
}
