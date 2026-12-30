import { randomBytes } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test } from './support/fixtures.js'
import { AUTH_STORAGE_KEY, SUPABASE_URL, adminDb, createSession } from './support/env.js'
import { loadEnv } from 'vite'

// Staff session security (src/auth/sessionStore.js, IdleSessionGuard.jsx) in a real browser:
// sessions live in sessionStorage only, survive refreshes and in-app navigation, are shared by
// open portal tabs, end when the last tab closes (including Chrome's session restore) and end
// after 15 minutes of inactivity with a one-minute warning.
//
// Admin is tested with a fresh session of the shared test admin (never signed out "globally",
// which would end the other specs' session); Sales with a temporary salesperson that signs in
// with a password through the real form and is deleted afterwards.

const SALES_EMAIL = 'session-e2e-sales@example.com'
const SALES_PASSWORD = `E2e-${randomBytes(12).toString('hex')}`
const PUBLISHABLE_KEY = loadEnv('production', process.cwd(), '').VITE_SUPABASE_PUBLISHABLE_KEY
const MINUTE = 60_000

let salesUserId = null

async function removeSales() {
  const { data } = await adminDb.from('profiles').select('id').eq('email', SALES_EMAIL).maybeSingle()
  if (data) await adminDb.auth.admin.deleteUser(data.id)
}

test.beforeAll(async () => {
  await removeSales()
  const { data, error } = await adminDb.auth.admin.createUser({
    email: SALES_EMAIL, password: SALES_PASSWORD, email_confirm: true, user_metadata: { full_name: 'Session E2E Sales' },
  })
  if (error) throw error
  salesUserId = data.user.id
  const { error: roleError } = await adminDb.from('profiles').update({ role: 'salesperson' }).eq('id', salesUserId)
  if (roleError) throw roleError
})
test.afterAll(removeSales)

/** What this tab holds: the session in sessionStorage / localStorage and the session markers. */
const storageOf = (page) =>
  page.evaluate((key) => ({
    tab: sessionStorage.getItem(key),
    device: localStorage.getItem(key),
    deviceKeys: Object.keys(localStorage).filter((k) => k.includes('auth-token') && !k.includes('code-verifier')),
    snapshot: Object.fromEntries(Object.keys(sessionStorage).map((k) => [k, sessionStorage.getItem(k)])),
  }), AUTH_STORAGE_KEY)

/** Puts a session (and its markers) into this one tab before the app loads, once. */
async function seedTab(page, entries) {
  await page.addInitScript((items) => {
    if (sessionStorage.getItem('e2e-seeded')) return
    sessionStorage.setItem('e2e-seeded', '1')
    for (const [k, v] of Object.entries(items)) sessionStorage.setItem(k, v)
  }, entries)
}

const freshAdminTab = async (page) =>
  seedTab(page, { [AUTH_STORAGE_KEY]: JSON.stringify(await createSession('surinder-test-admin@example.com')), 'sc-session:alive': String(Date.now()) })

async function salesSignIn(page) {
  await page.goto('/sales/login')
  await page.getByLabel('Email').fill(SALES_EMAIL)
  await page.getByLabel('Password', { exact: true }).fill(SALES_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Hello, Session' })).toBeVisible()
  // The notification panel opens after a sign-in; close it.
  await page.keyboard.press('Escape')
}

const refreshTokenWorks = async (refreshToken) => {
  const client = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error } = await client.auth.refreshSession({ refresh_token: refreshToken })
  return !error
}

