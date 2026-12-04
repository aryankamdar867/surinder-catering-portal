import { authFile, expect, horizontalOverflow, sessionOf, test } from './support/fixtures.js'
import { ACCOUNTS, E2E_TAG, adminDb, createSession, userDb } from './support/env.js'

// WhatsApp consent: optional, unticked, recorded with time and source, withdrawable, visible to
// the owner, and impossible to set for someone else. No messages are sent by the app or here.
// Needs supabase/migrations/20261203090000_whatsapp_consent.sql.

test.describe.configure({ mode: 'serial' })

const PHONE = ACCOUNTS.customer.phone
const CONSENT_BOX = /^Send me booking updates, quotations, payment confirmations and event reminders on WhatsApp/
const COLUMNS = 'phone, whatsapp_opt_in, whatsapp_consent_at, whatsapp_consent_source, whatsapp_withdrawn_at'

const customerId = () => sessionOf('customer').user.id
const isoInIndia = (days) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + days * 86_400_000))

async function consentOf(id) {
  const { data, error } = await adminDb.from('profiles').select(COLUMNS).eq('id', id).single()
  if (error) throw error
  return data
}

async function resetCustomer() {
  const { error } = await adminDb
    .from('profiles')
    .update({ phone: PHONE, whatsapp_opt_in: false, whatsapp_consent_at: null, whatsapp_consent_source: null, whatsapp_withdrawn_at: null })
    .eq('id', customerId())
  if (error) throw new Error(`${error.message}. Has supabase/migrations/20261203090000_whatsapp_consent.sql been applied?`)
}

const recipient = async (id) => (await adminDb.rpc('whatsapp_recipient', { p_customer_id: id })).data

test.describe('registration', () => {
  // The sign-up request is intercepted, so no account is created and no email is sent.
  async function register(page, { phone, tick }) {
    let sent = null
    await page.route('**/auth/v1/signup**', (route) => {
      sent = route.request().postDataJSON()
      return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ code: 'signup_disabled', msg: 'test' }) })
    })
    await page.goto('/register')
    const box = page.getByRole('checkbox', { name: CONSENT_BOX })
    await expect(box).not.toBeChecked()
    await page.getByLabel('Full name').fill('E2E Register')
    await page.getByLabel('Email').fill('e2e.register@example.com')
    await page.getByLabel('Phone number').fill(phone)
    await page.getByLabel('Password', { exact: true }).fill('abcd1234')
    await page.getByLabel('Confirm password', { exact: true }).fill('abcd1234')
    if (tick) await box.check()
    await page.getByRole('button', { name: 'Create account' }).click()
    return () => sent
  }

  test('the box is optional: left unticked, no consent is sent', async ({ page }) => {
    const sent = await register(page, { phone: PHONE, tick: false })
    await expect.poll(sent).not.toBeNull()
    expect(sent().data).not.toHaveProperty('whatsapp_opt_in')
  })

  test('ticked, consent is sent with the phone number', async ({ page }) => {
    const sent = await register(page, { phone: PHONE, tick: true })
    await expect.poll(sent).not.toBeNull()
    expect(sent().data).toMatchObject({ phone: PHONE, whatsapp_opt_in: true })
  })

  test('ticked without a phone number, the form asks for one', async ({ page }) => {
    const sent = await register(page, { phone: '', tick: true })
    await expect(page.getByText('Add your phone number to get WhatsApp updates')).toBeVisible()
    expect(sent()).toBeNull()
  })

  test('the database records registration consent only with a tick and a number', async () => {
    const cases = [
      [{ phone: PHONE, whatsapp_opt_in: true }, true],
      [{ phone: PHONE }, false],
      [{ whatsapp_opt_in: true }, false],
    ]
    for (const [i, [metadata, expected]] of cases.entries()) {
      const { data, error } = await adminDb.auth.admin.createUser({
        email: `e2e.whatsapp.${Date.now()}.${i}@example.com`,
        email_confirm: true,
        user_metadata: { full_name: 'E2E WhatsApp', ...metadata },
      })
      expect(error).toBeNull()
      try {
        const row = await consentOf(data.user.id)
        expect(row.whatsapp_opt_in).toBe(expected)
        expect(row.whatsapp_consent_source).toBe(expected ? 'registration' : null)
        expect(Boolean(row.whatsapp_consent_at)).toBe(expected)
      } finally {
        await adminDb.auth.admin.deleteUser(data.user.id)
      }
    }
  })
})

