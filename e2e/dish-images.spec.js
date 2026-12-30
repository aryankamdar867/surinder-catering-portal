import { authFile, expect, horizontalOverflow, test } from './support/fixtures.js'
import { adminDb } from './support/env.js'

// Photos appear only for bestsellers: a bestseller with a photo shows it, next to the right
// veg/non-veg mark, on the customer menu and in the enquiry's dish selection; any other dish
// with a stored photo is listed compactly without it. Read-only: no enquiry is sent.

test.use({ storageState: authFile('customer') })

let dishes = []
const isVeg = (d) => d.dietary_labels.includes('vegetarian')

test.beforeAll(async () => {
  const { data, error } = await adminDb
    .from('dishes')
    .select('name, image_path, dietary_labels, is_bestseller')
    .not('image_path', 'is', null)
    .eq('is_available', true)
    .or('dietary_labels.cs.{vegetarian},dietary_labels.cs.{non_vegetarian}')
    .order('name')
    .limit(20)
  if (error) throw error
  dishes = data
})

/** Searches for each dish and checks its card: the right file, really loaded, and the right mark. */
async function checkCards(page, searchLabel) {
  for (const dish of dishes) {
    await page.getByLabel(searchLabel).fill(dish.name)
    const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: dish.name, exact: true }) })
    await expect(card).toHaveCount(1)
    const photo = card.getByRole('img', { name: dish.name, exact: true })
    if (dish.is_bestseller) {
      await photo.scrollIntoViewIfNeeded()
      await expect(photo).toHaveAttribute('src', new RegExp(`/dish-images/${dish.image_path}$`))
      await expect.poll(() => photo.evaluate((img) => img.complete && img.naturalWidth), dish.name).toBeGreaterThan(0)
      await expect(card.getByText('Bestseller', { exact: true })).toBeVisible()
    } else {
      await expect(photo).toHaveCount(0)
      await expect(card.locator('img')).toHaveCount(0)
    }
    await expect(card.getByRole('img', { name: isVeg(dish) ? 'Vegetarian' : 'Non-vegetarian', exact: true })).toBeVisible()
  }
  expect(await horizontalOverflow(page)).toBeNull()
}

test('photos on the customer menu, and the diet filter', async ({ page }) => {
  test.skip(dishes.length === 0, 'no dish has a photo')
  expect(dishes.some((d) => d.is_bestseller), 'some checked dishes are bestsellers').toBe(true)
  expect(dishes.some((d) => !d.is_bestseller), 'some checked dishes are not').toBe(true)
  await page.goto('/account/menu')
  await checkCards(page, 'Search the menu')

  const heading = (dish) => page.getByRole('heading', { name: dish.name, exact: true })
  for (const dish of [dishes.find(isVeg), dishes.find((d) => !isVeg(d))].filter(Boolean)) {
    await page.getByLabel('Search the menu').fill(dish.name)
    const diet = page.getByRole('group', { name: 'Diet' }).or(page.getByRole('radiogroup', { name: 'Diet' }))
    await diet.getByText(isVeg(dish) ? /^Veg/ : /^Non-veg/i).first().click()
    await expect(heading(dish)).toBeVisible()
    await diet.getByText(isVeg(dish) ? /^Non-veg/i : /^Veg/).first().click()
    await expect(heading(dish)).toBeHidden()
  }
})

test('photos when choosing dishes for an enquiry', async ({ page }) => {
  test.skip(dishes.length === 0, 'no dish has a photo')
  await page.goto('/account/enquiries/new')
  await page.getByLabel('Type of event', { exact: true }).selectOption('wedding')
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + 45 * 86_400_000))
  await page.getByLabel('Date', { exact: true }).fill(date)
  await page.getByLabel('Number of guests', { exact: true }).fill('50')
  await page.getByLabel('Venue name', { exact: true }).fill('[E2E] Photo check (never sent)')
  await page.getByRole('radio', { name: /Buffet/ }).check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('button', { name: /^Add / }).first()).toBeVisible()
  await checkCards(page, 'Search dishes')

  const last = dishes.at(-1)
  await page.getByRole('button', { name: `Add ${last.name}`, exact: true }).click()
  await expect(page.getByRole('list', { name: 'Selected dishes' }).getByText(last.name)).toBeVisible()
  await expect(page.getByRole('button', { name: `Remove ${last.name}`, exact: true }).first()).toBeVisible()
})
