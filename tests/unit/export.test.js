// Unit tests for the owner data export (src/export). Run with `npm run test:unit`.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { strFromU8, unzipSync } from 'fflate'
import { PAGE_SIZE, fetchAllRows } from '../../src/export/fetchAll.js'
import { EXPORTS, buildExportSheets } from '../../src/export/sheets.js'
import { buildWorkbook, cellXml, columnName, dateToSerial, escapeXml, sheetNames, timestampToSerial } from '../../src/export/xlsx.js'

// ---------------------------------------------------------------------------- fake PostgREST
const hex = (n) => n.toString(16).padStart(12, '0')
const uuid = (n) => `00000000-0000-4000-8000-${hex(n)}`

/** Mimics supabase-js: from().select().order().limit().gt(), with a server-side row cap. */
function fakeClient(tables, { maxRows = 1000, log = [], onQuery } = {}) {
  return {
    from(table) {
      const q = { table, limit: Infinity, gt: null }
      const builder = {
        select: () => builder,
        order: (col, { ascending }) => (assert.equal(col, 'id'), assert.equal(ascending, true), builder),
        limit: (n) => ((q.limit = n), builder),
        gt: (col, v) => (assert.equal(col, 'id'), (q.gt = v), builder),
        then(resolve, reject) {
          try {
            onQuery?.(q)
            log.push({ ...q })
            if (tables[table] instanceof Error) return resolve({ data: null, error: tables[table] })
            const rows = [...tables[table]].sort((a, b) => a.id.localeCompare(b.id)).filter((r) => q.gt === null || r.id > q.gt)
            resolve({ data: rows.slice(0, Math.min(q.limit, maxRows)), error: null })
          } catch (e) {
            reject(e)
          }
        },
      }
      return builder
    },
  }
}
const rowsOf = (n, start = 0) => Array.from({ length: n }, (_, i) => ({ id: uuid(start + i), n: start + i }))

describe('fetchAllRows (every record, however many)', () => {
  test('reads all 2,537 rows across pages with a 1,000-row server cap', async () => {
    const log = []
    const rows = await fetchAllRows(fakeClient({ t: rowsOf(2537) }, { log }), 't')
    assert.equal(rows.length, 2537)
    assert.equal(new Set(rows.map((r) => r.id)).size, 2537, 'no duplicates')
    assert.equal(log.length, 4, '3 data pages + 1 empty page')
  })

  test('does not stop early when the server cap (300) is smaller than the page size', async () => {
    const rows = await fetchAllRows(fakeClient({ t: rowsOf(1234) }, { maxRows: 300 }), 't')
    assert.equal(rows.length, 1234)
  })

  test('exact multiple of the page size, and an empty table', async () => {
    assert.equal((await fetchAllRows(fakeClient({ t: rowsOf(PAGE_SIZE * 2) }), 't')).length, PAGE_SIZE * 2)
    assert.deepEqual(await fetchAllRows(fakeClient({ t: [] }), 't'), [])
  })

  test('rows inserted mid-export with earlier ids are not duplicated and nothing seen is lost', async () => {
    const table = rowsOf(2500, 10)
    let pages = 0
    const client = fakeClient({ t: table }, {
      onQuery: () => {
        if (++pages === 2) table.push({ id: uuid(1), n: -1 }) // lands before the cursor
      },
    })
    const rows = await fetchAllRows(client, 't')
    assert.equal(rows.length, 2500)
    assert.equal(new Set(rows.map((r) => r.id)).size, 2500)
  })

  test('propagates a database error (e.g. permission denied) instead of returning partial data', async () => {
    const err = Object.assign(new Error('permission denied for table profiles'), { code: '42501' })
    await assert.rejects(fetchAllRows(fakeClient({ t: err }), 't'), (e) => e.code === '42501' && e.table === 't')
  })

  test('refuses to loop forever if paging does not advance', async () => {
    const stuck = { from: () => { const b = { select: () => b, order: () => b, limit: () => b, gt: () => b, then: (r) => r({ data: [{ id: uuid(5) }], error: null }) }; return b } }
    await assert.rejects(fetchAllRows(stuck, 't'), /did not advance/)
  })

  test('can be cancelled', async () => {
    const c = new AbortController()
    c.abort(new Error('cancelled'))
    await assert.rejects(fetchAllRows(fakeClient({ t: rowsOf(5) }), 't', { signal: c.signal }), /cancelled/)
  })
})

