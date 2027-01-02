import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { LogOut, Menu, UserRound, X } from 'lucide-react'
import { useAuth } from '@/auth/AuthContext.js'
import { useSignOut } from '@/auth/useSignOut.js'
import Logo from '@/components/brand/Logo.jsx'
import SectionLeaves from '@/components/brand/SectionLeaves.jsx'
import NotificationBell from '@/components/notifications/NotificationBell.jsx'
import NotificationPanel from '@/components/notifications/NotificationPanel.jsx'
import { ADMIN_NAV } from '@/components/navigation/navigation.js'
import NotificationsProvider from '@/notifications/NotificationsProvider.jsx'
import { cn } from '@/utils/cn.js'

const linkClass = ({ isActive }) =>
  cn(
    'group relative flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition pointer-coarse:min-h-11',
    isActive
      ? 'bg-ivory-50 font-semibold text-maroon-800 shadow-sm shadow-maroon-900/30 [&>svg]:text-gold-600'
      : 'text-ivory-200/85 hover:bg-white/8 hover:text-ivory-50 [&>svg]:text-gold-300/80 hover:[&>svg]:text-gold-300',
  )

function SidebarContent({ onNavigate, showBell = false, nav, label, showProfileLink }) {
  const { profile } = useAuth()
  const { signOut, signingOut } = useSignOut()

  return (
    <div className="flex h-full flex-col">
      <div>
        <div className="flex items-start justify-between gap-2">
          <Logo light />
          {showBell && <NotificationBell tone="dark" />}
        </div>
        <span className="mt-5 inline-flex items-center gap-2 rounded-full border border-gold-500/40 bg-gold-500/10 px-3 py-1 text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-gold-300">
          <span className="size-1.5 rounded-full bg-gold-500" aria-hidden="true" />
          {label}
        </span>
      </div>

      <nav aria-label={label} className="mt-7 flex flex-col gap-0.5">
        {nav.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={linkClass} onClick={onNavigate}>
            <Icon className="size-4" aria-hidden="true" />
            {label}
          </NavLink>
        ))}
      </nav>

      <div className="mt-auto space-y-1 border-t border-gold-500/20 pt-5">
        <p className="truncate px-3.5 pb-2 text-xs text-ivory-200/85">{profile.email}</p>
        {showProfileLink && (
          <NavLink to="/account/profile" className={linkClass} onClick={onNavigate}>
            <UserRound className="size-4" aria-hidden="true" />
            My profile
          </NavLink>
        )}
        <button
          type="button"
          onClick={signOut}
          disabled={signingOut}
          className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium text-ivory-200/85 pointer-coarse:min-h-11 transition hover:bg-white/8 hover:text-ivory-50 disabled:opacity-60 [&>svg]:text-gold-300/80"
        >
          <LogOut className="size-4" aria-hidden="true" />
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
    </div>
  )
}

/**
 * Team layout (sidebar + mobile menu). Admin uses the defaults; Sales
 * passes its own navigation and label (see SalesLayout).
 */
export default function AdminLayout({ nav = ADMIN_NAV, label = 'Admin', showProfileLink = true, notificationsPath = '/admin/notifications' }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const sidebar = { nav, label, showProfileLink }

  return (
    <NotificationsProvider>
      <div className="min-h-dvh bg-ivory-100 lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">
        <aside className="sticky top-0 hidden h-dvh overflow-y-auto border-r border-gold-500/20 bg-maroon-800 p-6 lg:block">
          <SidebarContent showBell {...sidebar} />
        </aside>

        <div className="flex min-h-dvh flex-col">
          <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-gold-500/20 bg-maroon-800 px-4 shadow-sm lg:hidden">
            <Logo light />
            <div className="flex items-center gap-1">
              <NotificationBell tone="dark" />
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                className="grid size-10 place-items-center rounded-xl text-ivory-50 hover:bg-white/10 pointer-coarse:size-11"
                aria-label="Open menu"
                aria-expanded={menuOpen}
                aria-controls="admin-mobile-menu"
              >
                <Menu className="size-5" aria-hidden="true" />
              </button>
            </div>
          </header>

          {menuOpen && (
            <div
              className="fixed inset-0 z-40 lg:hidden"
              id="admin-mobile-menu"
              role="dialog"
              aria-modal="true"
              aria-label="Menu"
            >
              <button
                type="button"
                className="absolute inset-0 bg-maroon-900/50"
                aria-label="Close menu"
                onClick={() => setMenuOpen(false)}
              />
              <div className="relative h-full w-72 max-w-[85vw] overflow-y-auto bg-maroon-800 p-6 shadow-2xl">
                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  className="absolute right-4 top-4 grid size-9 place-items-center rounded-lg text-ivory-50 hover:bg-white/10"
                  aria-label="Close menu"
                >
                  <X className="size-5" aria-hidden="true" />
                </button>
                <SidebarContent onNavigate={() => setMenuOpen(false)} {...sidebar} />
              </div>
            </div>
          )}

          <main className="relative flex-1 px-4 py-8 sm:px-8 sm:py-10 lg:px-12">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              <SectionLeaves />
            </div>
            <div className="relative mx-auto max-w-6xl">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
      <NotificationPanel allPath={notificationsPath} />
    </NotificationsProvider>
  )
}
