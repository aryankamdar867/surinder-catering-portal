import { ArrowRight, CalendarHeart, ChefHat, FileText, Quote } from 'lucide-react'
import { useAuth } from '@/auth/AuthContext.js'
import Button from '@/components/ui/Button.jsx'
import Card, { CardBody } from '@/components/ui/Card.jsx'
import { HERO_IMAGE, TESTIMONIALS } from '@/constants/site.js'
import './HeroKinetic.css'

function HeroActions() {
  const { loading, user, isAdmin, isSalesperson } = useAuth()
  return (
    <div className="mt-9 flex min-h-12 flex-wrap gap-3">
      {!loading &&
        (user && (isAdmin || isSalesperson) ? (
          <Button to={isAdmin ? '/admin' : '/sales'} size="lg">
            {isAdmin ? 'Go to Admin' : 'Go to Sales'}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Button>
        ) : (
          <>
            <Button to="/enquire" size="lg">
              Plan your event
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
            <Button to="/packages" variant="secondary" size="lg">
              Packages &amp; prices
            </Button>
          </>
        ))}
    </div>
  )
}

/** The banner photo, or a kinetic-typography panel until a real photo is supplied (constants/site.js). */
function HeroImage() {
  if (HERO_IMAGE.src) {
    return <img src={HERO_IMAGE.src} alt={HERO_IMAGE.alt} className="aspect-[4/3] w-full rounded-3xl object-cover shadow-card lg:aspect-[4/5]" />
  }
  return (
    <div
      role="img"
      aria-label={`${KINETIC_WORDS.join(' ')} ${KINETIC_TAGLINE}`}
      className="kt-panel relative grid aspect-[4/3] w-full place-items-center overflow-hidden rounded-3xl bg-maroon-800 shadow-card ring-1 ring-gold-500/40 lg:aspect-[4/5]"
    >
      <div aria-hidden="true" className="absolute inset-0 opacity-[0.08] [background-image:radial-gradient(var(--color-gold-300)_1px,transparent_1px)] [background-size:20px_20px]" />
      <div aria-hidden="true" className="absolute -bottom-24 -right-16 size-80 rounded-full bg-gold-500/15 blur-3xl" />
      <div aria-hidden="true" className="absolute inset-4 rounded-[1.25rem] border border-gold-500/25" />
      <div aria-hidden="true" className="relative flex flex-col items-center px-8 text-center">
        <div className="kt-stack font-display text-gold-300">
          {KINETIC_WORDS.map((word, w) => (
            <span key={word} className="kt-word">
              {[...word].map((ch, i) => (
                <span key={i} className="kt-letter" style={{ '--w': w, '--i': i }}>
                  {ch}
                </span>
              ))}
            </span>
          ))}
        </div>
        <span className="kt-rule mt-5 h-px w-24 bg-gradient-to-r from-transparent via-gold-500 to-transparent" />
        <p className="kt-tagline mt-5 font-display italic tracking-wide text-gold-400/90">{KINETIC_TAGLINE}</p>
      </div>
    </div>
  )
}

const KINETIC_WORDS = ['Curated.', 'Crafted.', 'Celebrated.']
const KINETIC_TAGLINE = 'Every occasion, thoughtfully served.'

const pillars = [
  {
    icon: CalendarHeart,
    title: 'Every occasion',
    text: 'Weddings, receptions, engagements, birthdays and corporate events, planned around your guests.',
  },
  {
    icon: ChefHat,
    title: 'Menus built for you',
    text: 'Choose from our live dish catalogue and shape a menu that fits your cuisine, diet and budget.',
  },
  {
    icon: FileText,
    title: 'Clear quotations',
    text: 'Transparent, itemised quotations you can review and respond to from your own account.',
  },
]

/** Hidden until real testimonials are added to constants/site.js. */
function Testimonials() {
  if (TESTIMONIALS.length === 0) return null
  return (
    <section aria-labelledby="testimonials-h" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
      <p className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.22em] text-gold-600">
        <span className="h-px w-6 bg-gold-500" aria-hidden="true" />
        Kind words
      </p>
      <h2 id="testimonials-h" className="mt-2 text-4xl font-semibold text-maroon-800">What our customers say</h2>
      <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {TESTIMONIALS.map((t) => (
          <Card as="figure" key={`${t.name}-${t.quote.slice(0, 20)}`}>
            <CardBody>
              <Quote className="size-6 text-gold-600" aria-hidden="true" />
              <blockquote className="mt-3 leading-relaxed text-ink-700">{t.quote}</blockquote>
              <figcaption className="mt-4 text-sm">
                <span className="font-semibold text-ink-900">{t.name}</span>
                {t.event && <span className="block text-ink-500">{t.event}</span>}
              </figcaption>
            </CardBody>
          </Card>
        ))}
      </div>
    </section>
  )
}

export default function HomePage() {
  return (
    <>
      <section className="relative overflow-hidden">
        <div aria-hidden="true" className="pointer-events-none absolute -top-40 right-[-10%] size-[36rem] rounded-full bg-gold-300/20 blur-3xl" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-2 lg:gap-12">
          <div className="animate-fade-up">
            <p className="flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.28em] text-gold-600">
              <span className="h-px w-8 bg-gold-500" aria-hidden="true" />
              Catering for celebrations
            </p>
            <h1 className="mt-5 max-w-3xl text-5xl font-semibold leading-[1.05] text-maroon-800 sm:text-7xl lg:text-6xl xl:text-7xl">
              Food your guests will remember.
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink-500">
              Plan your event menu, send an enquiry and receive a detailed quotation from Surinder Caterers, all in one place.
            </p>
            <HeroActions />
          </div>
          <HeroImage />
        </div>
      </section>

      <section className="border-t border-ivory-200 bg-ivory-200/40">
        <div className="mx-auto grid max-w-6xl gap-5 px-4 py-16 sm:px-6 md:grid-cols-3">
          {pillars.map(({ icon: Icon, title, text }) => (
            <Card as="article" key={title}>
              <CardBody>
                <span className="grid size-11 place-items-center rounded-xl bg-gold-50 text-gold-600 ring-1 ring-gold-300">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <h2 className="mt-5 text-2xl font-semibold text-maroon-800">{title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-ink-500">{text}</p>
              </CardBody>
            </Card>
          ))}
        </div>
      </section>

      <Testimonials />
    </>
  )
}