// ---------------------------------------------------------------------------- xlsx writer
describe('xlsx writer', () => {
  test('column names', () => {
    assert.deepEqual([0, 25, 26, 51, 52, 701, 702, 16383].map(columnName), ['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA', 'XFD'])
  })

  test('dates and India-time timestamps become Excel serial numbers', () => {
    assert.equal(dateToSerial('1970-01-01'), 25569)
    assert.equal(dateToSerial('2027-02-14'), 46432)
    // 2026-11-23T18:30:00Z is 24 Nov 2026 00:00 IST
    assert.equal(timestampToSerial('2026-11-23T18:30:00.000Z'), dateToSerial('2026-11-24'))
    assert.equal(dateToSerial('not a date'), null)
  })

  test('text that looks like a formula is stored as plain text, never as a formula', () => {
    for (const v of ['=HYPERLINK("http://evil","x")', '+1+1', '-2', '@SUM(A1)']) {
      const xml = cellXml('A2', v)
      assert.match(xml, /t="inlineStr"/)
      assert.doesNotMatch(xml, /<f>/)
    }
  })

  test('escapes XML, strips invalid control characters, keeps emoji and drops lone surrogates', () => {
    assert.equal(escapeXml('a<b>&"c"'), 'a&lt;b&gt;&amp;&quot;c&quot;')
    assert.equal(escapeXml('x\u0000\u0007y\u000Bz'), 'xyz')
    assert.equal(escapeXml('tab\tnew\nline'), 'tab\tnew\nline')
    assert.equal(escapeXml('🎉 party'), '🎉 party')
    assert.equal(escapeXml('a\uD800b\uDC00c'), 'abc')
  })

  test('typed cells', () => {
    assert.equal(cellXml('B2', '1500.50', 'money'), '<c r="B2" s="4"><v>1500.5</v></c>')
    assert.equal(cellXml('B2', 120, 'integer'), '<c r="B2" s="5"><v>120</v></c>')
    assert.match(cellXml('B2', true, 'boolean'), />Yes</)
    assert.match(cellXml('B2', false, 'boolean'), />No</)
    assert.equal(cellXml('B2', null, 'money'), '')
    assert.equal(cellXml('B2', '', 'text'), '')
    assert.match(cellXml('B2', 'abc', 'money'), /t="inlineStr".*abc/, 'non-numbers are kept as text, not dropped')
    assert.match(cellXml('B2', ['Vegan', 'Jain']), />Vegan, Jain</)
    assert.equal(cellXml('B2', 'x'.repeat(40000)).match(/<t [^>]*>(x+)<\/t>/)[1].length, 32767, "Excel's cell limit")
  })

  test('sheet names are made valid and unique', () => {
    assert.deepEqual(sheetNames(['A/B', 'x'.repeat(40), 'Data', 'data', "'quoted'", '']), [
      'A B', 'x'.repeat(31), 'Data', 'data 2', 'quoted', 'Sheet',
    ])
  })

  test('builds a valid package with every part Excel needs', () => {
    const bytes = buildWorkbook([
      { name: 'One', columns: [{ header: 'A', value: (r) => r.a }], rows: [{ a: 1 }, { a: 2 }] },
      { name: 'Empty', columns: [{ header: 'B', value: (r) => r.b }], rows: [] },
    ])
    const files = unzipSync(bytes)
    for (const part of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']) {
      assert.ok(files[part], `missing ${part}`)
    }
    const wb = strFromU8(files['xl/workbook.xml'])
    assert.match(wb, /<sheet name="One" sheetId="1" r:id="rId1"\/>/)
    assert.match(wb, /<sheet name="Empty" sheetId="2" r:id="rId2"\/>/)
    const s1 = strFromU8(files['xl/worksheets/sheet1.xml'])
    assert.equal((s1.match(/<row /g) ?? []).length, 3)
    assert.match(s1, /<autoFilter ref="A1:A3"\/>/)
    assert.match(s1, /state="frozen"/)
  })
})

