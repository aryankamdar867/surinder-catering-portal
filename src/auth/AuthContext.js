import { createContext, useContext } from 'react'

export const AuthContext = createContext(null)

/**
 * Current auth state:
 *   loading      – true until the session (and profile, if signed in) is known
 *   user         – Supabase auth user or null
 *   profile      – row from public.profiles or null
 *   profileError – error loading the profile, if any
 *   isAdmin      – active admin (UI only; the database enforces access)
 *   isSalesperson – active salesperson (UI only; RLS limits them to assigned records)
 *   isDeactivated – a staff account an admin has deactivated (the database refuses everything)
 *   justSignedIn – true from a successful sign-in on the login form until clearJustSignedIn()
 *                  (not after a page reload); opens the notification panel
 *   isRecovery   – user arrived via a password-reset link
 *   signOutForInactivity – ends this browser's session after the staff inactivity limit
 */
export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>')
  return context
}
