import { ArrowRight, CalendarCheck, ClipboardList, HandCoins, ShieldCheck, Tags, UtensilsCrossed } from 'lucide-react'
import { useAuth } from '@/auth/AuthContext.js'
import RecentNotificationsCard from '@/components/notifications/RecentNotificationsCard.jsx'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody } from '@/components/ui/Card.jsx'
import PageHeader from '@/components/ui/PageHeader.jsx'
import { useAsync } from '@/hooks/useAsync.js'
import { listAllEnquiries } from '@/services/adminEnquiryService.js'
import { categories, cuisines, listDishes } from '@/services/catalogueService.js'
import { todayInIndia } from '@/utils/dates.js'
import { openRequest } from '@/utils/negotiation.js'
import { Link } from 'react-router-dom'
import { listEvents } from '@/services/eventService.js'
import { listPaymentSummaries } from '@/services/paymentService.js'
import { QUEUES, queueOf } from '@/utils/eventForm.js'
import { formatCurrency } from '@/utils/format.js'

/** Counts per workflow queue and the outstanding balance, linking to enquiries and events. */
function WorkflowSummary() {
  const { data } = useAsync(async () => {
    const [events, payments] = await Promise.all([listEvents(), listPaymentSummaries()])
    return { events, outstanding: payments.reduce((s, p) => s + Number(p.balance_amount ?? 0), 0) }
  }, [])
  if (!data) return null
  const counts = Object.fromEntries(QUEUES.map(([k]) => [k, data.events.filter((e) => queueOf(e) === k).length]))
  return (
    <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {[['new', '/admin/enquiries'], ['pending', '/admin/enquiries'], ['pricing', '/admin/enquiries'], ['changes', '/admin/enquiries'], ['final', '/admin/events']].map(([k, to]) => (
        <Link key={k} to={to} className="rounded-2xl border border-ivory-200 bg-ivory-50 p-4 shadow-card transition hover:border-maroon-600/50 hover:shadow-card-hover">
          <p className="font-display text-4xl font-semibold leading-none text-maroon-800 lining-nums tabular-nums">{counts[k]}</p>
          <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-ink-500">{QUEUES.find(([q]) => q === k)[1]}</p>
        </Link>
      ))}
      <Link to="/admin/events" className="col-span-2 rounded-2xl border border-ivory-200 bg-ivory-50 p-4 shadow-card transition hover:border-maroon-600/50 hover:shadow-card-hover sm:col-span-3 lg:col-span-5">
        <span className="text-sm text-ink-500">Outstanding balance on approved quotations: </span>
        <span className="font-semibold text-danger-700">{formatCurrency(data.outstanding)}</span>
      </Link>
    </div>
  )
}

async function loadStats() {
  const [dishes, categoryList, cuisineList, enquiries] = await Promise.all([
    listDishes(),
    categories.list(),
    cuisines.list(),
    listAllEnquiries(),
  ])
  const today = todayInIndia()
  const count = (statuses) => enquiries.filter((e) => statuses.includes(e.status)).length
  return {
    newEnquiries: count(['submitted']),
    inReview: count(['under_review']),
    awaiting: count(['quoted']),
    requests: enquiries.filter((e) => e.quotations.some((q) => openRequest(q.negotiations))).length,
    upcoming: enquiries.filter((e) => e.status === 'confirmed' && e.event?.event_date >= today).length,
    dishes: dishes.length,
    available: dishes.filter((d) => d.is_available).length,
    categories: categoryList.length,
    cuisines: cuisineList.length,
  }
}

function StatCard({ icon: Icon, label, value, detail, to, cta }) {
  return (
    <Card>
      <CardBody className="flex h-full flex-col gap-4">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-gold-50 text-gold-600 ring-1 ring-gold-300">
            <Icon className="size-5" aria-hidden="true" />
          </span>
          <p className="text-sm font-medium text-ink-500">{label}</p>
        </div>
        <div>
          <p className="font-display text-5xl font-semibold text-maroon-800 lining-nums tabular-nums">{value}</p>
          {detail && <p className="mt-1 text-sm text-ink-500">{detail}</p>}
        </div>
        <Button to={to} variant="ghost" size="sm" className="-ml-3 mt-auto self-start">
          {cta}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Button>
      </CardBody>
    </Card>
  )
}

export default function AdminDashboardPage() {
  const { profile } = useAuth()
  const firstName = profile.full_name.trim().split(/\s+/)[0] || 'there'
  const { data: stats, error } = useAsync(loadStats)
  const show = (n) => (stats ? n : error ? '—' : '…')

  return (
    <>
      <PageHeader eyebrow="Admin" title={`Hello, ${firstName}`} description="Manage Surinder Caterers." />
      <WorkflowSummary />

      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          icon={ClipboardList}
          label="Enquiries needing action"
          value={show(stats && stats.newEnquiries + stats.inReview)}
          detail={stats && `${stats.newEnquiries} new · ${stats.inReview} in review · ${stats.awaiting} awaiting the customer`}
          to="/admin/enquiries"
          cta="Review enquiries"
        />
        <StatCard
          icon={HandCoins}
          label="Price requests to answer"
          value={show(stats?.requests)}
          detail={stats && 'Customers asking for a better price or changes'}
          to="/admin/enquiries?filter=requests"
          cta="View requests"
        />
        <StatCard
          icon={CalendarCheck}
          label="Upcoming confirmed events"
          value={show(stats?.upcoming)}
          detail={stats && 'Accepted quotations with an event date ahead'}
          to="/admin/enquiries"
          cta="View enquiries"
        />
        <StatCard
          icon={UtensilsCrossed}
          label="Dishes"
          value={show(stats?.dishes)}
          detail={stats && `${stats.available} available to customers`}
          to="/admin/dishes"
          cta="Manage dishes"
        />
        <StatCard
          icon={Tags}
          label="Categories & cuisines"
          value={show(stats && `${stats.categories} / ${stats.cuisines}`)}
          detail={stats && `${stats.categories} categories, ${stats.cuisines} cuisines`}
          to="/admin/catalogue"
          cta="Manage catalogue"
        />
      </div>

      <RecentNotificationsCard allPath="/admin/notifications" className="mt-6" />

      <Card className="mt-6">
        <CardBody className="flex items-center gap-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-maroon-50 text-maroon-700">
            <ShieldCheck className="size-5" aria-hidden="true" />
          </span>
          <p className="text-sm text-ink-500">
            Signed in as <strong className="text-ink-900">{profile.email}</strong> with admin access.
          </p>
        </CardBody>
      </Card>
    </>
  )
}
