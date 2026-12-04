// Unit tests for the Customer & Event Master (src/export/master.js and masterSheets).
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { strFromU8, unzipSync } from 'fflate'
import { ENQUIRY_STATUS } from '../../src/constants/enquiry.js'
import { indexData, buildExportSheets, masterRows, menuText } from '../../src/export/sheets.js'
import { buildMasterRows, filterRows, sortRows } from '../../src/export/master.js'
import { buildWorkbook } from '../../src/export/xlsx.js'

const STATUSES = Object.keys(ENQUIRY_STATUS)
const person = (id, full_name, extra) => ({ id, role: 'customer', full_name, email: `${id}@example.com`, phone: null, created_at: `2026-01-0${id.at(-1)}T00:00:00Z`, ...extra })
const enquiry = (id, customer_id, status, extra) => ({
  id, customer_id, status, enquiry_number: `SCE-${id}`, contact_name: `Contact ${id}`, contact_phone: '022 5555 1234', contact_email: 'contact@example.com',
  submitted_at: '2026-02-01T00:00:00Z', ...extra,
})

/** c1: one event in every status. c2: none. c3: one quoted event. a4: an owner with an old enquiry. */
function fixture() {
  const enquiries = [
    ...STATUSES.map((s, i) => enquiry(`e${i}`, 'c1', s, { submitted_at: `2026-02-0${i + 1}T00:00:00Z` })),
    enquiry('e8', 'c3', 'quoted'),
    enquiry('e9', 'a4', 'completed'),
  ]
  const version = (id, quotation_id, n, status, total) => ({ id, quotation_id, version_number: n, status, total_amount: total, advance_amount: 100, balance_amount: total - 100, valid_until: '2026-03-01' })
  return {
    profiles: [
      person('c3', 'Ravi'),
      person('c1', 'Asha Sharma', { phone: '+91 98765 43210', company_name: 'Sharma & Co', address: 'Account address' }),
      person('c2', 'Meera'),
      person('a4', 'Owner', { role: 'admin' }),
      person('a5', 'Second owner', { role: 'admin' }),
    ],
    enquiries,
    eventDetails: enquiries.map((e, i) => ({ id: `d${i}`, enquiry_id: e.id, event_type: i ? 'wedding' : 'other', event_type_other: i ? null : 'Naming ceremony', event_date: `2026-0${9 - i}-15`, venue_name: `Hall ${i}`, guest_count: (i + 1) * 100, service_type: 'buffet' })),
    menuSelections: [
      { id: 'm1', enquiry_id: 'e3', dish_name: 'Paneer Tikka', category_name: 'Starters', pricing_unit: 'per_person', quantity: '400.00' },
      { id: 'm2', enquiry_id: 'e3', dish_name: 'Dal Makhani', category_name: 'Mains', pricing_unit: 'per_kg', quantity: '3.50' },
    ],
    quotations: [
      { id: 'q1', quotation_number: 'SCQ-1', enquiry_id: 'e3', customer_id: 'c1', status: 'accepted', current_version_id: 'v2', created_at: '2026-02-10' },
      { id: 'q2', quotation_number: 'SCQ-2', enquiry_id: 'e8', customer_id: 'c3', status: 'sent', current_version_id: 'v3', created_at: '2026-02-11' },
      { id: 'q3', quotation_number: 'SCQ-3', enquiry_id: 'e1', customer_id: 'c1', status: 'draft', current_version_id: null, created_at: '2026-02-12' },
    ],
    quotationVersions: [version('v1', 'q1', 1, 'superseded', 5000), version('v2', 'q1', 2, 'sent', 6000), version('v3', 'q2', 1, 'sent', 900), version('v4', 'q3', 1, 'draft', 1)],
    quotationItems: [
      { id: 'i1', version_id: 'v1', dish_name: 'Old item', pricing_unit: 'per_plate', quantity: 1, sort_order: 1 },
      { id: 'i2', version_id: 'v2', dish_name: 'Kulfi', pricing_unit: 'per_plate', quantity: 400, sort_order: 1 },
    ],
  }
}

