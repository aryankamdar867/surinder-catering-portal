import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { authFile, expect, sessionOf, test } from './support/fixtures.js'
import { E2E_TAG, adminDb, userDb } from './support/env.js'

// Owner data export: the real UI downloads real .xlsx files, which must contain every record
// in the live database (row counts are compared with the server's own counts), include
// cancelled enquiries, never write anything, and be unavailable to customers.
// The enquiry created here belongs to the E2E customer and is removed by the global teardown.

test.describe.configure({ mode: 'serial' })

const isoInIndia = (days) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + days * 86_400_000))

/** Opens a downloaded .xlsx: sheet names in order and each sheet's XML. */
function readWorkbook(path) {
  const files = unzipSync(new Uint8Array(readFileSync(path)))
  const workbook = strFromU8(files['xl/workbook.xml'])
  const names = [...workbook.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'))
  const sheets = Object.fromEntries(names.map((name, i) => [name, strFromU8(files[`xl/worksheets/sheet${i + 1}.xml`])]))
  return { names, sheets, rows: (name) => (sheets[name].match(/<row /g) ?? []).length - 1 }
}

async function liveCount(table, filter) {
  let q = adminDb.from(table).select('id', { count: 'exact', head: true })
  if (filter) q = filter(q)
  const { count, error } = await q
  if (error) throw error
  return count
}

async function download(page, buttonName) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: buttonName }).click()])
  expect(file.suggestedFilename()).toMatch(/^surinder-caterers-[a-z-]+-\d{4}-\d{2}-\d{2}\.xlsx$/)
  return { name: file.suggestedFilename(), book: readWorkbook(await file.path()) }
}

/** Records every database API call the page makes, to prove the export only reads. */
function watchDatabaseCalls(page) {
  const calls = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (url.hostname.endsWith('.supabase.co') && url.pathname.startsWith('/rest/')) calls.push(`${req.method()} ${url.pathname}`)
  })
  return calls
}

const shared = {}

test('setup: the customer sends an enquiry and the owner cancels it', async () => {
  const customer = userDb(sessionOf('customer'))
  const { data: dishes, error: dishError } = await customer.from('dishes').select('id').eq('is_available', true).limit(2)
  expect(dishError).toBeNull()
  const { data, error } = await customer.rpc('submit_enquiry', {
    payload: {
      event: { event_type: 'birthday', event_date: isoInIndia(45), venue_name: `${E2E_TAG} Export Check Hall`, guest_count: 40, service_type: 'buffet' },
      contact: { contact_name: 'E2E Export Check', contact_phone: '+91 98765 43210', contact_email: 'e2e.customer@example.com' },
      dishes: dishes.map((d) => ({ dish_id: d.id, quantity: 40 })),
    },
  })
  expect(error).toBeNull()
  shared.enquiry = data // { id, enquiry_number }
  expect(shared.enquiry.enquiry_number).toMatch(/^SCE-/)

  const owner = userDb(sessionOf('admin'))
  const { error: cancelError } = await owner.rpc('set_enquiry_status', { p_enquiry_id: shared.enquiry.id, p_status: 'cancelled', p_message: null })
  expect(cancelError).toBeNull()
})

