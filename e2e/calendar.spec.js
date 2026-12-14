// Owner's booking calendar, end to end against the live project: events are confirmed through
// the three real paths (customer accepts; salesperson marks Final; owner marks Final) with the
// real database functions, then checked in the browser: placement by function date, several
// events on one date, an event with several functions, unconfirmed events hidden, a date
// change, a cancellation, month navigation, Today, the detail views, phone layout and access.
// Everything created is tagged cal-e2e (or belongs to the E2E customer) and removed afterwards.
import { BASE_URL } from '../playwright.config.js'
import { ACCOUNTS, AUTH_STORAGE_KEY, adminDb, createSession, userDb } from './support/env.js'
import { authFile, expect, horizontalOverflow, sessionOf, test } from './support/fixtures.js'
import { monthKey, monthLabel, monthOf, shiftMonth } from '../src/utils/calendar.js'

const TAG = 'cal-e2e'
const VENUE = '[CAL-E2E] Garden Lawn'
const SALES_EMAIL = `${TAG}-sales@example.com`
const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
const thisMonth = monthOf(todayIso)
const target = shiftMonth(thisMonth, 3) // a future month, three "Next" clicks away
const on = (day) => `${monthKey(target)}-${String(day).padStart(2, '0')}`
const D = { shared: on(10), second: on(11), moved: on(24), accountMoved: on(25) }
const ids = {}

const must = async (promise, what) => {
  const { data, error } = await promise
  if (error) throw new Error(`${what}: ${error.message}`)
  return data
}

