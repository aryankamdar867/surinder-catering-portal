import { authFile, expect, horizontalOverflow, test } from './support/fixtures.js'

// Bestseller dishes (20261230090000): badge, bestsellers first in their category, photographs
// only for bestsellers, every other dish compact and text-only. Read-only against live data.

const bestsellerLists = (page) => page.getByRole('list', { name: / bestsellers$/ })
const otherLists = (page) => page.getByRole('list', { name: /^More / })

test.describe('public menu', () => {
  test('bestsellers come first with a badge and photo; the rest are compact lines without photos', async ({ page }) => {
    await page.goto('/menu')
    await page.getByRole('searchbox', { name: 'Search dishes' }).fill('paneer')
    const starters = page.getByRole('list', { name: 'Indian Starters bestsellers' })
    await expect(starters).toBeVisible()
    const tikka = starters.getByRole('listitem').filter({ hasText: 'Paneer Tikka' })
    await expect(tikka.getByText('Bestseller', { exact: true })).toBeVisible()
    await expect(tikka.getByRole('img', { name: 'Paneer Tikka' })).toBeVisible()
    // Every card in a bestseller list has the badge; no compact line has a badge or a photo.
    for (const list of await bestsellerLists(page).all()) {
      await expect(list.getByRole('listitem')).toHaveCount(await list.getByText('Bestseller', { exact: true }).count())
    }
    await expect(otherLists(page).first()).toBeVisible()
    for (const list of await otherLists(page).all()) {
      await expect(list.locator('img')).toHaveCount(0)
      await expect(list.getByText('Bestseller', { exact: true })).toHaveCount(0)
    }
    // Bestseller list comes before the compact list in the section.
    const section = page.locator('section').filter({ has: starters })
    const order = await section.getByRole('list').evaluateAll((lists) => lists.map((l) => l.getAttribute('aria-label')))
    expect(order[0]).toBe('Indian Starters bestsellers')
    expect(await horizontalOverflow(page)).toBeNull()
  })

  test('a non-bestseller with a stored photo shows no photo', async ({ page }) => {
    await page.goto('/menu')
    await page.getByRole('searchbox', { name: 'Search dishes' }).fill('Mickey Mouse')
    const row = page.getByRole('listitem').filter({ hasText: 'Mickey Mouse' })
    await expect(row).toBeVisible()
    await expect(row.locator('img')).toHaveCount(0)
    await expect(row.getByText('Bestseller', { exact: true })).toHaveCount(0)
  })
})

test.describe('customer menu', () => {
  test.use({ storageState: authFile('customer') })

  test('bestsellers first with photo cards; other dishes compact without photos', async ({ page }) => {
    await page.goto('/account/menu')
    const section = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Starters - Indian', exact: true }) })
    const best = section.getByRole('list', { name: 'Starters - Indian bestsellers' })
    await expect(best.getByRole('listitem')).toHaveCount(14) // 5 veg + 9 non-veg
    await expect(best.getByRole('listitem').first().getByText('Bestseller', { exact: true })).toBeVisible()
    await expect(best.getByRole('img', { name: 'Paneer Tikka' })).toBeVisible()
    const more = section.getByRole('list', { name: 'More Starters - Indian' })
    await expect(more.getByRole('listitem').first()).toBeVisible()
    await expect(more.locator('img')).toHaveCount(0)
    await expect(more.getByText('Bestseller', { exact: true })).toHaveCount(0)
    expect(await horizontalOverflow(page)).toBeNull()
  })
})

test.describe('admin dishes', () => {
  test.use({ storageState: authFile('admin') })

  test('the list shows the badge and the dish form has the Bestseller switch', async ({ page }) => {
    await page.goto('/admin/dishes')
    const row = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'Dal Makhani', exact: true }) })
    await expect(row.getByText('Bestseller', { exact: true })).toBeVisible()
    await row.getByRole('link', { name: 'Dal Makhani', exact: true }).click()
    await expect(page.getByRole('switch', { name: 'Bestseller' })).toBeChecked()
  })
})