test.describe('as the owner', () => {
  test.use({ storageState: authFile('admin') })

  test('"Download all data" contains every record in the database, read-only', async ({ page }) => {
    const calls = watchDatabaseCalls(page)
    await page.goto('/admin')
    await page.getByRole('link', { name: 'Data export' }).locator('visible=true').first().click()
    await expect(page).toHaveURL(/\/admin\/export$/)
    await expect(page.getByRole('heading', { name: 'Data export', level: 1 })).toBeVisible()
    await page.waitForLoadState('networkidle')
    calls.length = 0 // only the export's own calls from here on

    const { book } = await download(page, 'Download all data')
    await expect(page.getByText(/^Downloaded surinder-caterers-all-data-/)).toBeVisible()

    expect(book.names).toEqual([
      'Summary', 'Customers', 'Enquiries & Events', 'Selected Dishes', 'Status History', 'Internal Notes',
      'Quotations', 'Quotation Versions', 'Quotation Items', 'Quotation Negotiations', 'Menu Catalogue',
    ])

    // Row counts equal the server's own counts (service role, bypassing RLS): nothing missed,
    // whatever the status, even past the 1,000-row page size.
    const expected = {
      Customers: await liveCount('profiles', (q) => q.eq('role', 'customer')),
      'Enquiries & Events': await liveCount('enquiries'),
      'Selected Dishes': await liveCount('menu_selections'),
      'Status History': await liveCount('enquiry_status_history'),
      'Internal Notes': await liveCount('admin_notes'),
      Quotations: await liveCount('quotations'),
      'Quotation Versions': await liveCount('quotation_versions'),
      'Quotation Items': await liveCount('quotation_items'),
      'Quotation Negotiations': await liveCount('quotation_negotiations'),
      'Menu Catalogue': await liveCount('dishes'),
    }
    const actual = Object.fromEntries(Object.keys(expected).map((name) => [name, book.rows(name)]))
    expect(actual).toEqual(expected)
    expect(actual['Menu Catalogue']).toBe(579)
    console.log('Export row counts (match live database):', JSON.stringify(actual))

    // The cancelled enquiry is there, marked Cancelled, with its dishes.
    const enquiries = book.sheets['Enquiries & Events']
    const row = enquiries.split('<row ').find((r) => r.includes(shared.enquiry.enquiry_number))
    expect(row, 'cancelled enquiry exported').toBeTruthy()
    expect(row).toContain('>Cancelled<')
    expect(row).toContain('Export Check Hall')
    const dishRows = book.sheets['Selected Dishes'].split('<row ').filter((r) => r.includes(shared.enquiry.enquiry_number))
    expect(dishRows).toHaveLength(2)

    // Read-only: GET/HEAD reads (HEAD is the notification bell's unread count), plus the
    // is_admin() check. No inserts, updates or deletes (POST/PATCH/PUT/DELETE).
    expect(calls.length).toBeGreaterThan(0)
    const writes = calls.filter((c) => !/^(GET|HEAD) /.test(c) && c !== 'POST /rest/v1/rpc/is_admin')
    expect(writes, 'the export made a write request').toEqual([])
  })

  test('each separate download has its own sheets', async ({ page }) => {
    await page.goto('/admin/export')
    const cases = [
      ['Download Customers (Excel)', 'customers', ['Customers']],
      ['Download Events & enquiries (Excel)', 'events-and-enquiries', ['Enquiries & Events', 'Selected Dishes', 'Status History', 'Internal Notes']],
      ['Download Quotations (Excel)', 'quotations', ['Quotations', 'Quotation Versions', 'Quotation Items', 'Quotation Negotiations']],
    ]
    for (const [button, file, sheets] of cases) {
      const { name, book } = await download(page, button)
      expect(name).toContain(`surinder-caterers-${file}-`)
      expect(book.names).toEqual(sheets)
      // Buttons are re-enabled once the file is ready.
      await expect(page.getByRole('button', { name: button })).toBeEnabled()
    }
  })

  test('works on a phone: buttons are full width and reachable', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/admin/export')
    const all = page.getByRole('button', { name: 'Download all data' })
    await expect(all).toBeVisible()
    const box = await all.boundingBox()
    expect(box.width, 'primary button spans the card on a phone').toBeGreaterThan(300)
    const { book } = await download(page, 'Download Customers (Excel)')
    expect(book.names).toEqual(['Customers'])
  })
})

test.describe('as a customer', () => {
  test.use({ storageState: authFile('customer') })

  test('the export page is refused and not linked', async ({ page }) => {
    await page.goto('/admin/export')
    await expect(page.getByRole('heading', { name: 'Owner access only' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Download all data' })).toHaveCount(0)
    await page.goto('/account')
    await expect(page.getByRole('link', { name: 'Data export' })).toHaveCount(0)
  })

  test('the database gives a customer only their own rows and no owner status', async () => {
    const session = sessionOf('customer')
    const db = userDb(session)
    const { data: isAdmin } = await db.rpc('is_admin')
    expect(isAdmin).toBe(false) // the export service refuses before fetching anything
    const { data: enquiries } = await db.from('enquiries').select('customer_id')
    expect(enquiries.every((e) => e.customer_id === session.user.id)).toBe(true)
    const { data: profiles } = await db.from('profiles').select('id')
    expect(profiles.map((p) => p.id)).toEqual([session.user.id])
    const { data: versions } = await db.from('quotation_versions').select('status')
    expect((versions ?? []).some((v) => v.status === 'draft')).toBe(false)
  })
})
