// Unit tests for the quotation PDF helpers (api/_lib/quotationPdf.js). Run with `npm run test:unit`.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { advanceTerm, amountInWords, formatAmount, formatShortDate, renderQuotationPdf, termsToBullets } from '../../api/_lib/quotationPdf.js'
import { BUSINESS } from '../../src/constants/business.js'

describe('payment note in the standard terms', () => {
  test('uses the saved advance and balance when an advance is set', () => {
    assert.equal(
      advanceTerm({ advance_amount: '25000.00', balance_amount: '19840.00' }),
      'Advance of 25,000 to be given prior to the event. Balance of 19,840 on the day of the event.',
    )
  })

  test('keeps paise and drops the balance sentence when nothing is left to pay', () => {
    assert.equal(advanceTerm({ advance_amount: '1500.50', balance_amount: '0' }), 'Advance of 1,500.50 to be given prior to the event.')
  })

  test('falls back to the company wording when no advance is set', () => {
    assert.equal(advanceTerm({ advance_amount: '0' }), BUSINESS.defaultAdvanceTerm)
    assert.equal(advanceTerm({ advance_amount: null }), BUSINESS.defaultAdvanceTerm)
  })

  test('standard terms never contain the fixed 70% note when an advance is set', () => {
    const bullets = termsToBullets(null, { advance_amount: '25000', balance_amount: '19840' })
    assert.equal(bullets.length, BUSINESS.standardTerms.length)
    assert.ok(!bullets.some((b) => b.includes('70%')))
    assert.ok(!bullets.includes('{advance}'))
    assert.ok(bullets.includes('Advance of 25,000 to be given prior to the event. Balance of 19,840 on the day of the event.'))
  })

  test('standard terms use the 70/30 wording when no advance is set', () => {
    const bullets = termsToBullets('   ', { advance_amount: '0' })
    assert.ok(bullets.includes(BUSINESS.defaultAdvanceTerm))
    assert.ok(!bullets.includes('{advance}'))
  })

  test("a version's own terms replace the standard ones, one bullet per line", () => {
    assert.deepEqual(termsToBullets('- Pay 50% now\n\n2. Rest later\n• No refunds', { advance_amount: '25000' }), ['Pay 50% now', 'Rest later', 'No refunds'])
  })
})

describe('formatting', () => {
  test('Indian grouping, paise only when present', () => {
    assert.equal(formatAmount(140000), '1,40,000')
    assert.equal(formatAmount('104337.08'), '1,04,337.08')
    assert.equal(formatAmount(null), '—')
  })

  test('dates as dd/mm/yyyy without a timezone shift', () => {
    assert.equal(formatShortDate('2026-11-24'), '24/11/2026')
    assert.equal(formatShortDate('2026-11-22T20:00:00Z'), '23/11/2026') // 1:30 am in India
  })

  test('amount in words', () => {
    assert.equal(amountInWords(711500), 'Rupees Seven Lakh Eleven Thousand Five Hundred Only')
  })
})

test('renders a PDF', async () => {
  const pdf = await renderQuotationPdf({
    quotation: { quotation_number: 'SCQ-TEST', status: 'sent', current_version_id: 'v' },
    version: {
      id: 'v', version_number: 1, status: 'sent', pricing_mode: 'itemised', guest_count: 30, subtotal: 1500,
      total_amount: 1500, advance_amount: 500, balance_amount: 1000, valid_until: null, sent_at: '2026-11-23T10:00:00Z',
      items: [{ dish_name: 'Garlic Naan', category_name: 'Breads', unit_price: 50, pricing_unit: 'per_person', quantity: 30, line_total: 1500, sort_order: 0 }],
    },
    enquiry: { contact_name: 'Test' },
    event: null,
  })
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-')
})
