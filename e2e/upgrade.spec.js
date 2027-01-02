// Upgrade UI, end to end in a real browser against the live project: public site with Team
// login, a real enquiry sent through the browser form (Cloudflare Turnstile TEST widget), the
// new admin pages with real data, and the salesperson portal.
// Everything created here is tagged upg-e2e and removed in afterAll (audit entries remain).
import { BASE_URL } from '../playwright.config.js'
import { AUTH_STORAGE_KEY, adminDb, createSession } from './support/env.js'
import { authFile, expect, horizontalOverflow, test } from './support/fixtures.js'

const TAG = 'upg-e2e'
const SALES_EMAIL = `${TAG}-sales@example.com`
const CUSTOMER_EMAIL = `${TAG}-customer@example.com`
const startedAt = new Date().toISOString()
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)

async function cleanup() {
  const { data: custs } = await adminDb.from('customers').select('id').like('email', `${TAG}-%@example.com`)
  const ids = (custs ?? []).map((c) => c.id)
  if (ids.length) {
    const { data: enqs } = await adminDb.from('enquiries').select('id').in('customer_ref', ids)
    const e = (enqs ?? []).map((x) => x.id)
    if (e.length) {
      await adminDb.from('quotations').delete().in('enquiry_id', e)
      await adminDb.from('enquiries').delete().in('id', e)
    }
    await adminDb.from('customers').delete().in('id', ids)
  }
  await adminDb.from('public_enquiry_attempts').delete().gte('created_at', startedAt)
  const { data: p } = await adminDb.from('profiles').select('id').eq('email', SALES_EMAIL).maybeSingle()
  if (p) await adminDb.auth.admin.deleteUser(p.id)
}

test.describe.configure({ mode: 'serial' })
test.beforeAll(cleanup)
test.afterAll(cleanup)

test.describe('public site', () => {
  test('Team login is in the footer on desktop and phone; packages and menu are public', async ({ page }) => {
    for (const size of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size)
      await page.goto('/')
      const team = page.locator('footer').getByRole('link', { name: 'Team login' })
      await expect(team).toBeVisible()
      await expect(team).toHaveAttribute('href', '/team-login')
      expect(await horizontalOverflow(page)).toBeNull()
    }
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/packages')
    await expect(page.getByRole('heading', { name: 'Choose your package' })).toBeVisible()
    await expect(page.getByText('₹550').first()).toBeVisible()
    await page.getByText('Non-Veg', { exact: true }).click()
    await expect(page.getByText('₹1,050').first()).toBeVisible()
    await page.goto('/menu')
    await expect(page.getByRole('heading', { name: /dishes to choose from/ })).toBeVisible()
    await page.locator('footer').getByRole('link', { name: 'Team login' }).click()
    await page.getByRole('link', { name: /Sales login/ }).click()
    await expect(page.getByRole('heading', { name: 'Sales login' })).toBeVisible()
  })

  test('a visitor sends a two-function enquiry without an account', async ({ page }) => {
    await page.goto('/enquire')
    await expect(page.getByRole('heading', { name: 'Send an enquiry' })).toBeVisible()
    const fnCard = (n) => page.locator('section').filter({ has: page.getByRole('heading', { name: new RegExp(`^Function ${n}`), level: 3 }) }).last()
    // Step 1: event, then Function 1 (Mehendi, Veg, 40 guests → billed at the 50 minimum) and Function 2.
    await page.getByLabel('Event type').selectOption('wedding')
    await page.getByLabel('Event location').fill('[UPG-E2E] Test lawn')
    await fnCard(1).getByLabel('Function name').fill('Mehendi')
    await fnCard(1).getByLabel('Date').fill(inDays(70))
    await fnCard(1).getByLabel('Guests').fill('40')
    await expect(fnCard(1).getByText("Minimum 50 guests. We'll bill for 50.")).toBeVisible()
    await page.getByRole('button', { name: 'Add another function' }).click()
    await fnCard(2).getByLabel('Function name').fill('Wedding')
    await fnCard(2).getByLabel('Guests').fill('150')
    await page.getByRole('button', { name: 'Continue' }).click()
    // Step 2: Basic for Function 1, Custom for Function 2 → price confirmed in the quotation.
    await fnCard(1).getByText('Basic', { exact: true }).click()
    await expect(fnCard(1).getByText('Estimate ₹27,500')).toBeVisible()
    await fnCard(2).getByText('Custom', { exact: true }).click()
    await expect(page.getByText('We’ll confirm this price in your quotation').first()).toBeVisible()
    await page.getByRole('button', { name: 'Continue' }).click()
    // Step 3: add-ons are optional.
    await page.getByRole('button', { name: 'Continue' }).click()
    // Step 4: contact.
    await page.getByLabel('Your name').fill('UPG E2E Customer')
    await page.getByLabel('Phone').fill('+91 90000 66666')
    await page.getByLabel('Email').fill(CUSTOMER_EMAIL)
    // Turnstile test widget passes by itself; wait for its token, then send.
    await page.waitForFunction(() => document.querySelector('[name="cf-turnstile-response"]')?.value, null, { timeout: 30_000 })
    await page.getByRole('button', { name: 'Send enquiry' }).click()
    await expect(page.getByRole('heading', { name: /Your enquiry has been sent/ })).toBeVisible({ timeout: 20_000 })
    const { data } = await adminDb.from('enquiries').select('id, source, status, functions:event_functions(name)').eq('contact_email', CUSTOMER_EMAIL).single()
    expect([data.source, data.status, data.functions.length]).toEqual(['public', 'submitted', 2])
  })
})