const ids = (rows) => rows.map((r) => r.id)
const cell = (s, header, row) => {
  const found = s.columns.filter((c) => c.header === header)
  assert.equal(found.length, 1, `one "${header}" column in ${s.name}`)
  return found[0].value(row)
}
const withToday = (data, today) => {
  const full = { adminNotes: [], statusHistory: [], quotationNegotiations: [], ...data }
  return buildMasterRows(full, indexData(full), today)
}

describe('master rows', () => {
  const rows = withToday(fixture(), '2026-02-20')

  test('one row per event in every status, and one row per customer without events', () => {
    assert.equal(rows.length, STATUSES.length + 1 + 1 + 1)
    assert.equal(new Set(ids(rows)).size, rows.length, 'no duplicates')
    const asha = rows.filter((r) => r.customer.id === 'c1')
    assert.deepEqual(new Set(asha.map((r) => r.enquiry.status)), new Set(STATUSES))
    assert.ok(asha.every((r) => r.eventCount === STATUSES.length))
    const meera = rows.filter((r) => r.customer.id === 'c2')
    assert.deepEqual(meera.map((r) => [r.enquiry, r.payment, r.menu.length]), [[null, null, 0]])
  })

  test("an owner account is listed only if it has enquiries, so no enquiry is lost", () => {
    assert.deepEqual(rows.filter((r) => r.customer.role === 'admin').map((r) => r.id), ['e9'])
  })

  test('an enquiry whose account was not in the profiles read is still listed', () => {
    const data = fixture()
    data.enquiries.push(enquiry('late', 'c9', 'submitted'))
    const row = withToday(data, '2026-02-20').find((r) => r.id === 'late')
    assert.equal(row.customer.full_name, 'Contact late')
    assert.equal(row.event, null)
    assert.ok(buildExportSheets('master', data).every((s) => s.rows.length))
  })

  test('uses the current quotation version; payment is never guessed', () => {
    const row = (id) => rows.find((r) => r.id === id)
    assert.equal(row('e3').version.total_amount, 6000)
    assert.deepEqual(row('e3').quotedItems.map((i) => i.dish_name), ['Kulfi'])
    assert.equal(row('e3').payment, 'not_recorded')
    assert.equal(row('e1').quotationStatus, 'draft')
    assert.equal(row('e1').version, null, 'a draft is not a quoted total')
    assert.equal(row('e1').payment, 'none')
    assert.equal(row('e8').quotationStatus, 'sent')
    assert.equal(withToday(fixture(), '2026-03-02').find((r) => r.id === 'e8').quotationStatus, 'expired')
  })
})

describe('search, filters and sorting', () => {
  const rows = withToday(fixture(), '2026-02-20')

  test('search covers customer, event, menu and numbers, with every word required', () => {
    const find = (q) => ids(filterRows(rows, { q }))
    assert.equal(find('asha').length, 7)
    assert.deepEqual(find('ASHA naming'), ['e0'])
    assert.deepEqual(find('asha nothing'), [])
    assert.deepEqual(find('dal makhani'), ['e3'])
    assert.deepEqual(find('scq-2'), ['e8'])
    assert.equal(find('9876543210').length, 7, 'ignores phone formatting')
    assert.equal(find('+91 98765').length, 7)
    assert.deepEqual(find('meera'), ['customer-c2'])
    assert.equal(find('  ').length, rows.length)
  })

  test('filters', () => {
    for (const s of STATUSES) assert.ok(filterRows(rows, { status: s }).every((r) => r.enquiry.status === s) && filterRows(rows, { status: s }).length)
    assert.deepEqual(ids(filterRows(rows, { status: 'none' })), ['customer-c2'])
    assert.deepEqual(ids(filterRows(rows, { type: 'other' })), ['e0'])
    assert.deepEqual(ids(filterRows(rows, { quote: 'accepted' })), ['e3'])
    assert.equal(filterRows(rows, { quote: 'none' }).length, 6, 'events without a quotation, not customers without events')
    assert.deepEqual(ids(filterRows(rows, { from: '2026-09-15', to: '2026-09-15' })), ['e0'], 'dates are inclusive')
  })

  test('sorting keeps every row and puts customers without events last both ways', () => {
    for (const dir of ['asc', 'desc']) {
      const sorted = sortRows(rows, 'guests', dir)
      assert.equal(sorted.length, rows.length)
      assert.equal(sorted.at(-1).id, 'customer-c2')
      const guests = sorted.slice(0, -1).map((r) => r.event.guest_count)
      assert.deepEqual(guests, [...guests].sort((a, b) => (dir === 'asc' ? a - b : b - a)))
    }
    assert.equal(sortRows(rows, 'customer', 'asc')[0].customer.full_name, 'Asha Sharma')
    assert.equal(sortRows(rows, 'customer', 'desc')[0].customer.full_name, 'Ravi')
  })
})

