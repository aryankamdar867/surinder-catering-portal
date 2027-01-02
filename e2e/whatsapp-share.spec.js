import { authFile, expect, horizontalOverflow, test } from './support/fixtures.js'
import { adminDb } from './support/env.js'
import { normaliseIndianMobile } from '../src/utils/whatsapp.js'

// "Send via WhatsApp" on the owner's quotation page. Read-only against live data: the share sheet
// is a stand-in (nothing leaves the browser) and wa.me is intercepted, so no message is sent and
// no real WhatsApp page opens.

test.use({ storageState: authFile('admin') })

let target = null // an approved, valid quotation whose customer has a valid mobile

test.beforeAll(async () => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
  const { data, error } = await adminDb
    .from('quotations')
    .select('id, status, current_version_id, enquiry:enquiries(contact_phone, contact_email), versions:quotation_versions!quotation_versions_quotation_id_fkey(id, status, pricing_pending, valid_until, total_amount)')
    .in('status', ['sent', 'accepted'])
  if (error) throw error
  const ok = data.filter((q) => {
    const v = q.versions.find((x) => x.id === q.current_version_id)
    return v && v.status === 'sent' && !v.pricing_pending && v.total_amount !== null &&
      (q.status === 'accepted' || !v.valid_until || v.valid_until >= today) &&
      normaliseIndianMobile(q.enquiry?.contact_phone)
  })
  // Prefer test data (example.com) over real customers.
  target = ok.find((q) => q.enquiry?.contact_email?.endsWith('@example.com')) ?? ok[0] ?? null
})

/** Replaces the browser's share sheet: records what would be shared, or fails with `fail`. */
function fakeShareSheet({ fail }) {
  window.__shared = []
  navigator.canShare = (data) => !data?.files || data.files.every((f) => f.type === 'application/pdf')
  navigator.share = async (data) => {
    const files = await Promise.all((data.files ?? []).map(async (f) => ({ name: f.name, type: f.type, size: f.size, head: await f.slice(0, 5).text() })))
    window.__shared.push({ text: data.text, title: data.title, url: data.url, files })
    if (fail) throw new DOMException(fail, fail)
  }
}
const noWebShare = () => {
  delete Navigator.prototype.share
  delete Navigator.prototype.canShare
}

async function stubWhatsapp(context) {
  await context.route('https://wa.me/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>wa.me stand-in</title>' }))
}

async function openRow(page) {
  await page.goto(`/admin/quotations/${target.id}`)
  const row = page.locator('div', { has: page.getByText('WhatsApp', { exact: true }) }).filter({ has: page.getByRole('button', { name: 'Send via WhatsApp' }).or(page.getByRole('link', { name: 'Send via WhatsApp' })) }).last()
  await expect(row).toBeVisible()
  return row
}

test('phone: shares the generated PDF and the message through the share sheet', async ({ page, context }) => {
  test.skip(!target, 'no approved quotation with a valid mobile')
  await stubWhatsapp(context)
  await page.addInitScript(fakeShareSheet, { fail: null })
  const row = await openRow(page)
  const send = row.getByRole('button', { name: 'Send via WhatsApp' })
  await expect(send).toBeEnabled({ timeout: 30_000 }) // the PDF is prepared in advance
  await expect(row.getByRole('link', { name: 'Open chat & download PDF' })).toHaveAttribute('rel', 'noopener noreferrer')

  let popup = false
  page.on('popup', () => (popup = true))
  await send.click()
  await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(1)
  const [shared] = await page.evaluate(() => window.__shared)
  expect(shared.files).toHaveLength(1)
  expect(shared.files[0]).toMatchObject({ type: 'application/pdf', head: '%PDF-' })
  expect(shared.files[0].name).toMatch(/\.pdf$/)
  expect(shared.files[0].size).toBeGreaterThan(1000)
  expect(shared.text).toContain('Your quotation from Surinder Caterers is ready.')
  expect(shared.text).toMatch(/Estimated Total: ₹[\d,]+/)
  expect(shared.url).toBeUndefined()
  await expect(page.getByText(/^Shared\. Check the message in WhatsApp/)).toBeVisible()
  expect(popup).toBe(false)
  expect(await horizontalOverflow(page)).toBeNull()
})

test('desktop without Web Share: opens the chat with the message and downloads the PDF', async ({ page, context }) => {
  test.skip(!target, 'no approved quotation with a valid mobile')
  await stubWhatsapp(context)
  await page.addInitScript(noWebShare)
  const row = await openRow(page)
  const send = row.getByRole('link', { name: 'Send via WhatsApp' })
  await expect(send).toHaveAttribute('target', '_blank')
  await expect(send).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(row.getByText(/Opens a chat with \+91 \d{5} \d{5}/)).toBeVisible()

  const [popup, download] = await Promise.all([page.waitForEvent('popup'), page.waitForEvent('download', { timeout: 30_000 }), send.click()])
  const url = new URL(popup.url())
  expect(url.origin).toBe('https://wa.me')
  expect(url.pathname).toMatch(/^\/91[6-9]\d{9}$/)
  expect(url.searchParams.get('text')).toContain('Your quotation from Surinder Caterers is ready.')
  expect(download.suggestedFilename()).toMatch(/\.pdf$/)
  await expect(page.getByText('PDF downloaded. Attach it in the WhatsApp chat, then press Send.')).toBeVisible()
})

test('share sheet refuses the file: falls back to download + chat', async ({ page, context }) => {
  test.skip(!target, 'no approved quotation with a valid mobile')
  await stubWhatsapp(context)
  await page.addInitScript(fakeShareSheet, { fail: 'DataError' })
  const row = await openRow(page)
  const send = row.getByRole('button', { name: 'Send via WhatsApp' })
  await expect(send).toBeEnabled({ timeout: 30_000 })
  const [download] = await Promise.all([page.waitForEvent('download'), send.click()])
  expect(download.suggestedFilename()).toMatch(/\.pdf$/)
  await expect(page.getByText(/Sharing isn’t available here, so the PDF was downloaded/)).toBeVisible()
})
