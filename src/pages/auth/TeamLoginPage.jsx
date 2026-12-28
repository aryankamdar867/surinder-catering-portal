import { Link } from 'react-router-dom'
import { BadgeCheck, ChevronRight, ShieldCheck } from 'lucide-react'
import AuthHeading from './AuthHeading.jsx'

const CHOICES = [
  { to: '/sales/login', label: 'Sales', text: 'For salespersons: your assigned events and quotations.', icon: BadgeCheck },
  { to: '/admin/login', label: 'Admin', text: 'For the business owners: enquiries, approvals, menus and prices.', icon: ShieldCheck },
]

/** Footer "Team login": pick the Sales or Admin sign-in page. */
export default function TeamLoginPage() {
  return (
    <>
      <AuthHeading title="Team login" description="Choose where you want to sign in." />
      <ul className="space-y-3">
        {CHOICES.map(({ to, label, text, icon: Icon }) => (
          <li key={to}>
            <Link
              to={to}
              className="flex items-center gap-4 rounded-2xl border border-ivory-300 bg-ivory-50 p-4 transition hover:border-maroon-600 hover:bg-maroon-50"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-maroon-50 text-maroon-700">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-ink-900">{label} login</span>
                <span className="block text-sm text-ink-500">{text}</span>
              </span>
              <ChevronRight className="size-5 shrink-0 text-ink-400" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-8 text-center text-sm text-ink-500">
        Not part of the team?{' '}
        <Link to="/login" className="font-semibold text-maroon-700 hover:text-maroon-900">
          Customer login
        </Link>
      </p>
    </>
  )
}
