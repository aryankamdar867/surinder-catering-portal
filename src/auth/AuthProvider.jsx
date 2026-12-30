import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase.js'
import { fetchProfile } from '@/services/profileService.js'
import { signIn as signInRequest, signOut as signOutRequest } from '@/services/authService.js'
import { AuthContext } from './AuthContext.js'
import { tabSession } from './tabSession.js'

const isCustomerProfile = (profile) => profile?.role === 'customer'

export default function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [initializing, setInitializing] = useState(true)
  const [isRecovery, setIsRecovery] = useState(false)
  const [justSignedIn, setJustSignedIn] = useState(false)
  // Profile is stored together with the user id it belongs to, so a stale
  // profile is never shown after switching accounts.
  const [profileState, setProfileState] = useState({ userId: null, profile: null, error: null })
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true

    // Resolves after any ?code= in the URL (email confirmation / password reset) is exchanged.
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      setSession(data.session ?? null)
      setInitializing(false)
    })

    // Keep this callback synchronous: Supabase warns against awaiting other
    // Supabase calls inside it. Profile loading happens in the effect below.
    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return
      if (event === 'PASSWORD_RECOVERY') setIsRecovery(true)
      if (event === 'SIGNED_OUT') {
        setIsRecovery(false)
        setJustSignedIn(false)
      }
      setSession(nextSession)
      setInitializing(false)
    })

    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [])

  const userId = session?.user?.id ?? null

  useEffect(() => {
    if (!userId) return
    let active = true
    fetchProfile(userId).then(
      (profile) => active && setProfileState({ userId, profile, error: null }),
      (error) => active && setProfileState({ userId, profile: null, error }),
    )
    return () => {
      active = false
    }
  }, [userId, reloadKey])

  const profileLoaded = userId !== null && profileState.userId === userId
  const profile = profileLoaded ? profileState.profile : null
  const profileError = profileLoaded ? profileState.error : null

  // Where the session is kept depends on who signed in: customers are remembered on the device
  // as before; staff (admin, salesperson) only in this browser tab. A staff session that was
  // loaded from localStorage (saved before this rule) is ended and needs a fresh sign-in.
  const endLegacyStaffSession = profile && !isCustomerProfile(profile) && tabSession.loadedFromDevice()
  useEffect(() => {
    if (!profile) return
    if (isCustomerProfile(profile)) {
      tabSession.rememberOnDevice()
    } else if (tabSession.keepToThisTab()) {
      tabSession.setNotice('closed')
      supabase.auth.signOut({ scope: 'local' }).catch(() => {})
    }
  }, [profile])

  const setProfile = useCallback((next) => setProfileState({ userId: next.id, profile: next, error: null }), [])
  const reloadProfile = useCallback(() => setReloadKey((key) => key + 1), [])
  // Set here rather than on the SIGNED_IN event, which Supabase also fires when a tab regains focus.
  const signIn = useCallback(async (credentials) => {
    tabSession.beginSignIn()
    await signInRequest(credentials)
    setJustSignedIn(true)
  }, [])
  const clearJustSignedIn = useCallback(() => setJustSignedIn(false), [])
  const signOut = useCallback(() => signOutRequest(), [])
  // Inactivity sign-out: this browser session only (other devices stay signed in). Removing the
  // session locally happens first, so the user is signed out here even if the request fails.
  const signOutForInactivity = useCallback(async () => {
    tabSession.announceIdleSignOut()
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
  }, [])

  const value = useMemo(
    () => ({
      loading: initializing || (userId !== null && !profileLoaded) || Boolean(endLegacyStaffSession),
      session,
      user: session?.user ?? null,
      profile,
      profileError,
      // Staff flags require an active account, mirroring is_admin() / is_salesperson() in the
      // database (which is what actually enforces access).
      isAdmin: profile?.role === 'admin' && profile?.is_active !== false,
      isSalesperson: profile?.role === 'salesperson' && profile?.is_active !== false,
      isDeactivated: profile?.is_active === false,
      isRecovery,
      justSignedIn,
      clearJustSignedIn,
      setProfile,
      reloadProfile,
      signIn,
      signOut,
      signOutForInactivity,
    }),
    [initializing, userId, profileLoaded, endLegacyStaffSession, session, profile, profileError, isRecovery, justSignedIn, clearJustSignedIn, setProfile, reloadProfile, signIn, signOut, signOutForInactivity],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
