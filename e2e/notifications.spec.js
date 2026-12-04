import { authFile, expect, horizontalOverflow, sessionOf, test } from './support/fixtures.js'
import { ACCOUNTS, adminDb, createSession, findUserId, userDb } from './support/env.js'

// The notification panel: opens by itself after signing in on the real login form (customer
// and owner), shows only the signed-in person's notifications, and never marks anything read
// by opening. Runs on desktop and on a phone.
//
// Test notifications are inserted straight into the two test accounts, so no real owner is
// notified. They are deleted afterwards, and the test admin's other notifications are put
// back as they were.

test.describe.configure({ mode: 'serial' })

const TAG = '[E2E] Panel'
const LONG_BODY = `${'The full message is shown without being cut off. '.repeat(8)}End of message.`
const minutesAgo = (n) => new Date(Date.now() - n * 60_000).toISOString()

const ids = {}
let adminUnreadBefore = []

const ok = ({ data, error }) => {
  if (error) throw error
  return data
}

const removeTestRows = async () =>
  ok(await adminDb.from('notifications').delete().in('recipient_id', [ids.customer, ids.admin]).like('title', `${TAG}%`))

const unreadInDb = async (role) =>
  ok(await adminDb.from('notifications').select('title').eq('recipient_id', ids[role]).like('title', `${TAG}%`).is('read_at', null)).length

async function seed() {
  await removeTestRows()
  const row = (role, title, extra) => ({ recipient_id: ids[role], type: 'general', title: `${TAG} ${title}`, body: null, link: null, read_at: null, ...extra })
  const sameMoment = minutesAgo(600) // 22 rows with one timestamp: paging must not skip any
  ok(
    await adminDb.from('notifications').insert([
      row('customer', 'newest', { type: 'quotation_sent', body: LONG_BODY, link: '/account/enquiries', created_at: minutesAgo(1) }),
      row('customer', 'second', { type: 'enquiry_status_changed', created_at: minutesAgo(5) }),
      row('customer', 'already read', { created_at: minutesAgo(10), read_at: minutesAgo(9) }),
      ...Array.from({ length: 22 }, (_, i) => row('customer', `old ${i + 1}.`, { created_at: sameMoment, read_at: minutesAgo(500) })),
      row('admin', 'owner newest', { type: 'enquiry_submitted', body: 'A customer sent an enquiry.', link: '/admin/enquiries', created_at: minutesAgo(1) }),
      row('admin', 'owner second', { created_at: minutesAgo(2) }),
    ]),
  )
}

/** Uses the real login form. The test accounts have no password, so only the token reply is supplied. */
async function signIn(page, role, path) {
  const session = await createSession(ACCOUNTS[role].email)
  await page.route('**/auth/v1/token?grant_type=password', (route) =>
    route.request().method() === 'OPTIONS' ? route.continue() : route.fulfill({ json: session, headers: { 'access-control-allow-origin': '*' } }),
  )
  await page.goto(path)
  await page.getByLabel('Email').fill(ACCOUNTS[role].email)
  await page.getByLabel('Password', { exact: true }).fill('not-checked-here')
  await page.getByRole('button', { name: 'Sign in' }).click()
}

const panelOf = (page) => page.getByRole('dialog', { name: 'Notifications' })
const bellOf = (page) => page.getByRole('button', { name: /^Notifications/ }).locator('visible=true').first()
const card = (panel, title) => panel.getByRole('article').filter({ has: panel.page().getByRole('heading', { name: `${TAG} ${title}`, exact: true }) })

async function expectLargeAndOnScreen(page, panel, isMobile) {
  const box = await panel.boundingBox()
  const { width, height } = page.viewportSize()
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(width + 1)
  expect(box.y + box.height).toBeLessThanOrEqual(height + 1)
  expect(box.width).toBeGreaterThanOrEqual(isMobile ? width - 1 : 800)
  expect(box.height).toBeGreaterThanOrEqual(isMobile ? height - 1 : height * 0.85)
  expect(await horizontalOverflow(page)).toBeNull()
  const inner = await panel.evaluate((d) => [...d.querySelectorAll('*')].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'auto').length)
  expect(inner, 'nothing inside the panel scrolls sideways').toBe(0)
}