test.describe('admin', () => {
  test.use({ storageState: authFile('admin') })

  test('new admin pages work with real data', async ({ page }) => {
    await page.goto('/admin/approvals')
    await expect(page.getByRole('heading', { name: 'Approvals & pipeline' })).toBeVisible()
    await page.getByRole('button', { name: /New enquiries \(\d+\)/ }).click()
    await expect(page.getByText('UPG E2E Customer')).toBeVisible()

    await page.goto('/admin/packages')
    await expect(page.getByRole('heading', { name: 'Packages & prices' })).toBeVisible()
    await expect(page.getByLabel('Medium Veg Standard rate')).toHaveValue('800')
    await expect(page.getByLabel('Medium Mixed (Veg + Non-Veg) Standard rate')).toHaveValue('')

    await page.goto('/admin/addons')
    await expect(page.getByText('Kulhad Chai Bar')).toBeVisible()

    await page.goto('/admin/events')
    await expect(page.getByRole('heading', { name: 'All events' })).toBeVisible()
    await page.getByLabel('Search').fill('UPG E2E')
    await expect(page.getByRole('row').filter({ hasText: 'UPG E2E Customer' })).toHaveCount(1)
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export Excel' }).click()
    expect((await download).suggestedFilename()).toMatch(/^surinder-events-.*\.xlsx$/)
  })

  test('admin opens the website enquiry, sees its functions and assigns a salesperson', async ({ page }) => {
    const { data: p } = await adminDb.auth.admin.createUser({ email: SALES_EMAIL, email_confirm: true, user_metadata: { full_name: 'UPG E2E Sales' } })
    await adminDb.from('profiles').update({ role: 'salesperson' }).eq('id', p.user.id)
    const { data: e } = await adminDb.from('enquiries').select('id').eq('contact_email', CUSTOMER_EMAIL).single()
    await page.goto(`/admin/enquiries/${e.id}`)
    await expect(page.getByRole('heading', { name: 'Functions (2)' })).toBeVisible()
    await expect(page.getByText('Website', { exact: true }).first()).toBeVisible()
    await page.getByLabel('Assign to').selectOption({ label: 'UPG E2E Sales' })
    await page.getByRole('button', { name: 'Assign', exact: true }).click()
    await expect(page.getByText('Enquiry assigned.')).toBeVisible()
  })
})

test.describe('salesperson', () => {
  test('salesperson sees the assigned event and prepares a tentative quotation', async ({ browser }) => {
    const session = await createSession(SALES_EMAIL)
    const context = await browser.newContext({ storageState: { cookies: [], origins: [{ origin: BASE_URL, localStorage: [{ name: AUTH_STORAGE_KEY, value: JSON.stringify(session) }] }] } })
    const page = await context.newPage()
    await page.goto('/sales')
    await expect(page.getByRole('heading', { name: /Hello, UPG/ })).toBeVisible()
    await page.getByText('UPG E2E Customer').click()
    await expect(page.getByRole('heading', { name: 'Functions (2)' })).toBeVisible()
    await page.getByRole('button', { name: 'Prepare tentative quotation' }).click()
    await expect(page.getByText('TENTATIVE QUOTATION – SUBJECT TO ADMIN APPROVAL')).toBeVisible()
    await expect(page.getByText('Pending admin pricing').first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Submit for approval' })).toBeVisible()
    // A salesperson never sees Admin.
    await page.goto('/admin/packages')
    await expect(page.getByRole('heading', { name: 'Admin access only' })).toBeVisible()
    await context.close()
  })
})
