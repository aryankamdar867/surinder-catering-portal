// Unit tests for the owner's booking calendar (src/utils/calendar.js). Run with `npm run test:unit`.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { buildEntries, gridRange, monthGrid, monthKey, monthLabel, monthOf, parseMonth, shiftMonth } from '../../src/utils/calendar.js'

describe('months', () => {
  test('parseMonth accepts YYYY-MM only', () => {
    assert.deepEqual(parseMonth('2027-02'), { year: 2027, month: 2 })
    for (const bad of [null, '', '2027-13', '2027-00', '2027-2', '27-02', '2027-02-01', '1999-12', 'abcd-ef']) assert.equal(parseMonth(bad), null, String(bad))
  })

  test('previous / next month cross year boundaries', () => {
    assert.deepEqual(shiftMonth({ year: 2026, month: 12 }, 1), { year: 2027, month: 1 })
    assert.deepEqual(shiftMonth({ year: 2027, month: 1 }, -1), { year: 2026, month: 12 })
    assert.deepEqual(shiftMonth({ year: 2026, month: 12 }, -12), { year: 2025, month: 12 })
    assert.equal(monthKey(shiftMonth(monthOf('2026-12-14'), 2)), '2027-02')
    assert.equal(monthLabel({ year: 2027, month: 2 }), 'February 2027')
  })
})

describe('month grid', () => {
  test('weeks start on Monday and cover the whole month', () => {
    // December 2026: 1st is a Tuesday, 31st a Thursday → 5 weeks, 30 Nov … 3 Jan.
    const weeks = monthGrid({ year: 2026, month: 12 })
    assert.equal(weeks.length, 5)
    assert.ok(weeks.every((w) => w.length === 7))
    assert.deepEqual(weeks[0][0], { date: '2026-11-30', day: 30, inMonth: false })
    assert.deepEqual(weeks[0][1], { date: '2026-12-01', day: 1, inMonth: true })
    assert.deepEqual(weeks.at(-1)[6], { date: '2027-01-03', day: 3, inMonth: false })
    assert.equal(weeks.flat().filter((d) => d.inMonth).length, 31)
    assert.deepEqual(gridRange({ year: 2026, month: 12 }), { from: '2026-11-30', to: '2027-01-03' })
  })

  test('leap February and a month starting on Monday', () => {
    assert.equal(monthGrid({ year: 2028, month: 2 }).flat().filter((d) => d.inMonth).length, 29)
    // February 2027 starts on a Monday and has exactly 4 weeks.
    const feb = monthGrid({ year: 2027, month: 2 })
    assert.equal(feb.length, 4)
    assert.equal(feb[0][0].date, '2027-02-01')
    // A month needing 6 rows: August 2027 starts on a Sunday.
    assert.equal(monthGrid({ year: 2027, month: 8 }).length, 6)
  })

  test('every date appears once and in order', () => {
    const days = monthGrid({ year: 2027, month: 3 }).flat().map((d) => d.date)
    assert.deepEqual(days, [...days].sort())
    assert.equal(new Set(days).size, days.length)
  })
})

describe('calendar entries', () => {
  const enquiry = (id, status, extra = {}) => ({ id, enquiry_number: `SC-${id}`, status, contact_name: `Customer ${id}`, event: { venue_name: 'Lawn' }, ...extra })
  const fn = (id, date, e, time = null) => ({ id, name: `Function ${id}`, function_date: date, function_time: time, guest_count: 100, enquiry: e })

  test('only confirmed (Final) and completed events are shown', () => {
    const byDate = buildEntries({
      functions: ['submitted', 'under_review', 'quoted', 'confirmed', 'completed', 'cancelled', 'declined'].map((s, i) => fn(`f${i}`, '2027-02-10', enquiry(`e${i}`, s))),
    })
    assert.deepEqual(byDate.get('2027-02-10').map((x) => x.status).sort(), ['completed', 'confirmed'])
  })

  test('functions of one event appear on their own dates; several events share a date', () => {
    const a = enquiry('a', 'confirmed')
    const b = enquiry('b', 'confirmed')
    const byDate = buildEntries({ functions: [fn('m', '2027-02-10', a, '18:00:00'), fn('w', '2027-02-11', a), fn('r', '2027-02-10', b, '12:30:00')] })
    assert.deepEqual([...byDate.keys()].sort(), ['2027-02-10', '2027-02-11'])
    // Same date: sorted by time.
    assert.deepEqual(byDate.get('2027-02-10').map((x) => [x.enquiryId, x.functionId]), [['b', 'r'], ['a', 'm']])
    assert.equal(byDate.get('2027-02-11')[0].name, 'Function w')
    assert.equal(byDate.get('2027-02-11')[0].venue, 'Lawn')
  })

  test('an event without functions is shown once on its event date', () => {
    const byDate = buildEntries({
      eventsWithoutFunctions: [
        { ...enquiry('c', 'confirmed'), functions: [], event: { event_date: '2027-02-12', event_time: '19:00:00', guest_count: 80, venue_name: 'Hall', title: 'Wedding' } },
        { ...enquiry('d', 'quoted'), functions: [], event: { event_date: '2027-02-12', title: 'Birthday' } },
        { ...enquiry('e', 'confirmed'), functions: [{ id: 'x' }], event: { event_date: '2027-02-12', title: 'Ignored: has functions' } },
      ],
    })
    assert.deepEqual(byDate.get('2027-02-12').map((x) => [x.key, x.name, x.functionId, x.guests]), [['e:c', 'Wedding', null, 80]])
  })

  test('a date change is reflected because entries are built from the current rows', () => {
    const e = enquiry('a', 'confirmed')
    assert.ok(buildEntries({ functions: [fn('m', '2027-02-10', e)] }).has('2027-02-10'))
    const moved = buildEntries({ functions: [fn('m', '2027-02-20', e)] })
    assert.deepEqual([...moved.keys()], ['2027-02-20'])
  })
})