// ---------------------------------------------------------------------------- sheets
function fixture() {
  const p = (id, role, name) => ({ id, role, full_name: name, email: `${name.toLowerCase()}@example.com`, phone: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' })
  const profiles = [p('c1', 'customer', 'Asha'), p('c2', 'customer', 'Ravi'), p('a1', 'admin', 'Owner')]
  const statuses = ['submitted', 'under_review', 'quoted', 'confirmed', 'completed', 'cancelled', 'declined']
  const enquiries = statuses.map((status, i) => ({
    id: `e${i}`, enquiry_number: `SCE-2026-0000${i}`, customer_id: i % 2 ? 'c2' : 'c1', status,
    contact_name: 'Contact', contact_phone: '+91 98765 43210', contact_email: 'c@example.com',
    total_budget: null, per_person_budget: '500.00', budget_flexibility: 'flexible', estimated_menu_total: '0',
    submitted_at: `2026-0${i + 1}-01T00:00:00Z`, updated_at: `2026-0${i + 1}-02T00:00:00Z`,
  }))
  const eventDetails = enquiries.map((e, i) => ({
    id: `ed${i}`, enquiry_id: e.id, event_type: i === 0 ? 'other' : 'wedding', event_type_other: i === 0 ? 'Naming ceremony' : null,
    event_date: '2027-02-14', event_time: '18:30:00', venue_name: 'Hall', guest_count: 100 + i, service_type: 'buffet', cuisine_preferences: ['Punjabi', 'Gujarati'],
  }))
  const menuSelections = enquiries.flatMap((e, i) => [
    { id: `m${i}a`, enquiry_id: e.id, dish_id: 'd1', dish_name: 'Paneer Tikka', category_name: 'Starters', cuisine_name: 'Punjabi', unit_price: null, pricing_unit: 'per_person', dietary_labels: ['vegetarian'], tier: 'standard', quantity: '100', line_total: null, source: 'customer', created_at: e.submitted_at },
    { id: `m${i}b`, enquiry_id: e.id, dish_id: null, dish_name: 'Removed dish', category_name: 'Mains', cuisine_name: 'Punjabi', unit_price: '250.00', pricing_unit: 'per_kg', dietary_labels: [], tier: 'premium', quantity: '3.5', line_total: '875.00', source: 'ai', created_at: e.submitted_at },
  ])
  const quotations = [
    { id: 'q1', quotation_number: 'SCQ-2026-00001', enquiry_id: 'e3', customer_id: 'c2', status: 'accepted', current_version_id: 'v2', created_at: '2026-04-05T00:00:00Z' },
    { id: 'q2', quotation_number: 'SCQ-2026-00002', enquiry_id: 'e1', customer_id: 'c2', status: 'draft', current_version_id: null, created_at: '2026-04-06T00:00:00Z' },
    { id: 'q3', quotation_number: 'SCQ-2026-00003', enquiry_id: 'e5', customer_id: 'c2', status: 'withdrawn', current_version_id: 'v4', created_at: '2026-04-07T00:00:00Z' },
  ]
  const v = (id, quotation_id, version_number, status, total) => ({ id, quotation_id, version_number, status, pricing_mode: 'per_person', guest_count: 100, per_person_rate: '500', total_amount: total, advance_amount: '0', balance_amount: total, additional_charges: [{ label: 'Transport', amount: 1500 }], discount_type: 'none', gst_rate: '5.00', valid_until: '2027-01-01', sent_at: status === 'draft' ? null : '2026-04-06T10:00:00Z' })
  const quotationVersions = [v('v1', 'q1', 1, 'superseded', '50000'), v('v2', 'q1', 2, 'sent', '55000'), v('v3', 'q2', 1, 'draft', '0'), v('v4', 'q3', 1, 'sent', '42000')]
  const quotationItems = quotationVersions.map((ver, i) => ({ id: `i${i}`, version_id: ver.id, dish_name: 'Paneer Tikka', unit_price: '100', pricing_unit: 'per_person', quantity: '100', line_total: '10000', sort_order: 1 }))
  const statusHistory = enquiries.map((e, i) => ({ id: `h${i}`, enquiry_id: e.id, from_status: null, to_status: 'submitted', changed_by: i ? e.customer_id : null, created_at: e.submitted_at }))
  const adminNotes = [{ id: 'n1', enquiry_id: 'e3', author_id: 'a1', body: '=cmd|"/c calc"!A1', created_at: '2026-04-01T00:00:00Z', updated_at: '2026-04-01T00:00:00Z' }]
  const categories = [{ id: 'cat1', name: 'Starters' }]
  const cuisines = [{ id: 'cu1', name: 'Punjabi' }]
  const dishes = [{ id: 'd1', name: 'Paneer Tikka', category_id: 'cat1', cuisine_id: 'cu1', price: null, pricing_unit: 'per_person', tier: 'standard', dietary_labels: ['vegetarian'], allergens: ['dairy'], is_available: false }]
  return { profiles, enquiries, eventDetails, menuSelections, quotations, quotationVersions, quotationItems, statusHistory, adminNotes, categories, cuisines, dishes }
}

const sheet = (sheets, name) => sheets.find((s) => s.name === name)
const cell = (s, header, row) => s.columns.find((c) => c.header === header).value(row)

describe('export sheets', () => {
  const data = fixture()
  const all = buildExportSheets('all', data, { generatedAt: '2026-11-23T10:00:00Z', generatedBy: 'owner@example.com' })

  test('the full workbook has every sheet, Summary first', () => {
    assert.deepEqual(all.map((s) => s.name), [
      'Summary', 'Customers', 'Enquiries & Events', 'Selected Dishes', 'Status History', 'Internal Notes',
      'Quotations', 'Quotation Versions', 'Quotation Items', 'Quotation Negotiations', 'Menu Catalogue',
    ])
  })

  test('no record is filtered out: every status and every version is exported', () => {
    assert.equal(sheet(all, 'Enquiries & Events').rows.length, 7)
    assert.deepEqual(
      new Set(sheet(all, 'Enquiries & Events').rows.map((e) => e.status)),
      new Set(['submitted', 'under_review', 'quoted', 'confirmed', 'completed', 'cancelled', 'declined']),
    )
    assert.equal(sheet(all, 'Selected Dishes').rows.length, 14)
    assert.equal(sheet(all, 'Quotations').rows.length, 3, 'includes the draft and withdrawn quotations')
    assert.equal(sheet(all, 'Quotation Versions').rows.length, 4, 'includes superseded and draft versions')
    assert.equal(sheet(all, 'Quotation Items').rows.length, 4)
    assert.equal(sheet(all, 'Status History').rows.length, 7)
    assert.equal(sheet(all, 'Menu Catalogue').rows.length, 1, 'unavailable dishes too')
  })

  test('customers sheet lists customers only (not owner accounts) with their totals', () => {
    const s = sheet(all, 'Customers')
    assert.deepEqual(s.rows.map((r) => r.full_name).sort(), ['Asha', 'Ravi'])
    const ravi = s.rows.find((r) => r.full_name === 'Ravi')
    assert.equal(cell(s, 'Enquiries', ravi), 3)
    assert.equal(cell(s, 'Quotations accepted', ravi), 1)
    assert.equal(cell(s, 'Accepted value (₹)', ravi), 55000, 'uses the accepted (current) version, not a superseded one')
  })

  test('customers sheet shows WhatsApp consent; anything but an explicit opt-in is not consent', () => {
    const base = { role: 'customer', created_at: '2026-01-01T00:00:00Z' }
    const given = { whatsapp_consent_at: '2026-12-03T10:00:00Z', whatsapp_consent_source: 'enquiry' }
    const [s] = buildExportSheets('customers', {
      profiles: [
        { ...base, id: 'none', whatsapp_opt_in: false },
        { ...base, id: 'missing' },
        { ...base, ...given, id: 'in', whatsapp_opt_in: true },
        { ...base, ...given, id: 'out', whatsapp_opt_in: false, whatsapp_withdrawn_at: '2026-12-04T10:00:00Z' },
      ],
    })
    const status = Object.fromEntries(s.rows.map((r) => [r.id, cell(s, 'WhatsApp consent', r)]))
    assert.deepEqual(status, { none: 'Not opted in', missing: 'Not opted in', in: 'Opted in', out: 'Withdrawn' })
    const optedIn = s.rows.find((r) => r.id === 'in')
    assert.equal(cell(s, 'WhatsApp consent source', optedIn), 'Enquiry form')
    assert.equal(cell(s, 'WhatsApp consent given (IST)', optedIn), given.whatsapp_consent_at)
  })

  test('labels, joins and current-version flags', () => {
    const enq = sheet(all, 'Enquiries & Events')
    const e3 = enq.rows.find((e) => e.id === 'e3')
    assert.equal(cell(enq, 'Status', e3), 'Confirmed')
    assert.equal(cell(enq, 'Quotation no.', e3), 'SCQ-2026-00001')
    assert.equal(cell(enq, 'Quoted total (₹)', e3), '55000')
    assert.equal(cell(enq, 'Event time', e3), '18:30')
    assert.equal(cell(enq, 'Event type', enq.rows.find((e) => e.id === 'e0')), 'Other: Naming ceremony')
    const ver = sheet(all, 'Quotation Versions')
    assert.deepEqual(ver.rows.filter((r) => r.quotation_id === 'q1').map((r) => [r.version_number, cell(ver, 'Current version', r)]), [[1, false], [2, true]])
    assert.equal(cell(ver, 'Additional charges', ver.rows[0]), 'Transport: 1500.00')
    const dishes = sheet(all, 'Selected Dishes')
    const ai = dishes.rows.find((m) => m.source === 'ai')
    assert.equal(cell(dishes, 'Added by', ai), 'AI suggestion')
    assert.equal(cell(dishes, 'Pricing unit', ai), 'per kg')
    assert.equal(cell(sheet(all, 'Status History'), 'Changed by', sheet(all, 'Status History').rows.find((h) => h.changed_by === null)), 'System')
  })

  test('summary counts match the sheets', () => {
    const summary = all[0]
    const counts = Object.fromEntries(summary.rows.filter((r) => r.item.endsWith('(rows)')).map((r) => [r.item.replace(' (rows)', ''), r.value]))
    for (const s of all.slice(1)) assert.equal(counts[s.name], s.rows.length, s.name)
  })

  test('each separate export has the right sheets and only fetches the tables it needs', () => {
    assert.deepEqual(buildExportSheets('customers', data).map((s) => s.name), ['Customers'])
    assert.deepEqual(buildExportSheets('enquiries', data).map((s) => s.name), ['Enquiries & Events', 'Selected Dishes', 'Status History', 'Internal Notes'])
    assert.deepEqual(buildExportSheets('quotations', data).map((s) => s.name), ['Quotations', 'Quotation Versions', 'Quotation Items', 'Quotation Negotiations'])
    for (const [kind, spec] of Object.entries(EXPORTS)) {
      const only = Object.fromEntries(spec.tables.map((t) => [t, data[t]]))
      const full = buildExportSheets(kind, data, {}).map((s) => s.rows.length)
      assert.deepEqual(buildExportSheets(kind, only, {}).map((s) => s.rows.length), full, `${kind} needs a table it doesn't fetch`)
    }
  })

  test('the full workbook builds and the formula-like note stays text', () => {
    const files = unzipSync(buildWorkbook(all))
    const notes = strFromU8(files['xl/worksheets/sheet6.xml'])
    assert.match(notes, /t="inlineStr"><is><t xml:space="preserve">=cmd\|&quot;\/c calc&quot;!A1<\/t>/)
    assert.doesNotMatch(notes, /<f>/)
  })
})
