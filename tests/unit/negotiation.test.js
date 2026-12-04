// Unit tests for quotation negotiation (src/utils/negotiation.js) and its place in the exports.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { NEGOTIATION_KINDS, NEGOTIATION_STATUS } from '../../src/constants/quotation.js'
import { buildExportSheets } from '../../src/export/sheets.js'
import { applyRequest, meetsRequest, negotiationStatus, negotiationTimeline, openRequest, requestSummary } from '../../src/utils/negotiation.js'
import { computeTotals } from '../../src/utils/quotation.js'

const entry = (id, kind, extra) => ({
  id, kind, quotation_id: 'q1', version_id: 'v1', actor_id: kind === 'request' ? 'c1' : 'a1', actor_role: kind === 'request' || kind.startsWith('customer') ? 'customer' : 'admin',
  request_types: [], amount: null, guest_count: null, message: null, created_at: `2026-12-0${id}T10:00:00Z`, ...extra,
})
const ask = entry(2, 'request', { request_types: ['price', 'guests'], amount: 90000, guest_count: 80, message: 'Too high' })
const counter = entry(3, 'counter', { version_id: 'v2', amount: 95000, message: 'Our best' })
const accepted = entry(4, 'customer_accepted', { version_id: 'v2', amount: 95000 })

describe('negotiation state', () => {
  test('the latest entry decides, whatever order the rows arrive in', () => {
    assert.equal(negotiationStatus([]), null)
    assert.equal(negotiationStatus(undefined), null)
    assert.equal(negotiationStatus([ask]), 'pending')
    assert.equal(negotiationStatus([counter, ask]), 'countered')
    assert.equal(negotiationStatus([accepted, ask, counter]), 'closed_accepted')
    assert.equal(openRequest([ask]), ask)
    assert.equal(openRequest([counter, ask]), null)
    assert.equal(openRequest([entry(9, 'reject'), entry(10, 'request')]).id, 10, 'ids compare as numbers')
  })

  test('every kind has a label and a status', () => {
    for (const kind of Object.keys(NEGOTIATION_KINDS).filter((k) => k !== 'sent')) assert.ok(NEGOTIATION_STATUS[negotiationStatus([entry(1, kind)])], kind)
  })

  test('the timeline adds versions sent on their own, once, and never drafts', () => {
    const versions = [
      { id: 'v3', version_number: 3, total_amount: 1, sent_at: null },
      { id: 'v2', version_number: 2, total_amount: 95000, sent_at: '2026-12-03T10:00:00Z' },
      { id: 'v1', version_number: 1, total_amount: 105000, sent_at: '2026-12-01T10:00:00Z' },
    ]
    const timeline = negotiationTimeline({ negotiations: [accepted, counter, ask], versions })
    assert.deepEqual(timeline.map((e) => [e.kind, e.version_number, e.amount]), [['sent', 1, 105000], ['request', 1, 90000], ['counter', 2, 95000], ['customer_accepted', 2, 95000]])
    assert.deepEqual(negotiationTimeline({ negotiations: [], versions }), [])
  })

  test('request summary', () => {
    assert.equal(requestSummary(ask), 'Better price, Guest count · budget ₹90,000.00 · 80 guests')
    assert.equal(requestSummary(entry(1, 'request', { request_types: ['menu'] })), 'Menu changes')
  })
})

