// Phase 4 visual polish: packages formatting, home banner and footer, team login panel,
// text contrast, short entry animations with reduced motion, 44px touch targets.
import { expect, test } from './support/fixtures.js'

const PUBLIC_PAGES = ['/', '/menu', '/packages', '/enquire', '/login', '/team-login', '/sales/login', '/admin/login']

test('packages: whole rupees, singular/plural courses, Mixed label, Custom strip, no badge', async ({ page }) => {
  await page.goto('/packages')
  await expect(page.getByRole('heading', { name: 'Choose your package' })).toBeVisible()
  await expect(page.getByText('₹550 / guest').first()).toBeVisible()
  await expect(page.getByText(/₹[\d,]+\.00/)).toHaveCount(0)
  await expect(page.getByText('1 welcome drink', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('1 soup', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('2 soups', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('1 dessert', { exact: true }).first()).toBeVisible()
  await expect(page.getByText(/ × /)).toHaveCount(0)
  await expect(page.getByText('Both (Veg + Non-Veg)')).toHaveCount(0)
  // "Mixed (Veg + Non-Veg)" stays on one line.
  for (const dt of await page.locator('dt', { hasText: 'Mixed (Veg + Non-Veg)' }).all()) {
    const h = await dt.evaluate((el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight))
    expect(h).toBeLessThan(1.5)
  }
  // Custom is a full-width strip below Basic, Medium and High.
  const card = (name) => page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true, level: 2 }) }).first()
  const [basic, high, custom] = await Promise.all([card('Basic').boundingBox(), card('High').boundingBox(), card('Custom').boundingBox()])
  expect(custom.y).toBeGreaterThan(basic.y + basic.height)
  expect(custom.width).toBeGreaterThan(high.x + high.width - basic.x - 2)
  await expect(page.getByText('Most popular')).toHaveCount(0)
})

test('home: banner image panel beside the text, no testimonials yet, footer details', async ({ page }) => {
  await page.goto('/')
  const h1 = await page.getByRole('heading', { level: 1 }).boundingBox()
  const panel = await page.locator('main section').first().locator('> div > :nth-child(2)').boundingBox()
  expect(panel.x).toBeGreaterThan(h1.x + 200)
  expect(panel.height).toBeGreaterThan(300)
  await expect(page.getByRole('heading', { name: 'What our customers say' })).toHaveCount(0)
  const footer = page.locator('footer')
  await expect(footer.locator('a[href^="tel:"]').first()).toBeVisible()
  await expect(footer.locator('address')).toContainText('Pune')
  await expect(footer.getByRole('link', { name: 'Team login' })).toBeVisible()
})

test('team login pages show a plain branded panel; customer login keeps its message', async ({ page }) => {
  for (const path of ['/sales/login', '/admin/login', '/team-login']) {
    await page.goto(path)
    await expect(page.getByText('Team sign-in')).toBeVisible()
    await expect(page.getByText(/Plan the menu/)).toHaveCount(0)
  }
  await page.goto('/login')
  await expect(page.getByText(/Plan the menu/)).toBeVisible()
})

test('text contrast is at least 4.5:1 (3:1 for large text)', async ({ page }) => {
  for (const path of PUBLIC_PAGES) {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    const failures = await page.evaluate(() => {
      // Let the browser convert any CSS colour (oklch, color-mix, …) to sRGB through a canvas.
      const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
      const parse = (c) => {
        ctx.clearRect(0, 0, 1, 1)
        ctx.fillStyle = '#000'
        ctx.fillStyle = c
        ctx.fillRect(0, 0, 1, 1)
        const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
        return [r, g, b, a / 255]
      }
      const lum = ([r, g, b]) => {
        const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
      }
      const over = (top, under) => {
        const a = top[3] ?? 1
        return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a))
      }
      // Background behind an element: composite every ancestor's background colour.
      function background(el) {
        const layers = []
        for (let n = el; n; n = n.parentElement) {
          const c = parse(getComputedStyle(n).backgroundColor)
          if (c[3] === 0) continue
          layers.push(c)
          if ((c[3] ?? 1) === 1) break
        }
        return layers.reverse().reduce((under, top) => over(top, under), [255, 255, 255])
      }
      const out = []
      for (const el of document.querySelectorAll('body *')) {
        if (!Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim())) continue
        const cs = getComputedStyle(el)
        const r = el.getBoundingClientRect()
        if (!r.width || !r.height || cs.visibility === 'hidden' || el.closest('[aria-hidden="true"], .sr-only, :disabled, [disabled]')) continue
        const fg = over(parse(cs.color), background(el))
        const [a, b] = [lum(fg), lum(background(el))]
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
        const size = parseFloat(cs.fontSize)
        const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700)
        if (ratio < (large ? 3 : 4.5) - 0.01) out.push(`${el.tagName} "${el.textContent.trim().slice(0, 40)}" ${ratio.toFixed(2)}`)
      }
      return out
    })
    expect(failures, path).toEqual([])
  }
})

test('entry animations are short, never hide content, and respect reduced motion', async ({ page, browser }) => {
  await page.goto('/')
  const anim = page.locator('.animate-fade-up').first()
  await expect(anim).toBeVisible()
  const { duration, opacity } = await anim.evaluate((el) => ({ duration: parseFloat(getComputedStyle(el).animationDuration), opacity: getComputedStyle(el).opacity }))
  expect(duration).toBeLessThanOrEqual(0.3)
  expect(opacity).toBe('1')
  const reduced = await browser.newContext({ reducedMotion: 'reduce' })
  const p = await reduced.newPage()
  await p.goto(page.url())
  await expect(p.locator('.animate-fade-up').first()).toHaveCSS('animation-name', 'none')
  await reduced.close()
})

test('touch screens: tap targets are at least 44px', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  for (const path of PUBLIC_PAGES) {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    const header = page.getByRole('button', { name: 'Open menu' })
    if (await header.count()) await header.click()
    const small = await page.evaluate(() => {
      const out = []
      for (const el of document.querySelectorAll('a[href], button, select, input:not([type=hidden]):not(.sr-only), label:has(> input.sr-only)')) {
        const r = el.getBoundingClientRect()
        const cs = getComputedStyle(el)
        if (!r.width || !r.height || cs.visibility === 'hidden' || el.closest('[aria-hidden="true"]')) continue
        // Links inside running text are exempt (WCAG 2.5.8 inline exception).
        if (el.tagName === 'A' && cs.display === 'inline' && el.parentElement.closest('p')) continue
        if (r.height < 43.5) out.push(`${el.tagName} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}" ${Math.round(r.width)}×${Math.round(r.height)}`)
      }
      return out
    })
    expect(small, path).toEqual([])
  }
  await context.close()
})
