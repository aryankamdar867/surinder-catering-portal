import { readFileSync } from 'node:fs'
import { authFile, expect, horizontalOverflow, sessionOf, test } from './support/fixtures.js'
import { ACCOUNTS, E2E_TAG, adminDb, userDb } from './support/env.js'

// Quotation negotiation through the real UI: the customer asks for a better price, the owner
// counter-proposes, rejects and accepts, every offer is a new version with its own PDF, and the
// customer accepts with the normal workflow. Everything belongs to the E2E customer and is removed
// by the global teardown. Needs supabase/migrations/20261204090000_quotation_negotiation.sql.

test.describe.configure({ mode: 'serial' })

const isoInIndia = (days) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + days * 86_400_000))
const shared = {}
const must = ({ data, error }) => {
  if (error) throw new Error(`${error.message}. Has supabase/migrations/20261204090000_quotation_negotiation.sql been applied?`)
  return data
}
const versions = async () => must(await adminDb.from('quotation_versions').select('*').eq('quotation_id', shared.quotation).order('version_number'))
const log = async () => must(await adminDb.from('quotation_negotiations').select('*').eq('quotation_id', shared.quotation).order('id'))
const latestNotification = async (role) =>
  must(await adminDb.from('notifications').select('type, title, link').eq('recipient_id', sessionOf(role).user.id).eq('quotation_id', shared.quotation).order('created_at', { ascending: false }).limit(1))[0]

async function open(browser, role, path) {
  const context = await browser.newContext({ storageState: authFile(role) })
  const page = await context.newPage()
  await page.goto(path)
  return page
}
const customerPage = (browser) => open(browser, 'customer', `/account/quotations/${shared.quotation}`)
const ownerPage = (browser) => open(browser, 'admin', `/admin/quotations/${shared.quotation}`)

async function ask(page, { amount, guests, message, menu }) {
  await page.getByRole('button', { name: 'Request Better Price' }).click()
  const dialog = page.getByRole('dialog', { name: 'Request a better price' })
  if (menu) await dialog.getByRole('checkbox', { name: 'Menu changes' }).check()
  if (guests) {
    await dialog.getByRole('checkbox', { name: 'Guest count' }).check()
    await dialog.getByLabel('New number of guests').fill(String(guests))
  }
  if (amount) await dialog.getByLabel(/^Your expected budget/).fill(String(amount))
  else await dialog.getByRole('checkbox', { name: 'Better price' }).uncheck()
  await dialog.getByLabel('Message').fill(message)
  await dialog.getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByText("We're reviewing your request")).toBeVisible()
  await expect(page.getByRole('button', { name: 'Request under review' })).toBeDisabled()
}

test.beforeAll(async () => {
  must(await adminDb.from('quotation_negotiations').select('id').limit(1))
  const customer = userDb(sessionOf('customer'))
  const owner = userDb(sessionOf('admin'))
  const enquiry = must(
    await customer.rpc('submit_enquiry', {
      payload: {
        event: { event_type: 'wedding', event_date: isoInIndia(50), venue_name: `${E2E_TAG} Negotiation Hall`, guest_count: 100, service_type: 'buffet' },
        contact: { contact_name: 'E2E Negotiation', contact_phone: ACCOUNTS.customer.phone, contact_email: ACCOUNTS.customer.email },
        dishes: [],
      },
    }),
  )
  shared.enquiry = enquiry
  shared.quotation = must(await owner.rpc('create_quotation', { p_enquiry_id: enquiry.id }))
  must(
    await owner.rpc('save_quotation_draft', {
      p_quotation_id: shared.quotation,
      p_draft: { pricing_mode: 'per_person', guest_count: 100, per_person_rate: 1000, gst_rate: 5, discount_type: 'none', valid_until: isoInIndia(14), items: [{ dish_name: 'E2E Thali', pricing_unit: 'per_person', quantity: 100 }] },
    }),
  )
  must(await owner.rpc('send_quotation', { p_quotation_id: shared.quotation })) // total ₹1,05,000
})