test.beforeAll(async () => {
  for (const role of ['customer', 'admin']) ids[role] = (await findUserId(ACCOUNTS[role].email)).id
  // Start empty: specs that ran earlier leave notifications for this test-only customer.
  ok(await adminDb.from('notifications').delete().eq('recipient_id', ids.customer))
  adminUnreadBefore = ok(await adminDb.from('notifications').select('id').eq('recipient_id', ids.admin).is('read_at', null)).map((n) => n.id)
})

test.beforeEach(seed)

test.afterAll(async () => {
  await removeTestRows()
  for (let i = 0; i < adminUnreadBefore.length; i += 100) {
    ok(await adminDb.from('notifications').update({ read_at: null }).in('id', adminUnreadBefore.slice(i, i + 100)))
  }
})

test('customer: the panel opens after sign-in, newest first, and opening marks nothing as read', async ({ page, isMobile }) => {
  await signIn(page, 'customer', '/login')
  const panel = panelOf(page)
  await expect(panel).toBeVisible()
  await expect(page).toHaveURL(/\/account$/)
  await expect(panel.getByText(/Welcome back/)).toBeVisible()
  await expect(panel.getByText('2 unread', { exact: true })).toBeVisible()
  await expectLargeAndOnScreen(page, panel, isMobile)

  const titles = await panel.getByRole('article').getByRole('heading').allTextContents()
  expect(titles.slice(0, 3)).toEqual([`${TAG} newest`, `${TAG} second`, `${TAG} already read`])
  expect(titles.join()).not.toContain('owner')

  const newest = card(panel, 'newest')
  await expect(newest).toHaveAttribute('data-unread', 'true')
  await expect(card(panel, 'already read')).toHaveAttribute('data-unread', 'false')
  await expect(newest.getByText('End of message.')).toBeVisible()
  await expect(newest.locator('time')).toHaveText(/\d{1,2} \w+ \d{4}.*\d{1,2}:\d{2}/)

  // Older pages: every row arrives, including the ones sharing a timestamp.
  await panel.getByRole('button', { name: 'Load older notifications' }).click()
  await expect(panel.getByRole('article')).toHaveCount(25)

  expect(await unreadInDb('customer')).toBe(2)

  await panel.getByRole('button', { name: 'Close notifications' }).click()
  await expect(panel).toBeHidden()
  expect(await unreadInDb('customer')).toBe(2)

  // It is a once-per-sign-in welcome: a reload doesn't bring it back, the bell does.
  await page.reload()
  await expect(bellOf(page)).toHaveAccessibleName('Notifications, 2 unread')
  await expect(panel).toBeHidden()
  await bellOf(page).click()
  await expect(panel).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(bellOf(page)).toBeFocused()
})

test('owner: the panel opens after admin sign-in with owner notifications only', async ({ page, isMobile }) => {
  await signIn(page, 'admin', '/admin/login')
  const panel = panelOf(page)
  await expect(panel).toBeVisible()
  await expect(page).toHaveURL(/\/admin$/)
  await expect(card(panel, 'owner newest')).toBeVisible()
  await expectLargeAndOnScreen(page, panel, isMobile)

  const titles = await panel.getByRole('article').getByRole('heading').allTextContents()
  expect(titles.slice(0, 2)).toEqual([`${TAG} owner newest`, `${TAG} owner second`])
  expect(titles.filter((t) => t.startsWith(TAG))).toHaveLength(2)
  expect(await unreadInDb('admin')).toBe(2)

  // One at a time.
  await card(panel, 'owner second').getByRole('button', { name: /^Mark as read/ }).click()
  await expect(card(panel, 'owner second')).toHaveAttribute('data-unread', 'false')
  await expect(card(panel, 'owner newest')).toHaveAttribute('data-unread', 'true')
  await expect.poll(() => unreadInDb('admin')).toBe(1)

  // The link closes the panel, goes to the page and marks that one as read.
  await card(panel, 'owner newest').getByRole('button', { name: 'View details' }).click()
  await expect(panel).toBeHidden()
  await expect(page).toHaveURL(/\/admin\/enquiries$/)
  await expect.poll(() => unreadInDb('admin')).toBe(0)

  await bellOf(page).click()
  await panel.getByRole('link', { name: 'Notification history' }).click()
  await expect(panel).toBeHidden()
  await expect(page).toHaveURL(/\/admin\/notifications$/)
  await expect(page.getByRole('main').getByRole('heading', { name: `${TAG} owner newest` })).toBeVisible()

  await seed()
  await page.reload()
  await bellOf(page).click()
  await panel.getByRole('button', { name: 'Mark all as read' }).click()
  await expect(panel.getByText("You're all caught up")).toBeVisible()
  await expect.poll(() => unreadInDb('admin')).toBe(0)
})