describe("filling in the customer's terms", () => {
  const form = (extra) => ({
    pricing_mode: 'per_person', guest_count: '100', per_person_rate: '1000', additional_charges: [{ label: 'Transport', amount: '1500' }],
    discount_type: 'percent', discount_value: '2', gst_rate: '5', advance_amount: '',
    items: [{ quantity: '100', pricing_unit: 'per_plate', unit_price: '50' }, { quantity: '12', pricing_unit: 'per_kg', unit_price: '400' }], ...extra,
  })

  test('reaches the budget without going over, for awkward amounts and tax rates', () => {
    for (const gst of ['0', '5', '12.5', '18', '28', '']) {
      for (const amount of [1, 999.99, 50000, 77777.77, 90000.01]) {
        const original = form({ gst_rate: gst })
        const before = structuredClone(original)
        const request = { amount, guest_count: null }
        const total = computeTotals(applyRequest(original, request)).total_amount
        assert.ok(total <= amount && amount - total < 0.03, `${gst}% ${amount}: ${total}`)
        assert.ok(meetsRequest(applyRequest(original, request), request))
        assert.deepEqual(original, before, 'the saved form is not changed')
      }
    }
  })

  test('guest count: per-guest quantities follow, others stay', () => {
    const next = applyRequest(form(), { amount: null, guest_count: 80 })
    assert.equal(next.guest_count, '80')
    assert.deepEqual(next.items.map((i) => i.quantity), ['80', '12'])
    assert.equal(next.discount_type, 'percent', 'no budget asked for, so the discount is untouched')
  })

  test('a budget already met keeps the price; what is asked for decides an acceptance', () => {
    assert.equal(applyRequest(form(), { amount: 5000000, guest_count: null }).discount_value, '2')
    assert.equal(meetsRequest(form(), { amount: 1000, guest_count: null }), false)
    assert.equal(meetsRequest(form(), { amount: null, guest_count: 80 }), false)
    assert.equal(meetsRequest(form(), { amount: null, guest_count: null }), true, 'menu-only requests are judged by the owner')
  })
})

test('exports: every step in its own sheet, and the history on the event in the master', () => {
  const version = (id, n, total) => ({ id, quotation_id: 'q1', version_number: n, status: 'sent', total_amount: total, valid_until: '2027-01-01' })
  const data = {
    profiles: [{ id: 'c1', role: 'customer', full_name: 'Asha', created_at: '2026-01-01' }, { id: 'a1', role: 'admin', full_name: 'Owner', created_at: '2026-01-01' }],
    enquiries: [{ id: 'e1', enquiry_number: 'SCE-1', customer_id: 'c1', status: 'confirmed', submitted_at: '2026-11-01' }, { id: 'e2', enquiry_number: 'SCE-2', customer_id: 'c1', status: 'submitted', submitted_at: '2026-11-02' }],
    quotations: [{ id: 'q1', quotation_number: 'SCQ-1', enquiry_id: 'e1', customer_id: 'c1', status: 'accepted', current_version_id: 'v2', created_at: '2026-12-01' }],
    quotationVersions: [version('v1', 1, 105000), version('v2', 2, 95000)],
    quotationNegotiations: [accepted, counter, ask],
  }
  const value = (sheet, header, row) => sheet.columns.find((c) => c.header === header).value(row)
  const log = buildExportSheets('quotations', data).find((s) => s.name === 'Quotation Negotiations')
  assert.deepEqual(log.rows.map((r) => r.id), [2, 3, 4])
  assert.deepEqual(['User', 'Action', 'Amount (₹)', 'Guests', 'Message', 'Version'].map((h) => value(log, h, log.rows[0])), ['Asha', 'Changes requested', 90000, 80, 'Too high', 1])
  assert.equal(value(log, 'User', log.rows[1]), 'Owner')

  const master = buildExportSheets('master', data)[2]
  const [negotiated, plain] = ['e1', 'e2'].map((id) => master.rows.find((r) => r.id === id))
  assert.equal(value(master, 'Negotiation status', negotiated), 'Agreed')
  assert.equal(value(master, 'Last requested budget (₹)', negotiated), 90000)
  const lines = value(master, 'Negotiation history', negotiated).split('\n')
  assert.equal(lines.length, 3)
  assert.match(lines[0], /Customer: Changes requested \| Better price, Guest count \| ₹90,000.00 \| 80 guests \| "Too high"/)
  for (const h of ['Negotiation status', 'Last requested budget (₹)', 'Negotiation history']) assert.ok(!value(master, h, plain), h)
})