test('the customer asks for a better price; the quotation itself does not change', async ({ browser }) => {
  const [before] = await versions()
  const page = await customerPage(browser)
  await page.getByRole('button', { name: 'Request Better Price' }).click()
  const dialog = page.getByRole('dialog', { name: 'Request a better price' })
  await dialog.getByRole('button', { name: 'Send request' }).click()
  await expect(dialog.getByText('Enter the budget you have in mind.')).toBeVisible()
  await expect(dialog.getByText('Tell us a little about your request.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  await ask(page, { amount: 90000, message: 'Over our budget' })
  const history = page.getByRole('list', { name: 'Negotiation history' })
  await expect(history.getByRole('listitem')).toHaveCount(2)
  await expect(history).toContainText('budget ₹90,000.00')
  await expect(page.getByRole('button', { name: 'Accept quotation' })).toBeEnabled()
  await page.setViewportSize({ width: 412, height: 915 })
  expect(await horizontalOverflow(page)).toBeNull()

  expect(await versions()).toEqual([before])
  expect(await latestNotification('admin')).toMatchObject({ type: 'quotation_negotiation', link: `/admin/quotations/${shared.quotation}` })
  await page.context().close()
})

test('the owner finds the request and sends a counter-offer from the editor', async ({ browser }) => {
  const [v1] = await versions()
  const page = await open(browser, 'admin', '/admin')
  await page.getByRole('link', { name: 'View requests' }).click()
  await expect(page.getByRole('button', { name: /^Price requests/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator(`a[href="/admin/enquiries/${shared.enquiry.id}"]`)).toContainText('Request under review')

  await page.goto(`/admin/quotations/${shared.quotation}`)
  await expect(page.getByText('The customer has asked for changes')).toBeVisible()
  await page.getByRole('button', { name: 'Counter-propose' }).click()
  await page.getByLabel('Rate per person (₹)', { exact: true }).fill('950')
  await expect(page.getByText("This revision doesn't meet it, so it goes out as a counter-offer.")).toBeVisible()
  await page.setViewportSize({ width: 412, height: 915 })
  expect(await horizontalOverflow(page)).toBeNull()
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.getByRole('button', { name: 'Send revision' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('radio', { name: 'Acceptance of their request' })).toBeDisabled()
  await expect(dialog.getByRole('radio', { name: 'Counter-offer' })).toBeChecked()
  await dialog.getByLabel(/^Message to the customer/).fill('Best we can do for 100 guests')
  await dialog.getByRole('button', { name: 'Save and send' }).click()
  await expect(page.getByText('The customer has asked for changes')).toBeHidden()

  const all = await versions()
  expect(all.map((v) => [v.version_number, v.status, Number(v.total_amount)])).toEqual([[1, 'superseded', 105000], [2, 'sent', 99750]])
  expect({ ...all[0], status: v1.status, updated_at: v1.updated_at }).toEqual(v1) // nothing else about version 1 changed
  expect((await latestNotification('customer')).title).toContain('counter-offer')
  await page.context().close()
})

test('every version has its own PDF', async ({ browser }) => {
  const page = await customerPage(browser)
  await expect(page.getByText('We have a counter-offer for you')).toBeVisible()
  await expect(page.getByRole('main').getByText('Best we can do for 100 guests').first()).toBeVisible()
  await page.getByText('Earlier versions (1)').click()
  const names = []
  for (const button of await page.getByRole('button', { name: 'Download PDF' }).all()) {
    const [file] = await Promise.all([page.waitForEvent('download'), button.click()])
    expect(readFileSync(await file.path()).subarray(0, 5).toString()).toBe('%PDF-')
    names.push(file.suggestedFilename())
  }
  expect(new Set(names).size).toBe(2)
  await page.context().close()
})

test('a rejected request leaves the quotation open', async ({ browser }) => {
  const customer = await customerPage(browser)
  await ask(customer, { menu: true, message: 'Please add a live counter at no cost' })
  const owner = await ownerPage(browser)
  await owner.getByRole('button', { name: 'Reject request' }).click()
  const dialog = owner.getByRole('dialog')
  await dialog.getByLabel(/^Message to the customer/).fill('Live counters cost extra')
  await dialog.getByRole('button', { name: 'Reject request' }).click()
  await expect(owner.getByText('The customer has asked for changes')).toBeHidden()

  await customer.reload()
  await expect(customer.getByText("We couldn't agree to your request")).toBeVisible()
  await expect(customer.getByRole('button', { name: 'Accept quotation' })).toBeEnabled()
  await expect(customer.getByRole('button', { name: 'Request Better Price' })).toBeEnabled()
  expect(await versions()).toHaveLength(2)
  expect(await latestNotification('customer')).toMatchObject({ type: 'quotation_negotiation' })
  await customer.context().close()
  await owner.context().close()
})

test("accepting fills in the customer's terms, and they accept the new version as usual", async ({ browser }) => {
  const customer = await customerPage(browser)
  await ask(customer, { amount: 70000, guests: 80, message: 'Smaller guest list' })
  const owner = await ownerPage(browser)
  await owner.getByRole('button', { name: 'Accept request' }).click()
  await expect(owner.getByLabel('Guests', { exact: true })).toHaveValue('80')
  await expect(owner.getByText('This revision meets it.')).toBeVisible()
  await owner.getByRole('button', { name: 'Send revision' }).click()
  const dialog = owner.getByRole('dialog')
  await expect(dialog.getByRole('radio', { name: 'Acceptance of their request' })).toBeChecked()
  await dialog.getByRole('button', { name: 'Save and send' }).click()
  await expect(owner.getByText('The customer has asked for changes')).toBeHidden()

  await customer.reload()
  await expect(customer.getByText('We agreed to your request')).toBeVisible()
  await customer.getByRole('button', { name: 'Accept quotation' }).click()
  await customer.getByRole('dialog').getByRole('button', { name: 'Accept and confirm' }).click()
  await expect(customer.getByText('You accepted this quotation')).toBeVisible()
  await expect(customer.getByRole('button', { name: 'Request Better Price' })).toHaveCount(0)

  const last = (await versions()).at(-1)
  expect(last.guest_count).toBe(80)
  expect(Number(last.total_amount)).toBeLessThanOrEqual(70000)
  expect(Number(last.total_amount)).toBeGreaterThan(69999.9)
  const entries = await log()
  expect(entries.map((e) => e.kind)).toEqual(['request', 'counter', 'request', 'reject', 'request', 'accept', 'customer_accepted'])
  for (const e of entries) {
    expect(e.actor_id).toBe(sessionOf(e.actor_role).user.id)
    expect(e.created_at).toBeTruthy()
  }
  await customer.context().close()
  await owner.context().close()
})

test('the Customer & Event Master shows the whole negotiation', async ({ browser }) => {
  const page = await open(browser, 'admin', `/admin/master/${sessionOf('customer').user.id}?event=${shared.enquiry.id}`)
  const history = page.locator('details[open]').getByRole('list', { name: 'Negotiation history' })
  await expect(history.getByRole('listitem')).toHaveCount(8) // version 1, then seven steps
  for (const text of ['Over our budget', 'Best we can do for 100 guests', 'Live counters cost extra', 'Smaller guest list']) await expect(history).toContainText(text)
  await page.context().close()
})

test('customers cannot set prices, answer requests or write the history', async () => {
  const db = userDb(sessionOf('customer'))
  const id = shared.quotation
  const refused = [
    db.rpc('send_quotation', { p_quotation_id: id, p_decision: 'accept' }),
    db.rpc('reject_quotation_request', { p_quotation_id: id }),
    db.rpc('create_quotation_revision', { p_quotation_id: id }),
    db.from('quotation_negotiations').insert({ quotation_id: id, version_id: (await versions())[0].id, actor_role: 'admin', kind: 'accept', amount: 1 }),
    db.from('quotation_negotiations').update({ amount: 1 }).eq('quotation_id', id),
    db.from('quotation_negotiations').delete().eq('quotation_id', id),
    db.from('quotation_versions').update({ total_amount: 1 }).eq('quotation_id', id),
    userDb(sessionOf('admin')).from('quotation_negotiations').update({ message: 'rewritten' }).eq('quotation_id', id),
  ]
  for (const { error } of await Promise.all(refused)) expect(error?.code).toBe('42501')

  // Another customer's quotation is invisible and can't be negotiated.
  const { data: others } = await adminDb.from('quotations').select('id, current_version_id').neq('customer_id', sessionOf('customer').user.id).eq('status', 'sent').limit(1)
  for (const q of others) {
    const { error } = await db.rpc('request_quotation_change', { p_quotation_id: q.id, p_version_id: q.current_version_id, p_types: ['price'], p_message: 'x', p_amount: '1' })
    expect(error?.message).toBe('Quotation not found.')
  }
  const { data: visible } = await db.from('quotation_negotiations').select('quotation_id')
  const { data: own } = await db.from('quotations').select('id')
  expect(visible.every((n) => own.some((q) => q.id === n.quotation_id))).toBe(true)
})