test.describe('signed-in customer', () => {
  test.use({ storageState: authFile('customer') })

  test('mark all as read, and the unread filter', async ({ page }) => {
    await page.goto('/account')
    await bellOf(page).click()
    const panel = panelOf(page)
    await panel.getByRole('button', { name: /^Unread/ }).click()
    await expect(panel.getByRole('article')).toHaveCount(2)
    await panel.getByRole('button', { name: 'Mark all as read' }).click()
    await expect(panel.getByRole('article')).toHaveCount(0)
    await expect(panel.getByRole('button', { name: 'Mark all as read' })).toBeDisabled()
    await expect.poll(() => unreadInDb('customer')).toBe(0)
    expect(await unreadInDb('admin'), "the owner's notifications are untouched").toBe(2)
  })

  test('a new notification appears live at the top of the open panel', async ({ page }) => {
    await page.goto('/account')
    await bellOf(page).click()
    const panel = panelOf(page)
    await expect(card(panel, 'newest')).toBeVisible()
    await page.waitForTimeout(3000) // let the live feed join
    ok(await adminDb.from('notifications').insert({ recipient_id: ids.customer, type: 'general', title: `${TAG} live` }))
    await expect(panel.getByRole('article').first()).toContainText(`${TAG} live`)
    await expect(panel.getByText('3 unread', { exact: true })).toBeVisible()
  })

  test('mark as unread', async ({ page }) => {
    const db = userDb(sessionOf('customer'))
    const probe = ok(await db.from('notifications').update({ read_at: null }).eq('title', `${TAG} already read`).select('read_at'))
    test.skip(probe[0].read_at !== null, 'needs migration 20261202090000_notifications_mark_unread.sql')
    await seed()

    await page.goto('/account')
    await bellOf(page).click()
    const target = card(panelOf(page), 'already read')
    await target.getByRole('button', { name: /^Mark as unread/ }).click()
    await expect(target).toHaveAttribute('data-unread', 'true')
    await expect.poll(() => unreadInDb('customer')).toBe(3)
    await expect(panelOf(page).getByText('3 unread', { exact: true })).toBeVisible()
  })

  test('a change the database refuses is undone and explained in the panel', async ({ page }) => {
    await page.route('**/rest/v1/notifications?*', (route) =>
      route.request().method() === 'PATCH' ? route.fulfill({ status: 500, json: { message: 'Could not save that.' } }) : route.continue(),
    )
    await page.goto('/account')
    await bellOf(page).click()
    const panel = panelOf(page)
    await card(panel, 'newest').getByRole('button', { name: /^Mark as read/ }).click()
    await expect(panel.getByRole('alert')).toContainText('Could not save that.')
    await expect(card(panel, 'newest')).toHaveAttribute('data-unread', 'true')
  })

  test("the database gives a customer none of the owner's notifications", async () => {
    const db = userDb(sessionOf('customer'))
    const rows = ok(await db.from('notifications').select('recipient_id').limit(1000))
    expect(new Set(rows.map((n) => n.recipient_id))).toEqual(new Set([ids.customer]))
    const changed = ok(await db.from('notifications').update({ read_at: new Date().toISOString() }).eq('recipient_id', ids.admin).select('id'))
    expect(changed).toEqual([])

    const owner = userDb(sessionOf('admin'))
    const ownerRows = ok(await owner.from('notifications').select('recipient_id').limit(1000))
    expect(new Set(ownerRows.map((n) => n.recipient_id))).toEqual(new Set([ids.admin]))
  })
})
