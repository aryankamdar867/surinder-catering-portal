import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { Mail, MapPin, Menu, Phone, X } from 'lucide-react'
import { useAuth } from '@/auth/AuthContext.js'
import Logo from '@/components/brand/Logo.jsx'
import Button from '@/components/ui/Button.jsx'
import { BUSINESS } from '@/constants/business.js'
import { cn } from '@/utils/cn.js'

const SITE_NAV = [
  { to: '/menu', label: 'Menu' },
  { to: '/packages', label: 'Packages & prices' },
  { to: '/enquire', label: 'Enquire' },
]

const navClass = ({ isActive }) =>
  cn('inline-flex shrink-0 items-center rounded-full px-3 py-1.5 text-sm font-medium transition pointer-coarse:min-h-11', isActive ? 'bg-maroon-800 text-ivory-50 shadow-sm' : 'text-ink-700 hover:bg-maroon-50 hover:text-maroon-800')

const footerLinkClass = 'inline-flex items-center gap-2 py-1.5 text-ivory-200/85 transition hover:text-gold-300 pointer-coarse:min-h-11'
const phones = (BUSINESS.phone ?? '').split(',').map((p) => p.trim()).filter(Boolean)

const menuLinkClass = ({ isActive }) =>
  cn('block rounded-xl px-4 py-3 text-base font-medium transition', isActive ? 'bg-maroon-800 text-ivory-50' : 'text-ink-700 hover:bg-maroon-50 hover:text-maroon-800')

/** Where the team link goes: signed-in Admin/Sales portal, or Team login when signed out. */
function useTeamLink() {
  const { loading, user, isAdmin, isSalesperson } = useAuth()
  if (loading) return null
  if (user && isAdmin) return { to: '/admin', label: 'Admin' }
  if (user && isSalesperson) return { to: '/sales', label: 'Sales' }
  return { to: '/team-login', label: 'Team login' }
}

export default function PublicLayout() {
  const teamLink = useTeamLink()
  const [menuOpen, setMenuOpen] = useState(false)

  // The phone menu closes when a link in it is chosen and with Escape.
  useEffect(() => {
    if (!menuOpen) return undefined
    const onKey = (e) => e.key === 'Escape' && setMenuOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="relative z-30 border-b border-ivory-200 bg-ivory-50/95 shadow-[0_1px_0_rgb(197_164_109/0.25)] backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:h-18 sm:px-6">
          <Logo compact className="min-w-0" />
          <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
            {SITE_NAV.map((n) => <NavLink key={n.to} to={n.to} className={navClass}>{n.label}</NavLink>)}
          </nav>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {teamLink && (
              <Button to={teamLink.to} variant="secondary" size="sm" className="hidden sm:inline-flex" onClick={() => setMenuOpen(false)}>
                {teamLink.label}
              </Button>
            )}
            <Button to="/enquire" size="sm" className="px-3 sm:px-3.5" onClick={() => setMenuOpen(false)}>
              Enquire now
            </Button>
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              className="grid size-9 place-items-center rounded-xl text-maroon-800 hover:bg-maroon-50 pointer-coarse:size-11 md:hidden"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              aria-controls="site-mobile-menu"
            >
              {menuOpen ? <X className="size-5" aria-hidden="true" /> : <Menu className="size-5" aria-hidden="true" />}
            </button>
          </div>
        </div>
        {menuOpen && (
          <nav id="site-mobile-menu" aria-label="Main (mobile)" className="absolute inset-x-0 top-full border-b border-ivory-200 bg-ivory-50 px-3 py-3 shadow-card md:hidden">
            {SITE_NAV.map((n) => <NavLink key={n.to} to={n.to} className={menuLinkClass} onClick={() => setMenuOpen(false)}>{n.label}</NavLink>)}
            {teamLink && <NavLink to={teamLink.to} className={menuLinkClass} onClick={() => setMenuOpen(false)}>{teamLink.label}</NavLink>}
          </nav>
        )}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="border-t-2 border-gold-500/60 bg-maroon-800 text-ivory-100">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-[1.2fr_1fr_1fr]">
          <div>
            <Logo light />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-ivory-200/85">Catering for weddings, celebrations and corporate events.</p>
          </div>
          <div>
            <h2 className="font-sans text-xs font-semibold uppercase tracking-[0.18em] text-gold-300">Contact</h2>
            <ul className="mt-3 space-y-1 text-sm text-ivory-200/85">
              {phones.map((p) => (
                <li key={p}>
                  <a href={`tel:${p.replace(/[^\d+]/g, '')}`} className={footerLinkClass}>
                    <Phone className="size-4 shrink-0" aria-hidden="true" />
                    {p}
                  </a>
                </li>
              ))}
              {BUSINESS.email && (
                <li>
                  <a href={`mailto:${BUSINESS.email}`} className={footerLinkClass}>
                    <Mail className="size-4 shrink-0" aria-hidden="true" />
                    {BUSINESS.email}
                  </a>
                </li>
              )}
              {BUSINESS.address && (
                <li className="flex gap-2 py-1.5">
                  <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <address className="not-italic">{BUSINESS.address}</address>
                </li>
              )}
              {BUSINESS.serviceArea && <li className="py-1.5">Serving {BUSINESS.serviceArea}</li>}
            </ul>
          </div>
          <div>
            <h2 className="font-sans text-xs font-semibold uppercase tracking-[0.18em] text-gold-300">Plan your event</h2>
            <nav aria-label="Footer">
              <ul className="mt-3 space-y-1 text-sm">
                {[['/menu', 'Our menu'], ['/packages', 'Packages & prices'], ['/enquire', 'Send an enquiry']].map(([to, label]) => (
                  <li key={to}><Link to={to} className={footerLinkClass}>{label}</Link></li>
                ))}
              </ul>
            </nav>
          </div>
        </div>
        <div className="border-t border-gold-500/20">
          <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-4 text-xs text-ivory-200/85 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p>
              © {new Date().getFullYear()} Surinder Caterers. All rights reserved.
              {BUSINESS.fssaiLicence && <span className="block sm:inline"><span className="hidden sm:inline"> · </span>FSSAI Lic. No. {BUSINESS.fssaiLicence}</span>}
            </p>
            <Link to="/team-login" className={cn(footerLinkClass, 'self-start sm:self-auto')}>Team login</Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
