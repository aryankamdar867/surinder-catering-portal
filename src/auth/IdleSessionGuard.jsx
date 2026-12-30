import { useEffect, useRef, useState } from 'react'
import { useAuth } from './AuthContext.js'
import { IDLE_TIMEOUT_MS, IDLE_WARNING_MS } from './sessionStore.js'
import { tabSession } from './tabSession.js'
import { useSignOut } from './useSignOut.js'
import Button from '@/components/ui/Button.jsx'

// Staff (admin and salesperson) are signed out after IDLE_TIMEOUT_MS without activity in any of
// their open tabs, with a warning IDLE_WARNING_MS before. Customers are not affected.

const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart']
const STAFF_ROLES = new Set(['admin', 'salesperson'])

export default function IdleSessionGuard() {
  const { user, profile } = useAuth()
  if (!user || !STAFF_ROLES.has(profile?.role)) return null
  return <IdleWatcher key={user.id} />
}

const formatLeft = (ms) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function IdleWatcher() {
  const { signOutForInactivity } = useAuth()
  const { signOut } = useSignOut()
  const [msLeft, setMsLeft] = useState(null) // set while the warning is showing
  const warningRef = useRef(false)

  useEffect(() => {
    let ended = false
    if (!tabSession.lastActivity()) tabSession.recordActivity({ force: true })

    const tick = () => {
      if (ended) return
      const left = (tabSession.lastActivity() ?? Date.now()) + IDLE_TIMEOUT_MS - Date.now()
      if (left <= 0) {
        ended = true
        signOutForInactivity()
        return
      }
      const warn = left <= IDLE_WARNING_MS
      warningRef.current = warn
      setMsLeft(warn ? left : null)
    }

    // While the warning is up only its button keeps the session (stray mouse movement doesn't).
    const onActivity = () => {
      if (!warningRef.current) tabSession.recordActivity()
    }

    ACTIVITY_EVENTS.forEach((name) => window.addEventListener(name, onActivity, { passive: true, capture: true }))
    document.addEventListener('visibilitychange', tick)
    const stopListening = tabSession.onActivity(tick)
    const timer = setInterval(tick, 1000)
    tick()

    return () => {
      ended = true
      ACTIVITY_EVENTS.forEach((name) => window.removeEventListener(name, onActivity, { capture: true }))
      document.removeEventListener('visibilitychange', tick)
      stopListening()
      clearInterval(timer)
    }
  }, [signOutForInactivity])

  const staySignedIn = () => {
    warningRef.current = false
    tabSession.recordActivity({ force: true })
  }

  return (
    <IdleWarningDialog
      open={msLeft !== null}
      timeLeft={formatLeft(msLeft ?? 0)}
      onStay={staySignedIn}
      onSignOut={signOut}
    />
  )
}

function IdleWarningDialog({ open, timeLeft, onStay, onSignOut }) {
  const ref = useRef(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      onCancel={(event) => {
        event.preventDefault()
        onStay()
      }}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-ivory-200 bg-ivory-50 p-0 text-ink-900 shadow-card backdrop:bg-maroon-900/45"
      aria-labelledby="idle-title"
      aria-describedby="idle-message"
    >
      {open && (
        <div className="p-6">
          <h2 id="idle-title" className="text-2xl font-semibold text-maroon-800">
            Are you still there?
          </h2>
          <p id="idle-message" className="mt-2 text-sm leading-relaxed text-ink-500">
            For security, you'll be signed out after 15 minutes of inactivity.
          </p>
          <p className="mt-4 text-center text-sm text-ink-500">
            Signing out in{' '}
            <span className="block font-mono text-4xl font-semibold tabular-nums text-maroon-800" data-testid="idle-countdown">
              {timeLeft}
            </span>
          </p>
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={onSignOut}>
              Sign out now
            </Button>
            <Button onClick={onStay} autoFocus>
              Stay signed in
            </Button>
          </div>
        </div>
      )}
    </dialog>
  )
}
