import { useState } from 'react'
import { UserCheck } from 'lucide-react'
import { toast } from 'sonner'
import Alert from '@/components/feedback/Alert.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import { useAsync } from '@/hooks/useAsync.js'
import { assignEnquiry, listActiveSalespersons } from '@/services/staffService.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatDate } from '@/utils/format.js'

const formatPersonName = (value) => {
  if (!value || value.includes('@')) return value ?? ''
  return value.trim().replace(/\S+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1))
}

/**
 * Which salesperson looks after this enquiry / event. assign_enquiry() checks the admin and the
 * salesperson in the database, notifies the salesperson and records it in the audit log.
 */
export default function AssignmentCard({ enquiry, onChange }) {
  const { data: salespersons, error } = useAsync(() => listActiveSalespersons(), [])
  const [choice, setChoice] = useState(enquiry.assigned_to ?? '')
  const [saving, setSaving] = useState(false)
  const current = enquiry.assignee
  const dirty = choice !== (enquiry.assigned_to ?? '')

  async function save() {
    setSaving(true)
    try {
      await assignEnquiry(enquiry.id, choice || null)
      toast.success(choice ? 'Enquiry assigned.' : 'Enquiry unassigned.')
      onChange()
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader
        title="Salesperson"
        action={!current && <Badge tone="gold" className="border-amber-700/35 bg-amber-50 text-[#7c3f00]">Unassigned</Badge>}
      />
      <CardBody className="space-y-3 text-sm">
        {current && (
          <p className="flex items-start gap-2 text-ink-700">
            <UserCheck className="mt-0.5 size-4 shrink-0 text-maroon-700" aria-hidden="true" />
            <span>
              <span className="font-semibold text-ink-900">{formatPersonName(current.full_name) || current.email}</span>
              {enquiry.assigned_at && <span className="block text-xs text-ink-400">Since {formatDate(enquiry.assigned_at)}</span>}
              {current.is_active === false && <span className="block text-xs font-medium text-danger-600">Deactivated – reassign this enquiry.</span>}
            </span>
          </p>
        )}
        {error ? (
          <Alert tone="error">{getErrorMessage(error)}</Alert>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row lg:flex-col xl:flex-row">
            <label className="sr-only" htmlFor="assign-salesperson">
              Assign to
            </label>
            <select
              id="assign-salesperson"
              value={choice}
              onChange={(ev) => setChoice(ev.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-ivory-300 bg-ivory-50 px-3 py-2 text-sm focus:border-maroon-600 focus:outline-none focus:ring-4 focus:ring-maroon-600/10"
            >
              <option value="">{current ? 'Unassign' : 'Select salesperson'}</option>
              {(salespersons ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {formatPersonName(s.full_name) || s.email}
                </option>
              ))}
            </select>
            <Button size="sm" variant={dirty ? 'primary' : 'secondary'} onClick={save} loading={saving} disabled={!salespersons || !dirty}>
              {current ? 'Reassign' : 'Assign'}
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  )
}
