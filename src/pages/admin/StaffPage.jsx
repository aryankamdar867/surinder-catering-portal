import { useState } from 'react'
import { UserPlus, UsersRound } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/auth/AuthContext.js'
import Alert from '@/components/feedback/Alert.jsx'
import ConfirmDialog from '@/components/feedback/ConfirmDialog.jsx'
import EmptyState from '@/components/feedback/EmptyState.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import Badge from '@/components/ui/Badge.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody, CardHeader } from '@/components/ui/Card.jsx'
import Field from '@/components/ui/Field.jsx'
import PasswordField from '@/components/ui/PasswordField.jsx'
import PageHeader from '@/components/ui/PageHeader.jsx'
import { STAFF_ROLES } from '@/constants/staff.js'
import { useAsync } from '@/hooks/useAsync.js'
import { countOpenAssignments, createSalesperson, listStaff, setStaffActive } from '@/services/staffService.js'
import { getErrorMessage } from '@/utils/errors.js'
import { formatDate } from '@/utils/format.js'
import { PASSWORD_HINT, validateEmail, validatePassword } from '@/utils/validation.js'

function AddSalesperson({ onCreated }) {
  const [values, setValues] = useState({ fullName: '', email: '', password: '' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  const change = (ev) => setValues((v) => ({ ...v, [ev.target.name]: ev.target.value }))

  async function submit(ev) {
    ev.preventDefault()
    const name = values.fullName.trim()
    const next = {
      fullName: name.length < 2 || name.length > 120 ? 'Enter their full name (2 to 120 characters).' : undefined,
      email: validateEmail(values.email),
      password: validatePassword(values.password),
    }
    setErrors(next)
    if (next.fullName || next.email || next.password) return
    setSaving(true)
    try {
      await createSalesperson({ email: values.email.trim(), fullName: name, password: values.password })
      toast.success(`${name} was added as a salesperson.`)
      setValues({ fullName: '', email: '', password: '' })
      onCreated()
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader title="Add a salesperson" description="Creates their sales account. Only owners can do this." />
      <CardBody>
        <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2 sm:items-start lg:grid-cols-[1fr_1fr_1fr_auto]">
          <Field label="Full name" name="fullName" value={values.fullName} onChange={change} error={errors.fullName} maxLength={120} autoComplete="off" />
          <Field label="Email" name="email" type="email" value={values.email} onChange={change} error={errors.email} maxLength={254} autoComplete="off" />
          <PasswordField
            label="Set initial password"
            name="password"
            value={values.password}
            onChange={change}
            error={errors.password}
            hint={PASSWORD_HINT}
            maxLength={72}
            autoComplete="new-password"
          />
          <Button type="submit" loading={saving} className="sm:mt-7">
            <UserPlus className="size-4" aria-hidden="true" />
            Add
          </Button>
        </form>
        <Alert tone="info" className="mt-4">
          No email is sent. Share the initial password with the salesperson privately; they sign in with this email and
          password on the Sales login page. The password isn't stored anywhere you can see it again.
        </Alert>
      </CardBody>
    </Card>
  )
}

export default function StaffPage() {
  const { user } = useAuth()
  const { data, error, loading, reload } = useAsync(async () => {
    const [staff, open] = await Promise.all([listStaff(), countOpenAssignments()])
    return { staff, open }
  }, [])
  const [target, setTarget] = useState(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  if (loading && !data) return <PageLoader label="Loading team…" />

  async function applyChange() {
    setBusy(true)
    try {
      const result = await setStaffActive(target.id, !target.is_active, reason)
      if (result.warning) toast.warning(result.warning)
      else toast.success(`${target.full_name || target.email} is now ${target.is_active ? 'deactivated' : 'active'}.`)
      setTarget(null)
      setReason('')
      reload()
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const staff = data?.staff ?? []
  const open = data?.open ?? {}

  return (
    <>
      <PageHeader eyebrow="Admin" title="Team" description="Admins and salespersons who can sign in to Admin or Sales. Every change here is recorded in the audit log." />

      {error && <Alert tone="error" className="mb-6">{getErrorMessage(error)}</Alert>}

      <div className="space-y-6">
        <AddSalesperson onCreated={reload} />

        <Card>
          <CardHeader title="Team members" description={`${staff.length} ${staff.length === 1 ? 'account' : 'accounts'}`} />
          {staff.length === 0 ? (
            <CardBody>
              <EmptyState icon={UsersRound} title="No team members yet" message="Add your first salesperson above." />
            </CardBody>
          ) : (
            <ul className="divide-y divide-ivory-200">
              {staff.map((s) => {
                const role = STAFF_ROLES[s.role]
                const isSelf = s.id === user?.id
                return (
                  <li key={s.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:px-6">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 font-medium text-ink-900">
                        {s.full_name || s.email}
                        <Badge tone={role?.tone}>{role?.label ?? s.role}</Badge>
                        {s.is_active ? <Badge tone="forest">Active</Badge> : <Badge tone="burgundy">Deactivated</Badge>}
                        {isSelf && <Badge>You</Badge>}
                      </p>
                      <p className="mt-0.5 break-all text-sm text-ink-500">{s.email}</p>
                      <p className="mt-0.5 text-xs text-ink-400">
                        Added {formatDate(s.created_at)}
                        {s.deactivated_at && ` · deactivated ${formatDate(s.deactivated_at)}`}
                        {s.role === 'salesperson' && ` · ${open[s.id] ?? 0} open enquiries assigned`}
                      </p>
                    </div>
                    {s.role === 'salesperson' && (
                      <Button size="sm" variant={s.is_active ? 'danger' : 'secondary'} onClick={() => setTarget(s)}>
                        {s.is_active ? 'Deactivate' : 'Activate'}
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
        <p className="text-xs text-ink-400">Owner (admin) accounts are managed directly in the database and can't be changed here.</p>
      </div>

      <ConfirmDialog
        open={Boolean(target)}
        title={target?.is_active ? `Deactivate ${target?.full_name || target?.email}?` : `Activate ${target?.full_name || target?.email}?`}
        tone={target?.is_active ? 'danger' : 'primary'}
        message={
          <>
            <p>
              {target?.is_active
                ? 'They lose access to every record immediately, even if they are signed in right now, and can no longer sign in. Their assigned enquiries stay assigned until you reassign them.'
                : 'They can sign in again and see the enquiries assigned to them.'}
            </p>
            <Field className="mt-4" label="Reason" optional as="textarea" rows={2} maxLength={500} value={reason} onChange={(ev) => setReason(ev.target.value)} hint="Kept in the audit log." />
          </>
        }
        confirmLabel={target?.is_active ? 'Deactivate' : 'Activate'}
        cancelLabel="Back"
        loading={busy}
        onConfirm={applyChange}
        onCancel={() => {
          setTarget(null)
          setReason('')
        }}
      />
    </>
  )
}
