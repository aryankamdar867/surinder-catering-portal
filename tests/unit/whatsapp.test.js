// Unit tests for "Send via WhatsApp" (src/utils/whatsapp.js, src/utils/quotationWhatsapp.js).
// Run with `npm run test:unit`.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { WHATSAPP_LINK_ATTRS, buildWhatsAppLink, firstValidMobile, normaliseIndianMobile } from '../../src/utils/whatsapp.js'
import { NO_VALID_NUMBER, buildQuotationMessage, quotationShareStatus, quotationWhatsapp } from '../../src/utils/quotationWhatsapp.js'

describe('normaliseIndianMobile', () => {
  test('accepts 10-digit mobiles and common formatting and prefixes', () => {
    for (const raw of [
      '9876543210',
      '98765 43210',
      '(98765) 43210',
      '98765-43210',
      '987.654.3210',
      '+91 98765 43210',
      '+91-98765-43210',
      '+91 (98765) 43210',
      '919876543210',
      '91 98765 43210',
      '0091 98765 43210',
      '09876543210',
      ' 98765 43210 ',
    ]) assert.equal(normaliseIndianMobile(raw), '919876543210', raw)
    assert.equal(normaliseIndianMobile('6000000000'), '916000000000')
  })

  test('rejects missing, short, long, landline, foreign and non-numeric numbers', () => {
    for (const raw of [
      null, undefined, '', '   ', '12345', '987654321', '98765432101', '91987654321012',
      '5876543210', '0112345678', '+910112345678', '+1 415 555 0100', '+44 7700 900123', '98765abc10', 'n/a', '++919876543210',
    ]) assert.equal(normaliseIndianMobile(raw), null, String(raw))
  })

  test('firstValidMobile skips invalid candidates', () => {
    assert.equal(firstValidMobile(null, '12345', '+91 98765 43210'), '919876543210')
    assert.equal(firstValidMobile(undefined, ''), null)
  })
})

describe('buildWhatsAppLink', () => {
  test('URL-encodes line breaks, ₹, commas, ampersands and links', () => {
    const href = buildWhatsAppLink('919876543210', 'Hi A & B,\nTotal: ₹1,20,000\nhttps://x.in/q?a=1')
    assert.equal(href, 'https://wa.me/919876543210?text=Hi%20A%20%26%20B%2C%0ATotal%3A%20%E2%82%B91%2C20%2C000%0Ahttps%3A%2F%2Fx.in%2Fq%3Fa%3D1')
    assert.equal(new URL(href).searchParams.get('text'), 'Hi A & B,\nTotal: ₹1,20,000\nhttps://x.in/q?a=1')
  })

  test('refuses anything that is not international digits', () => {
    for (const bad of [null, '', '+919876543210', '98765 43210', '0919876543210', '12', 'abc']) assert.equal(buildWhatsAppLink(bad, 'x'), null, String(bad))
    assert.equal(buildWhatsAppLink('919876543210'), 'https://wa.me/919876543210')
  })

  test('opens in a new tab without an opener', () => {
    assert.deepEqual({ ...WHATSAPP_LINK_ATTRS }, { target: '_blank', rel: 'noopener noreferrer' })
  })
})

// A sent, approved, fully priced quotation valid far into the future.
const version = (over = {}) => ({
  id: 'v2', version_number: 2, status: 'sent', pricing_mode: 'per_person', pricing_pending: false,
  guest_count: 250, total_amount: 275000, valid_until: '2099-12-31', ...over,
})
const quotation = (over = {}, v = version()) => ({
  id: '11111111-2222-3333-4444-555555555555', quotation_number: 'Q-2027-0001', customer_id: 'cust-1',
  status: 'sent', approval_status: 'approved', current_version_id: v.id, versions: [v],
  enquiry: {
    contact_name: 'Priya Sharma', contact_phone: '+91 98765 43210',
    event: { event_type: 'wedding', event_type_other: null, event_date: '2027-02-13', guest_count: 240 },
  },
  ...over,
})