async function cleanup() {
  const { data: custs } = await adminDb.from('customers').select('id').like('email', `${TAG}-%@example.com`)
  const { data: tagged } = await adminDb.from('event_details').select('enquiry_id').eq('venue_name', VENUE)
  const custIds = (custs ?? []).map((c) => c.id)
  const { data: byCustomer } = custIds.length ? await adminDb.from('enquiries').select('id').in('customer_ref', custIds) : { data: [] }
  const enqIds = [...new Set([...(tagged ?? []).map((t) => t.enquiry_id), ...(byCustomer ?? []).map((e) => e.id)])]
  if (enqIds.length) {
    await must(adminDb.from('advance_payments').delete().in('enquiry_id', enqIds), 'delete payments')
    await must(adminDb.from('quotations').delete().in('enquiry_id', enqIds), 'delete quotations')
    await must(adminDb.from('enquiries').delete().in('id', enqIds), 'delete events')
  }
  if (custIds.length) await must(adminDb.from('customers').delete().in('id', custIds), 'delete customers')
  const { data: p } = await adminDb.from('profiles').select('id').eq('email', SALES_EMAIL).maybeSingle()
  if (p) await adminDb.auth.admin.deleteUser(p.id)
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  test.setTimeout(120_000)
  await cleanup()
  const owner = userDb(sessionOf('admin'))
  const customer = userDb(sessionOf('customer'))

  // Salesperson account.
  const { data: created, error } = await adminDb.auth.admin.createUser({ email: SALES_EMAIL, email_confirm: true, user_metadata: { full_name: 'CAL E2E Sales' } })
  if (error) throw error
  ids.sales = created.user.id
  await must(adminDb.from('profiles').update({ role: 'salesperson' }).eq('id', ids.sales), 'make salesperson')
  const sales = userDb(await createSession(SALES_EMAIL))

  // Basic package and one of its veg starters (as tests/live/upgrade.live.test.js).
  const cat = await must(owner.rpc('get_public_catalogue'), 'catalogue')
  const basic = cat.packages.find((p) => p.code === 'basic')
  const starters = basic.courses.find((c) => c.label === 'Starters')
  const dish = cat.dishes.find((d) => starters.category_ids.includes(d.category_id) && d.dietary_labels.includes('vegetarian')).id
  const fn = (name, date, time, guests) => ({ name, function_date: date, function_time: time, guest_count: guests, food_preference: 'veg', package_id: basic.id, dishes: [dish], addons: [] })
  const staffEvent = (who, key, name, functions, extra = {}) => must(who.rpc('staff_save_event', { p_enquiry_id: null, p_payload: {
    source: 'phone', customer: { full_name: name, phone: '+91 90000 55555', email: `${TAG}-${key}@example.com` },
    event: { event_type: 'wedding', venue_name: VENUE, venue_address: '12 Test Road, Pune' }, functions, ...extra,
  } }), `create ${key}`)
  const sendApproved = async (enquiryId) => {
    const q = await must(owner.rpc('create_quotation', { p_enquiry_id: enquiryId }), 'create quotation')
    await must(owner.rpc('save_package_quotation', { p_quotation_id: q, p_payload: { valid_until: on(1) } }), 'validity')
    await must(owner.rpc('send_quotation', { p_quotation_id: q }), 'send quotation')
    return q
  }

  // 1. Customer confirms: an account enquiry (no functions → placed on its event date).
  const enquiry = await must(customer.rpc('submit_enquiry', { payload: {
    event: { event_type: 'wedding', event_date: D.shared, event_time: '19:30', venue_name: VENUE, guest_count: 250, service_type: 'buffet' },
    contact: { contact_name: 'CAL Account Customer', contact_phone: ACCOUNTS.customer.phone, contact_email: ACCOUNTS.customer.email },
    dishes: [],
  } }), 'customer enquiry')
  ids.account = enquiry.id
  const qa = await must(owner.rpc('create_quotation', { p_enquiry_id: enquiry.id }), 'account quotation')
  await must(owner.rpc('save_quotation_draft', { p_quotation_id: qa, p_draft: { pricing_mode: 'per_person', guest_count: 250, per_person_rate: 800, gst_rate: 0, discount_type: 'none', valid_until: on(1), items: [{ dish_name: 'CAL Thali', pricing_unit: 'per_person', quantity: 250 }] } }), 'account draft')
  await must(owner.rpc('send_quotation', { p_quotation_id: qa }), 'send account quotation')
  const sent = await must(customer.from('quotations').select('current_version_id').eq('id', qa).single(), 'read sent')
  await must(customer.rpc('respond_to_quotation', { p_quotation_id: qa, p_version_id: sent.current_version_id, p_decision: 'accept' }), 'customer accepts')

  // 2. Salesperson marks Final: two functions on two dates.
  ids.salesEvent = await staffEvent(owner, 'sales', 'CAL Sales Customer', [fn('CAL Mehendi', D.shared, '18:00', 120), fn('CAL Wedding', D.second, null, 300)], { assigned_to: ids.sales })
  const qs = await must(sales.rpc('create_quotation', { p_enquiry_id: ids.salesEvent }), 'sales quotation')
  await must(sales.rpc('submit_quotation_for_approval', { p_quotation_id: qs }), 'submit for approval')
  await must(owner.rpc('save_package_quotation', { p_quotation_id: qs, p_payload: { valid_until: on(1) } }), 'validity')
  await must(owner.rpc('send_quotation', { p_quotation_id: qs }), 'approve & send')
  await must(sales.rpc('mark_event_final', { p_enquiry_id: ids.salesEvent, p_note: 'CAL e2e' }), 'salesperson marks Final')

  // 3. Owner marks Final, with an advance payment.
  ids.adminEvent = await staffEvent(owner, 'admin', 'CAL Admin Customer', [fn('CAL Admin Lunch', D.shared, '12:30', 80)])
  await sendApproved(ids.adminEvent)
  await must(owner.rpc('mark_event_final', { p_enquiry_id: ids.adminEvent }), 'owner marks Final')
  await must(owner.rpc('record_advance_payment', { p_enquiry_id: ids.adminEvent, p_amount: '10000', p_paid_on: todayIso, p_method: 'upi', p_reference: 'CAL-E2E' }), 'advance')

  // Not confirmed: quoted (sent, awaiting the customer) and under review (no quotation).
  ids.quoted = await staffEvent(owner, 'quoted', 'CAL Quoted Customer', [fn('CAL Quoted Dinner', D.shared, '20:00', 60)])
  await sendApproved(ids.quoted)
  ids.review = await staffEvent(owner, 'review', 'CAL Review Customer', [fn('CAL Review Dinner', D.shared, null, 60)])

  const statuses = await must(adminDb.from('enquiries').select('id, status').in('id', [ids.account, ids.salesEvent, ids.adminEvent, ids.quoted, ids.review]), 'statuses')
  const s = Object.fromEntries(statuses.map((x) => [x.id, x.status]))
  expect([s[ids.account], s[ids.salesEvent], s[ids.adminEvent], s[ids.quoted], s[ids.review]]).toEqual(['confirmed', 'confirmed', 'confirmed', 'quoted', 'under_review'])
})

