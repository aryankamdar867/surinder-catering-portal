const dateFormatter = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

export function formatDate(value) {
  if (!value) return '—'
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : dateFormatter.format(date)
}

const dateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

export function formatDateTime(value) {
  if (!value) return '—'
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : dateTimeFormatter.format(date)
}

const relativeFormatter = new Intl.RelativeTimeFormat('en-IN', { numeric: 'auto' })
const RELATIVE_STEPS = [
  ['second', 60],
  ['minute', 60],
  ['hour', 24],
  ['day', 7],
]

/** "just now", "5 minutes ago", "yesterday", … then a plain date after a week. */
export function formatRelativeTime(value, now = Date.now()) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  let diff = (date.getTime() - now) / 1000
  if (Math.abs(diff) < 45) return 'just now'
  for (const [unit, size] of RELATIVE_STEPS) {
    if (Math.abs(diff) < size) return relativeFormatter.format(Math.round(diff), unit)
    diff /= size
  }
  return formatDate(date)
}

const currencyFormatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 })

export function formatCurrency(value) {
  const n = Number(value)
  return Number.isFinite(n) ? currencyFormatter.format(n) : '—'
}

const wholeRupeeFormatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })

/** Customer-facing prices: whole rupees without decimals (₹550), otherwise paise (₹550.50). */
export function formatPrice(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  return Number.isInteger(n) ? wholeRupeeFormatter.format(n) : currencyFormatter.format(n)
}

// Course allowances on packages: [singular, plural] by the course label used in the database.
const COURSE_NOUNS = {
  'welcome drinks': ['welcome drink', 'welcome drinks'],
  soups: ['soup', 'soups'],
  starters: ['starter', 'starters'],
  'main course': ['main course', 'main courses'],
  dal: ['dal', 'dals'],
  rice: ['rice', 'rice dishes'],
  breads: ['bread', 'breads'],
  raita: ['raita', 'raitas'],
  salads: ['salad', 'salads'],
  desserts: ['dessert', 'desserts'],
}

/** "1 soup", "2 soups", "1 dessert", "3 main courses". Unknown labels: lower-cased, a plural "s" dropped for 1. */
export function formatCourseCount(count, label) {
  const key = String(label).trim().toLowerCase()
  const [one, many] = COURSE_NOUNS[key] ?? [key.endsWith('s') ? key.slice(0, -1) : key, key]
  return `${count} ${Number(count) === 1 ? one : many}`
}
