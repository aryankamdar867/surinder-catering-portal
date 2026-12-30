// Public menu page: sticky search / diet / category bar, collapsible categories in meal order,
// search across every category, a clear no-match message, display names without "Counter - ".
import { expect, horizontalOverflow, test } from './support/fixtures.js'
import { adminDb } from './support/env.js'

const categoryButtons = (page) => page.locator('main section h2 button')

test.beforeEach(async ({ page }) => {
  await page.goto('/menu')
  await expect(page.getByRole('heading', { name: /dishes to choose from/ })).toBeVisible()
})

test('categories run in meal order with only the first open', async ({ page }) => {
  const names = (await categoryButtons(page).allInnerTexts()).map((s) => s.replace(/\s*\d+\s*dish(es)?$/, '').replace(/\s+\d+$/, '').trim())
  const pos = (n) => names.indexOf(n)
  expect(names[0]).toBe('Mocktails')
  expect(names.at(-1)).toBe('Desserts')
  for (const [a, b] of [['Mocktails', 'Soups'], ['Soups', 'Indian Starters'], ['International Starters', 'Salads'], ['Salads', 'Indian Mains'], ['International Mains', 'Indian Seafood'], ['International Seafood', 'Dal'], ['Dal', 'Rice'], ['Rice', 'Breads & Roti'], ['Breads & Roti', 'Raita'], ['Raita', 'Chaat Bazaar'], ['Chaat Bazaar', 'Desserts']]) {
    expect(pos(a), `${a} before ${b}`).toBeGreaterThanOrEqual(0)
    expect(pos(a)).toBeLessThan(pos(b))
  }
  expect(names.some((n) => /^Counter\b/i.test(n))).toBe(false)

  const buttons = categoryButtons(page)
  await expect(buttons.first()).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('main section h2 button[aria-expanded="true"]')).toHaveCount(1)
  // Collapse and reopen.
  await buttons.nth(1).click()
  await expect(buttons.nth(1)).toHaveAttribute('aria-expanded', 'true')
  await buttons.nth(1).click()
  await expect(buttons.nth(1)).toHaveAttribute('aria-expanded', 'false')
})

test('search looks through every category and opens those with matches', async ({ page }) => {
  await page.getByLabel('Search dishes').fill('paneer')
  const buttons = categoryButtons(page)
  expect(await buttons.count()).toBeGreaterThan(1)
  for (const b of await buttons.all()) await expect(b).toHaveAttribute('aria-expanded', 'true')
  // Exactly the dishes whose name or ingredients mention paneer (ingredients are searched, not shown).
  const { data } = await adminDb.rpc('get_public_catalogue')
  const expected = data.dishes.filter((d) => `${d.name} ${d.base_ingredients ?? ''}`.toLowerCase().includes('paneer')).length
  await expect(page.locator('main section li')).toHaveCount(expected)
  await page.getByLabel('Search dishes').fill('zzqqxx')
  await expect(page.getByRole('heading', { name: 'No dishes match “zzqqxx”' })).toBeVisible()
  await page.getByRole('button', { name: 'Clear search' }).first().click()
  await expect(page.locator('main section h2 button[aria-expanded="true"]')).toHaveCount(1)
})

test('Veg / Non-Veg filter and screen-reader diet labels', async ({ page }) => {
  await page.getByRole('button', { name: 'Non-Veg', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Non-Veg', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const items = page.locator('main section li')
  await expect(items.first()).toContainText('non-vegetarian')
  await expect(page.locator('main section li .sr-only', { hasText: /^, vegetarian$/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Veg', exact: true }).click()
  await expect(items.first()).toContainText('vegetarian')
  await expect(page.locator('main section li .sr-only', { hasText: 'non-vegetarian' })).toHaveCount(0)
})

test('sticky bar stays on screen and shortcuts open their category', async ({ page }) => {
  const bar = page.getByRole('navigation', { name: 'Menu categories' })
  await bar.getByRole('button', { name: 'Desserts', exact: true }).click()
  const desserts = categoryButtons(page).filter({ hasText: 'Desserts' })
  await expect(desserts).toHaveAttribute('aria-expanded', 'true')
  await expect(desserts).toBeInViewport()
  await expect(page.getByLabel('Search dishes')).toBeInViewport()
  const barBox = await page.getByLabel('Search dishes').boundingBox()
  expect(barBox.y).toBeLessThan(80)
})

test('no horizontal overflow on a 375px phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/menu')
  await expect(page.getByLabel('Search dishes')).toBeVisible()
  expect(await horizontalOverflow(page)).toBeNull()
  for (const name of ['All', 'Veg', 'Non-Veg']) {
    const box = await page.getByRole('button', { name, exact: true }).boundingBox()
    expect(box.x + box.width).toBeLessThanOrEqual(375)
  }
})
