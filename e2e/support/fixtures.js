import { readFileSync } from 'node:fs'
import { test as base, expect } from '@playwright/test'
import { AUTH_STORAGE_KEY } from './env.js'

/** Customer storage state (the session in localStorage, as the app remembers customers). */
export const authFile = (role) => `e2e/.auth/${role}.json`
export const sessionOf = (role) => JSON.parse(readFileSync(`e2e/.auth/${role}.session.json`, 'utf8'))

/**
 * Staff sessions are tab-scoped (sessionStorage only, see src/auth/sessionStore.js), which a
 * Playwright storage state can't hold. This seeds every new tab of the context with the session
 * and a fresh heartbeat, once per tab, as if it had been opened from a signed-in portal tab.
 */
export async function seedTabSession(context, session) {
  await context.addInitScript(([key, value]) => {
    if (sessionStorage.getItem('e2e-seeded')) return
    sessionStorage.setItem('e2e-seeded', '1')
    sessionStorage.setItem(key, value)
    sessionStorage.setItem('sc-session:alive', String(Date.now()))
  }, [AUTH_STORAGE_KEY, JSON.stringify(session)])
}

/** `test.use(signedInAs(role))`: customers from their storage state, staff seeded per tab. */
export const signedInAs = (role) => (role === 'customer' ? { storageState: authFile(role) } : { tabSession: role })

/** A new browser context signed in as a role ('admin', 'customer') or a given Supabase session. */
export async function signedInContext(browser, who, options = {}) {
  if (who === 'customer') return browser.newContext({ ...options, storageState: authFile('customer') })
  const context = await browser.newContext(options)
  await seedTabSession(context, typeof who === 'string' ? sessionOf(who) : who)
  return context
}

/**
 * Fails any test whose page reports a Content-Security-Policy violation or an uncaught
 * error, so a header that blocks something the app needs is caught here, not in production.
 */
export const test = base.extend({
  // A staff role name (or session) whose tab-scoped session every page in the test starts with.
  tabSession: [null, { option: true }],
  context: async ({ context, tabSession }, use) => {
    if (tabSession) await seedTabSession(context, typeof tabSession === 'string' ? sessionOf(tabSession) : tabSession)
    await use(context)
  },
  page: async ({ page }, use) => {
    const problems = []
    page.on('console', (msg) => {
      if (msg.type() === 'error' && /Content[- ]Security[- ]Policy|Refused to/i.test(msg.text())) problems.push(`CSP: ${msg.text()}`)
    })
    page.on('pageerror', (err) => problems.push(`Uncaught: ${err.message}`))
    await use(page)
    expect(problems, 'CSP violations or uncaught errors on the page').toEqual([])
  },
})

export { expect }

/** True when the page is wider than the viewport (sideways scrolling on a phone). */
export async function horizontalOverflow(page) {
  return page.evaluate(() => {
    const root = document.documentElement
    if (root.scrollWidth <= root.clientWidth + 1) return null
    // Name the widest offenders to make failures actionable.
    const offenders = [...document.querySelectorAll('body *')]
      .filter((el) => el.getBoundingClientRect().right > root.clientWidth + 1)
      .filter((el) => !el.closest('[data-allow-overflow]'))
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ').slice(0, 3).join('.') : ''}`)
    return { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth, offenders }
  })
}
