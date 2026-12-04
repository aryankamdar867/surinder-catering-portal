import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { authFile, expect, horizontalOverflow, sessionOf, test } from './support/fixtures.js'
import { ACCOUNTS, E2E_TAG, adminDb, userDb } from './support/env.js'

// Customer & Event Master: every customer and every event, checked against the live database's own
// counts. The E2E customer gets three events (open, cancelled, declined; removed by the global
// teardown) and a temporary customer has none (removed below). The pages only ever read.

test.describe.configure({ mode: 'serial' })

const isoInIndia = (days) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + days * 86_400_000))
const EMPTY = { email: `e2e.noevents.${Date.now()}@example.com`, name: 'E2E No Events' }
const shared = { events: [] }

async function count(table, filter = (q) => q) {
  const { count: n, error } = await filter(adminDb.from(table).select('id', { count: 'exact', head: true }))
  if (error) throw error
  return n
}

/** Expected rows, from the database itself. */
async function expected() {
  const { data: profiles } = await adminDb.from('profiles').select('id, role').limit(1000)
  const { data: enquiries } = await adminDb.from('enquiries').select('customer_id').limit(1000)
  const withEvents = new Set(enquiries.map((e) => e.customer_id))
  const people = profiles.filter((p) => p.role === 'customer' || withEvents.has(p.id))
  const without = people.filter((p) => !withEvents.has(p.id)).length
  return { customers: people.length, events: await count('enquiries'), without }
}

function watchWrites(page) {
  const writes = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (url.pathname.startsWith('/rest/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method()) && !url.pathname.endsWith('/rpc/is_admin')) {
      writes.push(`${req.method()} ${url.pathname}`)
    }
  })
  return writes
}

const bodyRows = (page) => page.locator('tbody tr')

test.beforeAll(async () => {
  const { data, error } = await adminDb.auth.admin.createUser({ email: EMPTY.email, email_confirm: true, user_metadata: { full_name: EMPTY.name } })
  if (error) throw error
  shared.emptyId = data.user.id

  const customer = userDb(sessionOf('customer'))
  const owner = userDb(sessionOf('admin'))
  const { data: dishes } = await customer.from('dishes').select('id, name').eq('is_available', true).limit(2)
  shared.dish = dishes[0].name
  for (const [i, status] of [null, 'cancelled', 'declined'].entries()) {
    const sent = await customer.rpc('submit_enquiry', {
      payload: {
        event: { event_type: ['wedding', 'birthday', 'corporate'][i], event_date: isoInIndia(40 + i), venue_name: `${E2E_TAG} Master Hall ${i}`, guest_count: 50 + i, service_type: 'buffet' },
        contact: { contact_name: 'E2E Master', contact_phone: ACCOUNTS.customer.phone, contact_email: ACCOUNTS.customer.email },
        dishes: dishes.map((d) => ({ dish_id: d.id, quantity: 50 })),
      },
    })
    if (sent.error) throw sent.error
    shared.events.push(sent.data)
    if (status) {
      const changed = await owner.rpc('set_enquiry_status', { p_enquiry_id: sent.data.id, p_status: status, p_message: null })
      if (changed.error) throw changed.error
    }
  }
})

test.afterAll(async () => {
  if (shared.emptyId) await adminDb.auth.admin.deleteUser(shared.emptyId)
})

