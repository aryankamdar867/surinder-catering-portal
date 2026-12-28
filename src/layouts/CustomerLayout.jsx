import { NavLink, Outlet } from 'react-router-dom'
import { LogOut, ShieldCheck } from 'lucide-react'
import { useAuth } from '@/auth/AuthContext.js'
import { useSignOut } from '@/auth/useSignOut.js'
import Logo from '@/components/brand/Logo.jsx'
import NotificationBell from '@/components/notifications/NotificationBell.jsx'
import NotificationPanel from '@/components/notifications/NotificationPanel.jsx'
import Button from '@/components/ui/Button.jsx'
import { CUSTOMER_NAV } from '@/components/navigation/navigation.js'
import NotificationsProvider from '@/notifications/NotificationsProvider.jsx'
import { cn } from '@/utils/cn.js'

function NavItem({ to, label, icon: Icon, end }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cn(
          'inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition pointer-coarse:min-h-11',
          isActive ? 'bg-maroon-800 text-ivory-50 shadow-sm' : 'text-ink-700 hover:bg-maroon-50 hover:text-maroon-800',
        )
      }
    >
      <Icon className="size-4" aria-hidden="true" />
      {label}
    </NavLink>
  )
}

export default function CustomerLayout() {
  const { profile, isAdmin } = useAuth()
  const { signOut, signingOut } = useSignOut()

  return (
    <NotificationsProvider>
      <div className="flex min-h-dvh flex-col bg-ivory-100">
        <header className="sticky top-0 z-30 border-b border-ivory-200 bg-ivory-50/95 shadow-[0_1px_0_rgb(197_164_109/0.25)] backdrop-blur">
          <div className="mx-auto flex h-18 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
            <Logo />
            <nav aria-label="Account" className="hidden items-center gap-1 md:flex">
              {CUSTOMER_NAV.map((item) => (
                <NavItem key={item.to} {...item} />
              ))}
            </nav>
            <div className="flex items-center gap-2">
              <NotificationBell />
              {isAdmin && (
                <Button to="/admin" variant="secondary" size="sm" className="hidden sm:inline-flex">
                  <ShieldCheck className="size-4" aria-hidden="true" />
                  Admin
                </Button>
              )}
              <span className="hidden max-w-40 truncate text-sm text-ink-500 lg:block">
                {profile.full_name || profile.email}
              </span>
              <Button variant="ghost" size="sm" onClick={signOut} loading={signingOut} aria-label="Sign out">
                {!signingOut && <LogOut className="size-4" aria-hidden="true" />}
                <span className="hidden sm:inline">Sign out</span>
              </Button>
            </div>
          </div>
          <nav aria-label="Account" className="flex gap-1 overflow-x-auto px-4 pb-3 md:hidden">
            {CUSTOMER_NAV.map((item) => (
              <NavItem key={item.to} {...item} />
            ))}
            {isAdmin && <NavItem to="/admin" label="Admin" icon={ShieldCheck} />}
          </nav>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
          <Outlet />
        </main>
      </div>
      <NotificationPanel allPath="/account/notifications" />
    </NotificationsProvider>
  )
}