test.describe('as a customer', () => {
  test.use({ storageState: authFile('customer') })
  test.beforeEach(resetCustomer)
  test.afterAll(resetCustomer)

  test('can turn WhatsApp on and off in the profile', async ({ page }) => {
    await page.goto('/account/profile')
    const toggle = page.getByRole('switch', { name: 'WhatsApp updates' })
    await expect(toggle).not.toBeChecked()

    await toggle.click()
    await expect(toggle).toBeChecked()
    const given = await consentOf(customerId())
    expect(given).toMatchObject({ whatsapp_opt_in: true, whatsapp_consent_source: 'profile', whatsapp_withdrawn_at: null })
    expect(given.whatsapp_consent_at).toBeTruthy()
    expect(await recipient(customerId())).toBe(PHONE)

    await toggle.click()
    await expect(toggle).not.toBeChecked()
    const withdrawn = await consentOf(customerId())
    expect(withdrawn.whatsapp_opt_in).toBe(false)
    expect(withdrawn.whatsapp_withdrawn_at).toBeTruthy()
    expect(withdrawn.whatsapp_consent_at).toBe(given.whatsapp_consent_at)
    expect(await recipient(customerId())).toBeNull()
  })

  test('changing the phone number ends consent', async ({ page }) => {
    await page.goto('/account/profile')
    const toggle = page.getByRole('switch', { name: 'WhatsApp updates' })
    await toggle.click()
    await expect(toggle).toBeChecked()
    await page.getByLabel('Phone number').fill('+91 90000 00001')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByText('WhatsApp updates are now off because your phone number changed')).toBeVisible()
    await expect(toggle).not.toBeChecked()
    expect(await recipient(customerId())).toBeNull()
  })

  for (const tick of [false, true]) {
    test(`an enquiry with the box ${tick ? 'ticked records' : 'unticked does not record'} consent`, async ({ page }) => {
      await page.goto('/account/enquiries/new')
      await page.getByLabel('Type of event', { exact: true }).selectOption('wedding')
      await page.getByLabel('Date', { exact: true }).fill(isoInIndia(45))
      await page.getByLabel('Number of guests', { exact: true }).fill('50')
      await page.getByLabel('Venue name', { exact: true }).fill(`${E2E_TAG} WhatsApp Hall`)
      await page.getByRole('radio', { name: /Buffet/ }).check()
      await page.getByRole('button', { name: 'Continue' }).click()
      await page.getByRole('button', { name: /^Skip/ }).click()

      // The event's contact can be someone else; consent still covers the profile's number.
      await page.getByLabel('Phone', { exact: true }).fill('+91 90000 00002')
      const box = page.getByRole('checkbox', { name: CONSENT_BOX })
      await expect(box).not.toBeChecked()
      await expect(page.getByText(`on WhatsApp at ${PHONE}.`)).toBeVisible()
      if (tick) await box.check()
      await page.getByRole('button', { name: 'Continue' }).click()
      await expect(page.getByText(tick ? `Yes, to ${PHONE}` : 'No', { exact: true })).toBeVisible()
      await page.getByRole('button', { name: 'Send enquiry' }).click()
      await expect(page).toHaveURL(/\/account\/enquiries\/[0-9a-f-]{36}$/)

      const row = await consentOf(customerId())
      expect(row).toMatchObject({ phone: PHONE, whatsapp_opt_in: tick, whatsapp_consent_source: tick ? 'enquiry' : null })
      expect(await recipient(customerId())).toBe(tick ? PHONE : null)
    })
  }

  test('the owner sees the status, on desktop and phone', async ({ browser }) => {
    const { data: enquiry } = await adminDb.from('enquiries').select('id').eq('customer_id', customerId()).limit(1).single()
    const context = await browser.newContext({ storageState: authFile('admin') })
    const page = await context.newPage()
    const card = page.locator('section', { has: page.getByRole('heading', { name: 'WhatsApp consent' }) })

    await page.goto(`/admin/enquiries/${enquiry.id}`)
    await expect(card.getByText('Not opted in')).toBeVisible()

    const db = userDb(sessionOf('customer'))
    expect((await db.rpc('set_whatsapp_consent', { p_opt_in: true, p_source: 'profile', p_phone: PHONE })).error).toBeNull()
    await page.reload()
    await expect(card.getByText('Opted in', { exact: true })).toBeVisible()
    await expect(card.getByText('Profile page')).toBeVisible()
    await page.setViewportSize({ width: 412, height: 915 })
    expect(await horizontalOverflow(page)).toBeNull()

    expect((await db.rpc('set_whatsapp_consent', { p_opt_in: false })).error).toBeNull()
    await page.reload()
    await expect(card.getByText('Withdrawn').first()).toBeVisible()

    await page.goto('/admin/enquiries')
    await expect(page.getByText('WhatsApp: Withdrawn').first()).toBeVisible()
    expect(await horizontalOverflow(page)).toBeNull()
    await context.close()
  })

  test('consent cannot be written directly, or by the owner, and the sending gate is server-only', async () => {
    const id = customerId()
    for (const session of [sessionOf('customer'), await createSession(ACCOUNTS.admin.email)]) {
      const db = userDb(session)
      const write = await db.from('profiles').update({ whatsapp_opt_in: true }).eq('id', id)
      expect(write.error?.code).toBe('42501')
      const gate = await db.rpc('whatsapp_recipient', { p_customer_id: id })
      expect(gate.error).not.toBeNull()
    }
    expect((await consentOf(id)).whatsapp_opt_in).toBe(false)
  })
})
