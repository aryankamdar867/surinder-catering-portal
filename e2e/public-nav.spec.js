// Public navigation: the header has the site links, "My account" (customer login) and
// "Enquire now"; on phones the links sit behind a menu button. Team sign-in is a small
// "Team login" link in the footer that leads to a choice of Sales or Admin login.
import { expect, horizontalOverflow, test } from './support/fixtures.js'

const SIZES = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
  { width: 375, height: 812 },
  { width: 360, height: 740 },
]

test('header: no team logins; My account and Enquire now; nothing cut off', async ({ page }) => {
  for (const size of SIZES) {
    await page.setViewportSize(size)
    await page.goto('/')
    const header = page.locator('header')
    await expect(header.getByRole('link', { name: /staff login|admin login|sales login|team login/i })).toHaveCount(0)
    await expect(header.getByRole('link', { name: 'Surinder Caterers home' })).toBeVisible()
    await expect(header.getByText('Surinder Caterers', { exact: true })).toBeVisible()
    await expect(header.getByRole('link', { name: 'Enquire now' })).toBeVisible()

    if (size.width < 768) {
      await expect(header.getByRole('link', { name: 'My account' })).toBeHidden()
      await header.getByRole('button', { name: 'Open menu' }).click()
    }
    const account = header.getByRole('link', { name: 'My account' })
    await expect(account).toBeVisible()
    await expect(account).toHaveAttribute('href', '/login')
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

test('footer Team login offers Sales and Admin login', async ({ page }) => {
  await page.goto('/')
  await page.locator('footer').getByRole('link', { name: 'Team login' }).click()
  await expect(page).toHaveURL(/\/team-login$/)
  await expect(page.getByRole('heading', { name: 'Team login' })).toBeVisible()
  await page.getByRole('link', { name: /Sales login/ }).click()
  await expect(page).toHaveURL(/\/sales\/login$/)
  await expect(page.getByRole('heading', { name: 'Sales login' })).toBeVisible()
  await page.goto('/team-login')
  await page.getByRole('link', { name: /Admin login/ }).click()
  await expect(page).toHaveURL(/\/admin\/login$/)
  await expect(page.getByRole('heading', { name: 'Admin login' })).toBeVisible()
})

test('Enquire on a package opens the enquiry form with that package selected', async ({ page }) => {
  await page.goto('/packages')
  const link = page.getByRole('link', { name: /^Enquire about the .+ package$/ }).nth(1)
  const name = (await link.getAttribute('aria-label')).match(/^Enquire about the (.+) package$/)[1]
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

test('customer login and sign-up routes still work when visited directly', async ({ page }) => {
  for (const path of ['/login', '/register']) {
    const res = await page.goto(path)
    expect(res.ok()).toBeTruthy()
    await expect(page.locator('input[type="email"]')).toBeVisible()
  }
})
