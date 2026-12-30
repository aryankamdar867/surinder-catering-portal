import { authFile, expect, horizontalOverflow, test } from './support/fixtures.js'
import { adminDb } from './support/env.js'

// Every bestseller that has a photograph shows it, fully loaded from the dish-images bucket,
// with its Bestseller badge: on the public menu and in the customer enquiry form's dish
// selection. Read-only: no enquiry is sent. See docs/bestseller-photos.md.

let photographed = []

test.beforeAll(async () => {
  const { data, error } = await adminDb
    .from('dishes')
    .select('name, image_path')
    .eq('is_bestseller', true)
    .eq('is_available', true)
    .not('image_path', 'is', null)
    .order('name')
  if (error) throw error
  photographed = data
})

async function expectPhoto(card, dish) {
  await expect(card.getByText('Bestseller', { exact: true })).toBeVisible()
  const photo = card.getByRole('img', { name: dish.name, exact: true })
  await photo.scrollIntoViewIfNeeded()
  await expect(photo).toHaveAttribute('src', new RegExp(`/dish-images/${dish.image_path}$`))
  await expect.poll(() => photo.evaluate((img) => img.complete && img.naturalWidth), dish.name).toBeGreaterThan(0)
}

test('public menu: every photographed bestseller shows its photo', async ({ page }) => {
  test.skip(photographed.length === 0, 'no bestseller has a photo yet')
  await page.goto('/menu')
  for (const dish of photographed) {
    await page.getByRole('searchbox', { name: 'Search dishes' }).fill(dish.name)
    const card = page.getByRole('list', { name: / bestsellers$/ }).getByRole('listitem').filter({ hasText: dish.name }).first()
    await expectPhoto(card, dish)
  }
  expect(await horizontalOverflow(page)).toBeNull()
})

test.describe('customer enquiry form', () => {
  test.use({ storageState: authFile('customer') })

  test('every photographed bestseller shows its photo when choosing dishes', async ({ page }) => {
    test.skip(photographed.length === 0, 'no bestseller has a photo yet')
    await page.goto('/account/enquiries/new')
    await page.getByLabel('Type of event', { exact: true }).selectOption('wedding')
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + 45 * 86_400_000))
    await page.getByLabel('Date', { exact: true }).fill(date)
    await page.getByLabel('Number of guests', { exact: true }).fill('50')
    await page.getByLabel('Venue name', { exact: true }).fill('[E2E] Bestseller photo check (never sent)')
    await page.getByRole('radio', { name: /Buffet/ }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('button', { name: /^Add / }).first()).toBeVisible()
    for (const dish of photographed) {
      await page.getByLabel('Search dishes').fill(dish.name)
      const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: dish.name, exact: true }) }).first()
      await expectPhoto(card, dish)
    }
    expect(await horizontalOverflow(page)).toBeNull()
  })
})
