// Public navigation: the header has the site links, "Team login" next to "Enquire now"
// (behind the mobile menu on narrow phones), and a "Team login" link in the footer.
import { expect, horizontalOverflow, test } from './support/fixtures.js'

const SIZES = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
  { width: 375, height: 812 },
  { width: 360, height: 740 },
]

test('header: Team login next to Enquire now; no My account; nothing cut off', async ({ page }) => {
  for (const size of SIZES) {
    await page.setViewportSize(size)
    await page.goto('/')
    const header = page.locator('header')
    await expect(header.getByRole('link', { name: 'My account' })).toHaveCount(0)
    await expect(header.getByRole('link', { name: 'Surinder Caterers home' })).toBeVisible()
    await expect(header.getByText('Surinder Caterers', { exact: true })).toBeVisible()
    await expect(header.getByRole('link', { name: 'Enquire now' })).toBeVisible()

    if (size.width < 768) {
      await header.getByRole('button', { name: 'Open menu' }).click()
    }
    const teamLogin = header.getByRole('link', { name: 'Team login' }).locator('visible=true').first()
    await expect(teamLogin).toBeVisible()
    await expect(teamLogin).toHaveAttribute('href', '/team-login')
    for (const name of ['Menu', 'Packages & prices', 'Enquire']) {
      await expect(header.getByRole('link', { name, exact: true })).toBeVisible()
    }

    // Every header item lies fully inside the viewport.
    for (const box of await header.locator('a:visible, button:visible').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))) {
      expect(box.left).toBeGreaterThanOrEqual(0)
      expect(box.right).toBeLessThanOrEqual(size.width)
    }
    expect(await horizontalOverflow(page)).toBeNull()
  }
})

test('Team login opens unified Sales & Admin sign-in page', async ({ page }) => {
  await page.goto('/')
  await page.locator('footer').getByRole('link', { name: 'Team login' }).click()
  await expect(page).toHaveURL(/\/team-login$/)
  await expect(page.getByRole('heading', { name: 'Team login' })).toBeVisible()
  await expect(page.getByText('Customer login')).toHaveCount(0)
})

test('Enquire on a package opens the enquiry form with that package selected', async ({ page }) => {
  await page.goto('/packages')
  const link = page.getByRole('link', { name: /^Enquire about .+$/ }).nth(1)
  const name = (await link.textContent()).match(/Enquire about (.+)/)[1].trim()
  await link.click()
  await expect(page).toHaveURL(/\/enquire\?package=/)
  // The package is chosen in step 2: fill step 1 and continue.
  await page.getByLabel('Event type').selectOption('wedding')
  await page.getByLabel('Event location').fill('Test lawn')
  await page.getByLabel('Function name').fill('Dinner')
  await page.getByLabel('Date').fill(new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10))
  await page.getByLabel('Guests').fill('100')
  await page.getByRole('button', { name: 'Continue' }).click()
  const packages = page.locator('fieldset', { has: page.locator('legend', { hasText: /^Package$/ }) }).locator('label')
  const chosen = packages.filter({ has: page.locator('input:checked') })
  await expect(chosen).toHaveCount(1)
  await expect(chosen).toContainText(name)
  // Still changeable.
  await packages.first().click()
  await expect(packages.first().locator('input')).toBeChecked()
  await expect(packages.filter({ has: page.locator('input:checked') })).toHaveCount(1)
})

test('no "pending admin pricing" before a package is chosen', async ({ page }) => {
  await page.goto('/enquire')
  await expect(page.getByRole('heading', { name: 'Send an enquiry' })).toBeVisible()
  await expect(page.getByText(/pending admin pricing|admin-defined price/i)).toHaveCount(0)
  await expect(page.getByText(/confirm this price in your quotation/)).toHaveCount(0)
  await expect(page.getByText('Choose a package to see an estimated total').first()).toBeVisible()
})

test('legacy login routes redirect to unified Team login', async ({ page }) => {
  for (const path of ['/login', '/admin/login', '/sales/login']) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/team-login$/)
    await expect(page.locator('input[type="email"]')).toBeVisible()
  }
})