test.describe('Sales portal', () => {
  test('password sign-in keeps the session in the tab only; navigation and refresh keep it', async ({ page }) => {
    await salesSignIn(page)
    const stored = await storageOf(page)
    expect(stored.tab).toContain(salesUserId)
    expect(stored.device).toBeNull()
    expect(stored.deviceKeys).toEqual([])

    await page.getByRole('link', { name: 'Notifications' }).first().click()
    await expect(page).toHaveURL(/\/sales\/notifications$/)
    await page.reload()
    await expect(page).toHaveURL(/\/sales\/notifications$/)
    await expect(page.getByRole('heading', { name: 'Sales login' })).toHaveCount(0)
    await page.getByRole('link', { name: 'My events' }).first().click()
    await expect(page.getByRole('heading', { name: 'Hello, Session' })).toBeVisible()
    await page.goBack()
    await page.goForward()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Hello, Session' })).toBeVisible()
    expect((await storageOf(page)).device).toBeNull()
  })

  test('closing the only tab ends the session: a new tab must sign in again', async ({ context }) => {
    const page = await context.newPage()
    await salesSignIn(page)
    await page.close()
    const reopened = await context.newPage()
    await reopened.goto('/sales')
    await expect(reopened).toHaveURL(/\/sales\/login\?redirect=/)
    await expect(reopened.getByRole('heading', { name: 'Sales login' })).toBeVisible()
  })

  test('a tab restored by the browser after closing needs a fresh sign-in, and the old session is revoked', async ({ context }) => {
    const page = await context.newPage()
    await salesSignIn(page)
    const { snapshot } = await storageOf(page)
    const { refresh_token: refreshToken } = JSON.parse(snapshot[AUTH_STORAGE_KEY])
    await page.close()

    // Chrome's "Continue where you left off" brings sessionStorage back with the tab.
    const restored = await context.newPage()
    await seedTab(restored, { ...snapshot, 'sc-session:alive': String(Date.now() - 2 * MINUTE) })
    await restored.goto('/sales')
    await expect(restored.getByRole('heading', { name: 'Sales login' })).toBeVisible()
    await expect(restored.getByText('Your previous session ended when the portal was closed.')).toBeVisible()
    expect((await storageOf(restored)).tab).toBeNull()
    await expect.poll(() => refreshTokenWorks(refreshToken), { timeout: 10_000 }).toBe(false)
  })

  test('signing out in one tab signs out every tab', async ({ context }) => {
    const one = await context.newPage()
    await salesSignIn(one)
    const two = await context.newPage()
    await two.goto('/sales/notifications')
    await expect(two).toHaveURL(/\/sales\/notifications$/)
    await two.getByRole('button', { name: 'Sign out' }).first().click()
    await expect(one.getByRole('heading', { name: 'Sales login' })).toBeVisible()
    await one.reload()
    await expect(one.getByRole('heading', { name: 'Sales login' })).toBeVisible()
  })
})