test.afterAll(cleanup)

const day = (page, date) => page.locator(`[data-date="${date}"]`)

async function openTargetMonth(page) {
  await page.goto('/admin/calendar')
  await expect(page.getByRole('heading', { name: monthLabel(thisMonth), exact: true })).toBeVisible()
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.getByRole('heading', { name: monthLabel(target), exact: true })).toBeVisible()
  await expect(page.getByTestId('month-summary')).not.toContainText('…')
  await expect(day(page, D.shared)).toContainText('CAL Mehendi')
}

test.describe('owner', () => {
  test.use({ storageState: authFile('admin') })

  test('sidebar shows Calendar instead of Audit log; the old address redirects', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/admin')
    const nav = page.getByRole('navigation', { name: 'Owner portal' })
    await expect(nav.getByRole('link', { name: 'Calendar' })).toHaveAttribute('href', '/admin/calendar')
    await expect(nav.getByRole('link', { name: 'Audit log' })).toHaveCount(0)
    await page.goto('/admin/audit')
    await expect(page).toHaveURL(/\/admin\/calendar$/)
    await expect(page.getByRole('heading', { name: 'Calendar', level: 1 })).toBeVisible()
  })

  test('all three confirmation paths appear on their dates; unconfirmed events do not', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await openTargetMonth(page)
    await expect(page).toHaveURL(new RegExp(`month=${monthKey(target)}$`))
    const shared = day(page, D.shared)
    await expect(shared).toContainText('CAL Admin Lunch') // owner marked Final
    await expect(shared).toContainText('CAL Mehendi') // salesperson marked Final
    await expect(shared).toContainText('CAL Account Customer') // customer accepted (event date, no functions)
    await expect(shared).not.toContainText('CAL Quoted')
    await expect(shared).not.toContainText('CAL Review')
    // The salesperson's event has a second function on another date.
    await expect(day(page, D.second)).toContainText('CAL Wedding')
    // Same day: sorted by time (12:30, 18:00, 19:30).
    const names = await shared.getByRole('button').filter({ hasText: 'CAL' }).allInnerTexts()
    expect(names.map((n) => n.split('\n')[0])).toEqual(['12:30pm CAL Admin Lunch', '6:00pm CAL Mehendi', '7:30pm Wedding'])

    // Clicking the date lists every confirmed event on it.
    await shared.getByRole('button', { name: new RegExp(`, \\d+ events$`) }).click()
    const list = page.getByRole('dialog')
    await expect(list.getByRole('heading', { level: 2 })).toContainText(String(Number(D.shared.slice(8))))
    for (const t of ['CAL Admin Lunch', 'CAL Mehendi', 'CAL Account Customer']) await expect(list).toContainText(t)
    await expect(list).not.toContainText('CAL Quoted')
    // … and an event from that list opens its details.
    await list.getByRole('button', { name: /CAL Mehendi/ }).click()
    const details = page.getByRole('dialog', { name: 'CAL Mehendi' })
    await expect(details).toContainText('Final')
    await expect(details).toContainText('CAL Sales Customer')
    await expect(details).toContainText('+91 90000 55555')
    await expect(details).toContainText(`${TAG}-sales@example.com`)
    await expect(details).toContainText('CAL E2E Sales')
    await expect(details).toContainText(VENUE)
    await expect(details).toContainText('12 Test Road, Pune')
    await expect(details).toContainText('120 guests')
    await expect(details).toContainText('Basic package')
    await expect(details.getByRole('list', { name: 'Functions' })).toContainText('CAL Wedding') // both functions
    await expect(details.getByRole('link', { name: /^SCQ-\d{4}-\d+ · v\d+$/ })).toBeVisible()
    await expect(details).toContainText('Outstanding')
    await details.getByRole('button', { name: 'Close' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()

    // Owner's event: payment summary.
    await day(page, D.shared).getByRole('button', { name: /CAL Admin Lunch/ }).click()
    const adminDetails = page.getByRole('dialog', { name: 'CAL Admin Lunch' })
    await expect(adminDetails).toContainText('Not assigned')
    await expect(adminDetails).toContainText('₹10,000.00 (1 payment)')
    await expect(adminDetails.getByRole('link', { name: 'Open full event' })).toHaveAttribute('href', `/admin/enquiries/${ids.adminEvent}`)
  })

  test('month navigation and Today', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await openTargetMonth(page)
    await page.getByRole('button', { name: 'Previous month' }).click()
    await expect(page.getByRole('heading', { name: monthLabel(shiftMonth(target, -1)), exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Today' }).click()
    await expect(page.getByRole('heading', { name: monthLabel(thisMonth), exact: true })).toBeVisible()
    await expect(page.locator('[aria-current="date"]')).toHaveText(String(Number(todayIso.slice(8))))
    await expect(page.getByRole('button', { name: 'Today' })).toBeDisabled()
    // Weekday headings, Monday first.
    for (const w of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) await expect(page.getByText(w, { exact: true })).toBeVisible()
    // A bookmarked month opens directly.
    await page.goto(`/admin/calendar?month=${monthKey(target)}`)
    await expect(page.getByRole('heading', { name: monthLabel(target), exact: true })).toBeVisible()
  })

  test('a date change moves the event; a cancellation removes it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    // Change dates in the booking records themselves (function date; event date for the
    // account event without functions). Nothing on the calendar is edited.
    await must(adminDb.from('event_functions').update({ function_date: D.moved }).eq('enquiry_id', ids.salesEvent).eq('name', 'CAL Wedding'), 'move function')
    await must(adminDb.from('event_details').update({ event_date: D.accountMoved }).eq('enquiry_id', ids.account), 'move account event')
    await must(userDb(sessionOf('admin')).rpc('set_enquiry_status', { p_enquiry_id: ids.adminEvent, p_status: 'cancelled' }), 'owner cancels')

    await openTargetMonth(page)
    await expect(day(page, D.moved)).toContainText('CAL Wedding')
    await expect(day(page, D.second)).not.toContainText('CAL Wedding')
    await expect(day(page, D.accountMoved)).toContainText('CAL Account Customer')
    await expect(day(page, D.shared)).not.toContainText('CAL Account Customer')
    await expect(day(page, D.shared)).not.toContainText('CAL Admin Lunch') // cancelled
    await expect(day(page, D.shared)).toContainText('CAL Mehendi') // the other function did not move
  })

  test('phone layout: counts in the grid, names in the list, no sideways scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openTargetMonth(page)
    const list = page.getByRole('region', { name: `Events in ${monthLabel(target)}` })
    await expect(list).toContainText('CAL Mehendi')
    await expect(list).toContainText('CAL Wedding')
    await expect(day(page, D.shared)).toContainText(/\d/)
    expect(await horizontalOverflow(page)).toBeNull()
    await list.getByRole('button', { name: /CAL Mehendi/ }).click()
    await expect(page.getByRole('dialog', { name: 'CAL Mehendi' })).toContainText('CAL Sales Customer')
    expect(await horizontalOverflow(page)).toBeNull()
  })
})

