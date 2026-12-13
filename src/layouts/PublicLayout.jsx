import { Link, NavLink, Outlet } from 'react-router-dom'
import { BadgeCheck, ShieldCheck, UserRound } from 'lucide-react'
import { useAuth } from '@/auth/AuthContext.js'
import Logo from '@/components/brand/Logo.jsx'
import Button from '@/components/ui/Button.jsx'
import { cn } from '@/utils/cn.js'

const SITE_NAV = [
  { to: '/menu', label: 'Menu' },
  { to: '/packages', label: 'Packages & prices' },
  { to: '/enquire', label: 'Enquire' },
]

const navClass = ({ isActive }) =>
  cn('shrink-0 rounded-full px-3 py-1.5 text-sm font-medium transition', isActive ? 'bg-forest-800 text-ivory-50' : 'text-ink-700 hover:bg-ivory-100 hover:text-forest-800')

function HeaderActions() {
  const { loading, user, isAdmin, isSalesperson } = useAuth()
  if (loading) return null
  if (user) {
    const [to, label] = isAdmin ? ['/admin', 'Owner portal'] : isSalesperson ? ['/sales', 'Sales portal'] : ['/account', 'My account']
    return <Button to={to} size="sm">{label}</Button>
  }
  return (
    <div className="flex items-center gap-1 sm:gap-2">
      <Button to="/sales/login" variant="secondary" size="sm" className="px-2.5 sm:px-3.5">
        <BadgeCheck className="size-4" aria-hidden="true" />
        Staff login
      </Button>
      <Button to="/enquire" size="sm" className="hidden px-3.5 sm:inline-flex">
        Enquire now
      </Button>
    </div>
  )
}

export default function PublicLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-ivory-200/80 bg-ivory-50/90 backdrop-blur">
        <div className="mx-auto flex h-18 max-w-6xl items-center justify-between gap-2 px-3 sm:px-6">
          <Logo compact />
          <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
            {SITE_NAV.map((n) => <NavLink key={n.to} to={n.to} className={navClass}>{n.label}</NavLink>)}
          </nav>
          <HeaderActions />
        </div>
        {/* Phones: the same links in a scrollable row under the header. */}
        <nav aria-label="Main (mobile)" className="flex gap-1 overflow-x-auto px-3 pb-2 md:hidden">
          {SITE_NAV.map((n) => <NavLink key={n.to} to={n.to} className={navClass}>{n.label}</NavLink>)}
        </nav>
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="bg-forest-900 text-ivory-100">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <Logo light />
          <div className="flex flex-col gap-3 sm:items-end">
            <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
              <Link to="/enquire" className="text-ivory-200/80 hover:text-ivory-50">Send an enquiry</Link>
              <Link to="/sales/login" className="inline-flex items-center gap-1.5 text-ivory-200/80 hover:text-ivory-50">
                <BadgeCheck className="size-3.5" aria-hidden="true" />
                Staff login
              </Link>
              <Link to="/login" className="inline-flex items-center gap-1.5 text-ivory-200/80 hover:text-ivory-50">
                <UserRound className="size-3.5" aria-hidden="true" />
                Customer login
              </Link>
              <Link to="/admin/login" className="inline-flex items-center gap-1.5 text-ivory-200/80 hover:text-ivory-50">
                <ShieldCheck className="size-3.5" aria-hidden="true" />
                Admin login
              </Link>
            </nav>
            <p className="text-sm text-ivory-200/70">
              © {new Date().getFullYear()} Surinder Caterers. All rights reserved.
            </p>
          </div>
        </div>
      </footer>
    </div>
  )
}