describe('quotationShareStatus', () => {
  test('an approved, sent or accepted, priced, in-date version is shareable', () => {
    assert.deepEqual(quotationShareStatus(quotation()), { ok: true })
    assert.deepEqual(quotationShareStatus(quotation({ status: 'accepted' })), { ok: true })
    // An accepted quotation stays shareable after its valid-until date.
    const old = version({ valid_until: '2020-01-01' })
    assert.deepEqual(quotationShareStatus(quotation({ status: 'accepted' }, old)), { ok: true })
  })

  test('shareable immediately after approval, and while a revision is drafted or awaiting approval', () => {
    // approve_quotation() makes the version sent + current in one step.
    assert.deepEqual(quotationShareStatus(quotation({ approval_status: 'approved' })), { ok: true })
    // Creating a revision sets approval_status back to draft; the customer still sees the approved version.
    for (const a of ['draft', 'pending_approval', 'changes_requested', 'rejected']) {
      const v = version()
      const q = quotation({ approval_status: a }, v)
      q.versions.push({ id: 'v3', status: 'draft', pricing_pending: true, total_amount: null })
      assert.deepEqual(quotationShareStatus(q), { ok: true }, a)
    }
  })

  test('tentative, unapproved, rejected, withdrawn, expired and draft quotations are not', () => {
    const cases = [
      // Never approved: the only version is a draft and nothing is current.
      ...['draft', 'pending_approval', 'changes_requested', 'rejected'].map((a) => [
        `never approved (${a})`,
        quotation({ status: 'draft', approval_status: a, current_version_id: null }, version({ status: 'draft' })),
      ]),
      ['superseded version', quotation({}, version({ status: 'superseded' }))],
      ['version is not the current one', quotation({ current_version_id: 'other' })],
      ['declined by customer', quotation({ status: 'rejected' })],
      ['withdrawn', quotation({ status: 'withdrawn' })],
      ['draft status', quotation({ status: 'draft' })],
      ['tentative (pricing pending)', quotation({}, version({ pricing_pending: true }))],
      ['expired', quotation({}, version({ valid_until: '2020-01-01' }))],
      ['no total', quotation({}, version({ total_amount: null }))],
      ['draft version', quotation({}, version({ status: 'draft' }))],
      ['no current version', quotation({ current_version_id: null })],
    ]
    for (const [name, q] of cases) {
      const s = quotationShareStatus(q)
      assert.equal(s.ok, false, name)
      assert.ok(s.reason, name)
    }
    assert.equal(quotationWhatsapp({ quotation: quotation({ status: 'withdrawn' }) }).href, null)
  })
})

