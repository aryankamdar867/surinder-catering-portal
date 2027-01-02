import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router-dom'
import { ShieldAlert, TriangleAlert, UserX } from 'lucide-react'
import { useAuth } from './AuthContext.js'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import StatusScreen from '@/components/feedback/StatusScreen.jsx'
import Button from '@/components/ui/Button.jsx'
import { getErrorMessage } from '@/utils/errors.js'
import { safeRedirect } from '@/utils/navigation.js'

// These guards only decide what the UI shows. The database (RLS, column privileges and the
// SECURITY DEFINER functions) is what actually stops a user from reading or changing data.

/** Where a signed-in user's portal is. */
function homeFor({ isAdmin, isSalesperson }) {
  if (isAdmin) return '/admin'
  if (isSalesperson) return '/sales'
  return '/account'
}

function loginPathFor() {
  return '/team-login'
}

/** Signed-in users only. Sends others to the right sign-in page and brings them back afterwards. */
export function RequireAuth() {
  const { loading, user, profile, profileError, reloadProfile, signOut, isDeactivated } = useAuth()
  const location = useLocation()

  if (loading) return <PageLoader label="Checking your session…" />

  if (!user) {
    const redirect = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`${loginPathFor()}?redirect=${redirect}`} replace />
  }

  if (!profile) {
    return (
      <StatusScreen
        icon={TriangleAlert}
        tone="error"
        title="We couldn't load your account"
        message={getErrorMessage(profileError)}
        actions={
          <>
            <Button onClick={reloadProfile}>Try again</Button>
            <Button variant="secondary" onClick={signOut}>
              Sign out
            </Button>
          </>
        }
      />
    )
  }

  if (isDeactivated) {
    return (
      <StatusScreen
        icon={UserX}
        tone="error"
        title="This account has been deactivated"
        message="Your access to the Surinder Caterers portal has been turned off. Please contact the owner if you think this is a mistake."
        actions={<Button onClick={signOut}>Sign out</Button>}
      />
    )
  }

  return <Outlet />
}

/** Admin area. Only active admins (the database checks the same thing). */
export function RequireAdmin() {
  const { isAdmin, isSalesperson } = useAuth()
  if (!isAdmin) {
    return (
      <StatusScreen
        icon={ShieldAlert}
        tone="error"
        title="Admin access only"
        message="This area is reserved for the Surinder Caterers team."
        actions={<Button to={isSalesperson ? '/sales' : '/account'}>{isSalesperson ? 'Go to Sales' : 'Go to my account'}</Button>}
      />
    )
  }
  return <Outlet />
}

/** Sales area. Only active salespersons; RLS limits them to the enquiries assigned to them. */
export function RequireSalesperson() {
  const { isSalesperson, isAdmin } = useAuth()
  if (!isSalesperson) {
    return (
      <StatusScreen
        icon={ShieldAlert}
        tone="error"
        title="Sales team access only"
        message="This area is for Surinder Caterers salespersons."
        actions={<Button to={isAdmin ? '/admin' : '/account'}>{isAdmin ? 'Go to Admin' : 'Go to my account'}</Button>}
      />
    )
  }
  return <Outlet />
}

/**
 * Customer portal. Salespersons have their own portal and are sent there (customer actions
 * such as sending an enquiry are refused for staff by the database anyway). Admins keep using
 * /account/profile as before.
 */
export function CustomerArea() {
  const { isSalesperson } = useAuth()
  if (isSalesperson) return <Navigate to="/sales" replace />
  return <Outlet />
}

/**
 * Team sign-in pages (Admin and Sales). A signed-in user with the right role goes to their
 * portal; anyone else is told this isn't the right kind of account and can sign out.
 */
function StaffGuestOnly({ wanted }) {
  const auth = useAuth()
  const { loading, user, profile, signOut } = auth
  const [searchParams] = useSearchParams()
  const isRight = wanted === 'admin' ? auth.isAdmin : auth.isSalesperson
  const home = wanted === 'admin' ? '/admin' : '/sales'

  if (loading) return <PageLoader />
  if (user && isRight) return <Navigate to={safeRedirect(searchParams.get('redirect'), home)} replace />
  if (user) {
    const kind = wanted === 'admin' ? 'an admin' : 'a sales'
    return (
      <StatusScreen
        icon={ShieldAlert}
        tone="error"
        title={wanted === 'admin' ? 'Not an admin account' : 'Not a sales account'}
        message={`You're signed in as ${profile?.email ?? user.email}. Sign out to sign in with ${kind} account.`}
        actions={
          <>
            <Button to={homeFor(auth)}>Go to my portal</Button>
            <Button variant="secondary" onClick={signOut}>
              Sign out
            </Button>
          </>
        }
      />
    )
  }
  return <Outlet />
}

export function TeamGuestOnly() {
  const auth = useAuth()
  const { loading, user, profile, isAdmin, isSalesperson, signOut } = auth
  const [searchParams] = useSearchParams()

  if (loading) return <PageLoader />
  if (user && (isAdmin || isSalesperson)) {
    return <Navigate to={safeRedirect(searchParams.get('redirect'), homeFor(auth))} replace />
  }
  if (user) {
    return (
      <StatusScreen
        icon={ShieldAlert}
        tone="error"
        title="Team access only"
        message={`You're signed in as ${profile?.email ?? user.email}. Sign out to sign in with a Sales or Admin account.`}
        actions={
          <Button variant="secondary" onClick={signOut}>
            Sign out
          </Button>
        }
      />
    )
  }
  return <Outlet />
}

export const AdminGuestOnly = () => <StaffGuestOnly wanted="admin" />
export const SalesGuestOnly = () => <StaffGuestOnly wanted="salesperson" />

/** Login/register pages: signed-in users are sent on to their portal. */
export function GuestOnly() {
  const auth = useAuth()
  const [searchParams] = useSearchParams()

  if (auth.loading) return <PageLoader />
  if (auth.user) {
    return <Navigate to={safeRedirect(searchParams.get('redirect'), homeFor(auth))} replace />
  }
  return <Outlet />
}