test.describe('as the owner', () => {
  test.use({ storageState: authFile('admin') })

  test('lists every customer and event, whatever the status', async ({ page }) => {
    const writes = watchWrites(page)
    const want = await expected()
    await page.goto('/admin')
    await page.getByRole('link', { name: 'Customer & Event Master' }).locator('visible=true').first().click()
    await expect(page.getByRole('heading', { name: 'Customer & Event Master', level: 1 })).toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: 'Showing' })).toContainText(`of ${want.events + want.without} rows`)
    await expect(page.getByText(`${want.customers} customers · ${want.events} events · ${want.without} without an event`)).toBeVisible()

    const status = page.getByLabel('Status', { exact: true })
    for (const key of ['submitted', 'under_review', 'quoted', 'confirmed', 'completed', 'cancelled', 'declined']) {
      const n = await count('enquiries', (q) => q.eq('status', key))
      await status.selectOption(key)
      await expect(page.getByRole('status').filter({ hasText: n ? 'Showing' : 'No matching' })).toContainText(n ? new RegExp(`of ${n} rows?\\b`) : 'No matching rows')
    }
    await status.selectOption('none')
    await expect(bodyRows(page).filter({ hasText: EMPTY.name })).toContainText('No events yet')
    await page.getByRole('button', { name: 'Clear filters' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Showing' })).toContainText(`of ${want.events + want.without} rows`)
    expect(writes).toEqual([])
  })

  test('search, sorting and opening a record, and back keeps the filters', async ({ page }) => {
    const writes = watchWrites(page)
    await page.goto('/admin/master')
    await page.getByLabel('Search').fill(`${E2E_TAG} master hall`)
    await expect(bodyRows(page)).toHaveCount(3)
    for (const { enquiry_number: number } of shared.events) await expect(bodyRows(page).filter({ hasText: number })).toHaveCount(1)

    await page.getByRole('button', { name: 'Guests' }).click()
    await expect(page.getByRole('columnheader', { name: 'Guests' })).toHaveAttribute('aria-sort', 'ascending')
    await expect(bodyRows(page).first()).toContainText('Master Hall 0')
    await page.getByRole('button', { name: 'Guests' }).click()
    await expect(bodyRows(page).first()).toContainText('Master Hall 2')

    await bodyRows(page).filter({ hasText: 'Master Hall 1' }).getByRole('link', { name: 'Birthday' }).click()
    await expect(page.getByRole('heading', { name: ACCOUNTS.customer.fullName, level: 1 })).toBeVisible()
    for (const { enquiry_number: number } of shared.events) await expect(page.getByText(number)).toBeVisible()
    const opened = page.locator('details[open]')
    await expect(opened).toHaveCount(1)
    await expect(opened).toContainText('Master Hall 1')
    await expect(opened).toContainText('Cancelled')
    await expect(opened).toContainText(shared.dish)
    await expect(opened.getByRole('link', { name: 'Open enquiry' })).toHaveAttribute('href', `/admin/enquiries/${shared.events[1].id}`)

    await page.getByRole('link', { name: 'Customer & Event Master' }).locator('visible=true').last().click()
    await expect(page.getByLabel('Search')).toHaveValue(`${E2E_TAG} master hall`)
    await expect(bodyRows(page)).toHaveCount(3)
    expect(writes).toEqual([])
  })

  test('a customer without events, and an unknown customer', async ({ page }) => {
    await page.goto(`/admin/master/${shared.emptyId}`)
    await expect(page.getByRole('heading', { name: EMPTY.name, level: 1 })).toBeVisible()
    await expect(page.getByText('No events yet')).toBeVisible()
    for (const id of ['00000000-0000-4000-8000-000000000000', 'not-an-id']) {
      await page.goto(`/admin/master/${id}`)
      await expect(page.getByRole('heading', { name: 'Customer not found' })).toBeVisible()
    }
  })

  test('a historical event with a quotation opens in full', async ({ page }) => {
    const { data } = await adminDb.from('enquiries').select('id, customer_id, enquiry_number, quotations!inner(quotation_number)').eq('status', 'completed').limit(1)
    test.skip(!data?.length, 'no completed event with a quotation in the database')
    await page.goto(`/admin/master/${data[0].customer_id}?event=${data[0].id}`)
    const opened = page.locator('details[open]')
    await expect(opened).toContainText('Completed')
    await expect(opened).toContainText(data[0].quotations[0].quotation_number)
    await expect(opened).toContainText('Not recorded')
    await expect(opened).toContainText('Quoted menu')
  })

  test('the Excel file has all records even when the page is filtered', async ({ page }) => {
    const writes = watchWrites(page)
    const want = await expected()
    await page.goto('/admin/master?status=cancelled')
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download all (Excel)' }).click()])
    expect(file.suggestedFilename()).toMatch(/^surinder-caterers-customer-event-master-\d{4}-\d{2}-\d{2}\.xlsx$/)
    const files = unzipSync(new Uint8Array(readFileSync(await file.path())))
    const names = [...strFromU8(files['xl/workbook.xml']).matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1])
    expect(names).toEqual(['Customer Master', 'Event Master', 'Consolidated Customer &amp; Event'])
    const xml = [1, 2, 3].map((n) => strFromU8(files[`xl/worksheets/sheet${n}.xml`]))
    expect(xml.map((x) => x.match(/<row /g).length - 1)).toEqual([want.customers, want.events, want.events + want.without])
    for (const { enquiry_number: number } of shared.events) {
      expect(xml[1].split('<row ').filter((r) => r.includes(number))).toHaveLength(1)
      expect(xml[2].split('<row ').filter((r) => r.includes(number))).toHaveLength(1)
    }
    expect(xml[0]).toContain(EMPTY.email)
    expect(xml[2]).toContain(EMPTY.email)
    expect(writes).toEqual([])
  })

  test('fits a phone', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 915 })
    for (const path of ['/admin/master', `/admin/master/${sessionOf('customer').user.id}?event=${shared.events[0].id}`]) {
      await page.goto(path)
      await expect(page.locator('h1')).toBeVisible()
      expect(await horizontalOverflow(page), path).toBeNull()
    }
  })
})

test.describe('as a customer', () => {
  test.use({ storageState: authFile('customer') })

  test('the pages are refused', async ({ page }) => {
    for (const path of ['/admin/master', `/admin/master/${shared.emptyId}`]) {
      await page.goto(path)
      await expect(page.getByRole('heading', { name: 'Owner access only' })).toBeVisible()
    }
  })

  test("the database hides other customers' records", async () => {
    const db = userDb(sessionOf('customer'))
    expect((await db.from('profiles').select('id').eq('id', shared.emptyId)).data).toEqual([])
    const { data } = await db.from('enquiries').select('customer_id')
    expect(data.every((e) => e.customer_id === sessionOf('customer').user.id)).toBe(true)
  })
})