describe('quotation message', () => {
  test('single-function message matches the template, with Indian formatting', () => {
    const r = quotationWhatsapp({ quotation: quotation(), customer: { phone: '98765-43210' }, origin: 'https://example.in/' })
    assert.equal(r.phone, '919876543210')
    assert.equal(r.reason, null)
    assert.equal(
      r.message,
      [
        'Hi Priya Sharma,',
        '',
        'Your quotation from Surinder Caterers is ready.',
        '',
        'Event: Wedding',
        'Date: Sat, 13 February 2027',
        'Guests: 250',
        'Estimated Total: ₹2,75,000',
        '',
        'View your quotation: https://example.in/account/quotations/11111111-2222-3333-4444-555555555555',
        '',
        'Please let us know if you require any changes.',
        '',
        'Thank you,',
        'Surinder Caterers',
      ].join('\n'),
    )
    assert.equal(r.href, `https://wa.me/919876543210?text=${encodeURIComponent(r.message)}`)
  })

  test('paise are kept; lakhs/crores grouped; guests from the event when the version has none', () => {
    const v = version({ pricing_mode: 'itemised', guest_count: null, total_amount: 12345678.5 })
    const r = quotationWhatsapp({ quotation: quotation({}, v), origin: 'https://example.in' })
    assert.match(r.message, /^Guests: 240$/m)
    assert.match(r.message, /^Estimated Total: ₹1,23,45,678\.50$/m)
  })

  test('no link line without a portal account; falls back to the enquiry phone', () => {
    const r = quotationWhatsapp({ quotation: quotation({ customer_id: null }), customer: null, origin: 'https://example.in' })
    assert.equal(r.phone, '919876543210')
    assert.doesNotMatch(r.message, /View your quotation/)
    assert.doesNotMatch(r.message, /\.pdf|supabase/i)
  })

  test('registered phone wins over the enquiry phone', () => {
    const r = quotationWhatsapp({ quotation: quotation(), customer: { phone: '7012345678' } })
    assert.equal(r.phone, '917012345678')
  })

  test('missing or invalid numbers disable the button with the required message', () => {
    for (const [profilePhone, contactPhone] of [[null, null], ['', ''], ['12345', '0112345678'], [null, '+44 7700 900123']]) {
      const q = quotation()
      q.enquiry.contact_phone = contactPhone
      const r = quotationWhatsapp({ quotation: q, customer: { phone: profilePhone } })
      assert.equal(r.href, null)
      assert.equal(r.reason, NO_VALID_NUMBER)
      assert.equal(r.reason, 'No valid WhatsApp number')
    }
  })

  test('no separate WhatsApp consent record is needed', () => {
    for (const customer of [null, { phone: '9876543210' }, { phone: '9876543210', whatsapp_opt_in: false, whatsapp_withdrawn_at: '2026-12-01T00:00:00Z' }]) {
      const r = quotationWhatsapp({ quotation: quotation(), customer })
      assert.ok(r.href, JSON.stringify(customer))
    }
  })

  test('multiple functions: function-wise details and the combined total', () => {
    const v = version({ pricing_mode: 'package', total_amount: 450000 })
    const functions = [
      { name: 'Haldi', function_date: '2027-02-12', guest_count: 150, total: 120000 },
      { name: 'Wedding', function_date: '2027-02-13', guest_count: 400, total: 330000 },
    ]
    const r = quotationWhatsapp({ quotation: quotation({ customer_id: null }, v), functions })
    assert.equal(
      r.message,
      [
        'Hi Priya Sharma,',
        '',
        'Your quotation from Surinder Caterers is ready.',
        '',
        'Event: Wedding',
        'Functions:',
        '1. Haldi – Fri, 12 February 2027 – 150 guests – ₹1,20,000',
        '2. Wedding – Sat, 13 February 2027 – 400 guests – ₹3,30,000',
        'Combined Estimated Total: ₹4,50,000',
        '',
        'Please let us know if you require any changes.',
        '',
        'Thank you,',
        'Surinder Caterers',
      ].join('\n'),
    )
  })

  test('a single package function uses its own date and guests', () => {
    const v = version({ pricing_mode: 'package', guest_count: null })
    const r = quotationWhatsapp({ quotation: quotation({ customer_id: null }, v), functions: [{ name: 'Reception', function_date: '2027-03-01', guest_count: 180, total: 275000 }] })
    assert.match(r.message, /^Date: Mon, 1 March 2027$/m)
    assert.match(r.message, /^Guests: 180$/m)
  })

  test('missing event details read as "To be confirmed"; other event types use their own name', () => {
    const m = buildQuotationMessage({ customerName: '  ', eventType: 'Housewarming', eventDate: null, guestCount: null, totalAmount: 5000 })
    assert.match(m, /^Hi,$/m)
    assert.match(m, /^Event: Housewarming$/m)
    assert.match(m, /^Date: To be confirmed$/m)
    assert.match(m, /^Guests: To be confirmed$/m)
    assert.match(m, /^Estimated Total: ₹5,000$/m)
  })
})