test('salesperson and customer cannot open the calendar or read other events', async ({ browser }) => {
  const session = await createSession(SALES_EMAIL)
  const context = await browser.newContext({ storageState: { cookies: [], origins: [{ origin: BASE_URL, localStorage: [{ name: AUTH_STORAGE_KEY, value: JSON.stringify(session) }] }] } })
  const page = await context.newPage()
  await page.goto('/admin/calendar')
  await expect(page.getByRole('heading', { name: 'Owner access only' })).toBeVisible()
  await context.close()

  // The same queries the calendar runs, as the salesperson: only their assigned event.
  const sales = userDb(session)
  const rows = await must(sales.from('event_functions').select('name, enquiry:enquiries!inner(id, status)').in('enquiry.status', ['confirmed', 'completed']).gte('function_date', on(1)).lte('function_date', on(28)), 'sales query')
  expect([...new Set(rows.map((r) => r.enquiry.id))]).toEqual([ids.salesEvent])
  const pay = await must(sales.from('event_payment_summary').select('enquiry_id').eq('enquiry_id', ids.adminEvent), 'sales payments')
  expect(pay).toEqual([])

  const customer = await browser.newContext({ storageState: authFile('customer') })
  const cpage = await customer.newPage()
  await cpage.goto('/admin/calendar')
  await expect(cpage.getByRole('heading', { name: 'Owner access only' })).toBeVisible()
  await expect(cpage.getByText('CAL Mehendi')).toHaveCount(0)
  await customer.close()
})
