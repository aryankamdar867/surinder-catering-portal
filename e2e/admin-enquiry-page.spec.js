import { authFile, expect, horizontalOverflow, test } from './support/fixtures.js'
import { adminDb } from './support/env.js'

// The owner's enquiry page: Event details first with bold guests, Edit event styled like Open
// quotation, dishes in category clusters, no Cancel / Decline. Read-only against live data:
// buttons that would change an enquiry are opened and backed out of, never confirmed.

test.use({ storageState: authFile('admin') })

let withMenu = null // editable, with a quotation and requested dishes
let submitted = null // shows the Start review button

test.beforeAll(async () => {
  const { data, error } = await adminDb
    .from('enquiries')
    .select('id, status, menu:menu_selections(id, category_name), functions:event_functions(id, dishes:function_dishes(id)), quotations(id)')
  if (error) throw error
  withMenu = data.find((e) => ['submitted', 'under_review', 'quoted'].includes(e.status) && e.quotations.length && e.menu.length)
  submitted = data.find((e) => e.status === 'submitted')
})

test('the list shows guest counts in bold', async ({ page }) => {
  await page.goto('/admin/enquiries')
  await page.getByRole('button', { name: /^All \(/ }).click()
  const guests = page.locator('strong', { hasText: / guests$/ }).first()
  await expect(guests).toBeVisible()
  expect(Number(await guests.evaluate((el) => getComputedStyle(el).fontWeight))).toBeGreaterThanOrEqual(700)
})

test('enquiry page: layout, bold guests, clusters, buttons', async ({ page }) => {
  test.skip(!withMenu, 'no editable enquiry with a quotation and dishes')
  await page.goto(`/admin/enquiries/${withMenu.id}`)
  const main = page.getByRole('main')

  // Event details is the first card, guests in bold.
  const cards = main.locator('section:has(> div > div > h2)')
  await expect(cards.first().getByRole('heading', { name: 'Event details', level: 2 })).toBeVisible()
  const guests = cards.first().locator('dd').filter({ hasText: /^\d[\d,]*$/ }).first()
  expect(Number(await guests.evaluate((el) => getComputedStyle(el).fontWeight))).toBeGreaterThanOrEqual(700)
  await expect(main.locator('strong', { hasText: / guests$/ }).first()).toBeVisible()

  // Cancel, Decline and Delete live inside the More actions menu, not as loose buttons.
  await expect(page.getByRole('button', { name: /^(Cancel|Decline)$/ })).toHaveCount(0)
  const moreActions = page.getByRole('button', { name: 'More actions' })
  await expect(moreActions).toBeVisible()
  await moreActions.click()
  await expect(page.getByRole('menuitem', { name: 'Delete enquiry' })).toBeVisible()
  await page.keyboard.press('Escape')

  // Edit event is outline (secondary) and View / edit links to the quotation.
  const edit = page.getByRole('link', { name: 'Edit event' })
  const open = page.getByRole('link', { name: 'View / edit' })
  await expect(edit).toBeVisible()
  await expect(open).toBeVisible()
  const box = async (l) => l.evaluate((el) => { const r = el.getBoundingClientRect(); return Math.round(r.height) })
  expect(await box(edit)).toBe(await box(open))

  // Requested dishes in category clusters: one per category, every dish once.
  const clusters = page.getByRole('group', { name: 'Requested dishes by category' }).getByRole('region')
  const categories = new Set(withMenu.menu.map((m) => m.category_name || 'Other dishes'))
  await expect(clusters).toHaveCount(categories.size)
  await expect(page.getByRole('group', { name: 'Requested dishes by category' }).getByRole('listitem')).toHaveCount(withMenu.menu.length)
  expect(await horizontalOverflow(page)).toBeNull()

  // The buttons go where they should.
  await edit.click()
  await expect(page).toHaveURL(new RegExp(`/admin/enquiries/${withMenu.id}/edit$`))
  await page.goBack()
  await open.click()
  await expect(page).toHaveURL(/\/admin\/quotations\//)
})

test('function dishes are clustered by category', async ({ page }) => {
  const { data } = await adminDb.from('event_functions').select('enquiry_id, name, dishes:function_dishes(id, category_name)').limit(200)
  const f = data?.find((x) => x.dishes.length > 3)
  test.skip(!f, 'no function with dishes')
  await page.goto(`/admin/enquiries/${f.enquiry_id}`)
  const showMenus = page.getByRole('button', { name: 'Show menu' })
  while (await showMenus.count()) await showMenus.first().click()
  const group = page.getByRole('group', { name: `${f.name} dishes by category` }).first()
  await expect(group.getByRole('region')).toHaveCount(new Set(f.dishes.map((d) => d.category_name || 'Other dishes')).size)
  await expect(group.getByRole('listitem')).toHaveCount(f.dishes.length)
  expect(await horizontalOverflow(page)).toBeNull()
})

test('Start review opens its confirmation (backed out, nothing changes)', async ({ page }) => {
  test.skip(!submitted, 'no submitted enquiry to review')
  await page.goto(`/admin/enquiries/${submitted.id}`)
  await page.getByRole('button', { name: 'Start review' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
})