test.describe('Admin portal', () => {
  test('refresh and in-app navigation keep the session; nothing in localStorage', async ({ page }) => {
    await freshAdminTab(page)
    await page.goto('/admin')
    await expect(page.getByRole('heading', { name: /^Hello,/ })).toBeVisible()
    await page.getByRole('link', { name: 'Enquiries' }).first().click()
    await expect(page).toHaveURL(/\/admin\/enquiries$/)
    await page.reload()
    await expect(page).toHaveURL(/\/admin\/enquiries$/)
    await expect(page.getByRole('heading', { name: 'Admin login' })).toHaveCount(0)
    const stored = await storageOf(page)
    expect(stored.tab).not.toBeNull()
    expect(stored.deviceKeys).toEqual([])
  })

  test('a second tab shares the session; it outlives closing the first, but not the last', async ({ context }) => {
    const first = await context.newPage()
    await freshAdminTab(first)
    await first.goto('/admin')
    await expect(first.getByRole('heading', { name: /^Hello,/ })).toBeVisible()

    const second = await context.newPage()
    await second.goto('/admin/calendar')
    await expect(second).toHaveURL(/\/admin\/calendar$/)
    await expect(second.getByRole('heading', { name: 'Admin login' })).toHaveCount(0)

    await first.close()
    await second.reload()
    await expect(second).toHaveURL(/\/admin\/calendar$/)
    await expect(second.getByRole('heading', { name: 'Admin login' })).toHaveCount(0)

    await second.close()
    const third = await context.newPage()
    await third.goto('/admin')
    await expect(third.getByRole('heading', { name: 'Admin login' })).toBeVisible()
  })

  test('a staff session left in localStorage by the old app is not accepted', async ({ page }) => {
    const session = await createSession('surinder-test-admin@example.com')
    await page.addInitScript(([key, value]) => {
      if (!sessionStorage.getItem('e2e-seeded')) localStorage.setItem(key, value)
      sessionStorage.setItem('e2e-seeded', '1')
    }, [AUTH_STORAGE_KEY, JSON.stringify(session)])
    await page.goto('/admin')
    await expect(page.getByRole('heading', { name: 'Admin login' })).toBeVisible()
    expect((await storageOf(page)).deviceKeys).toEqual([])
  })

  test('15 minutes idle: warning a minute before, "Stay signed in" resets, then sign-out', async ({ page }) => {
    await page.clock.install()
    await freshAdminTab(page)
    await page.goto('/admin')
    await expect(page.getByRole('heading', { name: /^Hello,/ })).toBeVisible()
    const warning = page.getByRole('alertdialog', { name: 'Are you still there?' })

    await page.clock.fastForward(13 * MINUTE)
    await expect(warning).toBeHidden()
    await page.clock.fastForward(MINUTE + 2_000)
    await expect(warning).toBeVisible()
    await expect(page.getByTestId('idle-countdown')).toHaveText(/^0:5\d$/)
    // Moving the mouse doesn't dismiss it; the button does.
    await page.mouse.move(200, 200)
    await page.mouse.move(300, 300)
    await expect(warning).toBeVisible()
    await warning.getByRole('button', { name: 'Stay signed in' }).click()
    await expect(warning).toBeHidden()

    await page.clock.fastForward(14 * MINUTE + 2_000)
    await expect(warning).toBeVisible()
    await page.clock.fastForward(MINUTE)
    await expect(page.getByRole('heading', { name: 'Admin login' })).toBeVisible()
    await expect(page.getByText('You were signed out after 15 minutes of inactivity.')).toBeVisible()
    expect((await storageOf(page)).tab).toBeNull()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Admin login' })).toBeVisible()
  })

  test('activity in another tab keeps every tab signed in; idleness everywhere signs all out', async ({ context, page }) => {
    await context.clock.install()
    await freshAdminTab(page)
    await page.goto('/admin')
    await expect(page.getByRole('heading', { name: /^Hello,/ })).toBeVisible()
    const other = await context.newPage()
    await other.goto('/admin/enquiries')
    await expect(other).toHaveURL(/\/admin\/enquiries$/)
    await expect(other.getByRole('button', { name: 'Sign out' }).first()).toBeVisible()

    // Ten minutes in, the user works in the other tab; ten more minutes pass.
    await context.clock.fastForward(10 * MINUTE)
    await other.mouse.move(100, 100)
    await other.mouse.move(150, 160)
    await other.keyboard.press('Shift')
    await context.clock.fastForward(10 * MINUTE)
    await expect(page.getByRole('alertdialog')).toBeHidden()
    await expect(page.getByRole('heading', { name: /^Hello,/ })).toBeVisible()

    await context.clock.fastForward(16 * MINUTE)
    await expect(page.getByRole('heading', { name: 'Admin login' })).toBeVisible()
    await expect(other.getByRole('heading', { name: 'Admin login' })).toBeVisible()
    await expect(other.getByText('You were signed out after 15 minutes of inactivity.')).toBeVisible()
  })
})

test('customers are unaffected: still remembered after the tab closes', async ({ browser }) => {
  const context = await browser.newContext({ storageState: 'e2e/.auth/customer.json' })
  const page = await context.newPage()
  await page.goto('/account')
  await expect(page).toHaveURL(/\/account$/)
  expect((await storageOf(page)).device).not.toBeNull()
  await page.close()
  const later = await context.newPage()
  await later.goto('/account')
  await expect(later).toHaveURL(/\/account$/)
  await expect(later.getByRole('heading', { name: 'Welcome back' })).toHaveCount(0)
  await context.close()
})
