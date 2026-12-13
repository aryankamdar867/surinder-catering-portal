// Public navigation: Staff login and Admin login sit side by side in the header on desktop and
// phone, each going to its own existing login page. No customer login/sign-up links are shown.
import { expect, horizontalOverflow, test } from './support/fixtures.js'

const SIZES = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
]

test('header shows Staff login and Admin login; no customer login or sign-up', async ({ page }) => {
  for (const size of SIZES) {
    await page.setViewportSize(size)
    await page.goto('/')
    const header = page.locator('header')
    const staff = header.getByRole('link', { name: 'Staff login' })
    const admin = header.getByRole('link', { name: 'Admin login' })
    await expect(staff).toBeVisible()
    await expect(admin).toBeVisible()
    await expect(staff).toHaveAttribute('href', '/sales/login')
    await expect(admin).toHaveAttribute('href', '/admin/login')
    await expect(page.getByRole('link', { name: /customer login|sign ?up|create (an )?account|register/i })).toHaveCount(0)
    await expect(page.locator('a[href="/login"], a[href="/register"]')).toHaveCount(0)
    expect(await horizontalOverflow(page)).toBeNull()
  }
})

test('Admin login and Staff login open the existing login pages', async ({ page }) => {
  await page.goto('/')
  await page.locator('header').getByRole('link', { name: 'Admin login' }).click()
  await expect(page).toHaveURL(/\/admin\/login$/)
  await expect(page.getByRole('heading', { name: /login|sign in/i }).first()).toBeVisible()
  await page.goto('/')
  await page.locator('header').getByRole('link', { name: 'Staff login' }).click()
  await expect(page).toHaveURL(/\/sales\/login$/)
  await expect(page.getByRole('heading', { name: 'Sales login' })).toBeVisible()
})

test('customer login and sign-up routes still work when visited directly', async ({ page }) => {
  for (const path of ['/login', '/register']) {
    const res = await page.goto(path)
    expect(res.ok()).toBeTruthy()
    await expect(page.locator('input[type="email"]')).toBeVisible()
  }
})