describe('master workbook', () => {
  const data = fixture()
  const sheets = buildExportSheets('master', data)
  const [customers, events, all] = sheets

  test('three sheets with every record', () => {
    assert.deepEqual(sheets.map((s) => [s.name, s.rows.length]), [['Customer Master', 4], ['Event Master', 9], ['Consolidated Customer & Event', 10]])
    assert.equal(cell(customers, 'Enquiries', customers.rows.find((p) => p.id === 'c1')), 7)
    assert.equal(cell(customers, 'Enquiries', customers.rows.find((p) => p.id === 'c2')), 0)
    for (const s of sheets) assert.equal(new Set(s.columns.map((c) => c.header)).size, s.columns.length, `unique headers in ${s.name}`)
  })

  test('the consolidated sheet joins customer, event, menu, quotation and payment', () => {
    const r = all.rows.find((x) => x.id === 'e3')
    const value = (h) => cell(all, h, r)
    assert.equal(value('Full name'), 'Asha Sharma')
    assert.equal(value('Account Address'), 'Account address')
    assert.equal(value('Status'), 'Confirmed')
    assert.equal(value('Selected menu'), 'Dal Makhani (3.5 kg); Paneer Tikka (400 guests)')
    assert.equal(value('Quoted menu'), 'Kulfi (400 plates)')
    assert.equal(value('Quotation no.'), 'SCQ-1')
    assert.equal(value('Quotation status'), 'Accepted')
    assert.equal(value('Quoted total (₹)'), 6000)
    assert.equal(value('Advance payable (₹)'), 100)
    assert.equal(value('Payment status'), 'Not recorded')
    assert.equal(value('Customer ID'), 'c1')
    assert.equal(value('Enquiry ID'), 'e3')
    const none = all.rows.find((x) => x.id === 'customer-c2')
    assert.equal(cell(all, 'Full name', none), 'Meera')
    for (const c of events.columns) if (all.columns.includes(c)) assert.ok(!c.value(none), `${c.header} is blank without an event`)
  })

  test('thousands of records all reach the file', () => {
    const big = { profiles: [], enquiries: [], eventDetails: [] }
    for (let i = 0; i < 2500; i++) {
      big.profiles.push(person(`c${i}-1`, `Customer ${i}`))
      for (let n = 0; n < i % 3; n++) big.enquiries.push(enquiry(`e${i}-${n}`, `c${i}-1`, STATUSES[(i + n) % 7]))
    }
    const without = big.profiles.length - new Set(big.enquiries.map((e) => e.customer_id)).size
    assert.equal(masterRows(big).length, big.enquiries.length + without)
    const files = unzipSync(buildWorkbook(buildExportSheets('master', big)))
    const count = (n) => strFromU8(files[`xl/worksheets/sheet${n}.xml`]).match(/<row /g).length - 1
    assert.deepEqual([1, 2, 3].map(count), [2500, big.enquiries.length, big.enquiries.length + without])
  })

  test('a menu too long for one Excel cell says so instead of being cut off', () => {
    const items = Array.from({ length: 400 }, (_, i) => ({ dish_name: `${i} ${'x'.repeat(115)}`, quantity: 1, pricing_unit: 'per_plate' }))
    const text = menuText(items)
    assert.ok(text.length < 32_767)
    const shown = text.split('; ').length - 1
    assert.match(text, new RegExp(`and ${400 - shown} more`))
    assert.equal(menuText([]), '')
  })
})
