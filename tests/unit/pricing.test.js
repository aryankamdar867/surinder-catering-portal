// Client estimates must match the database formulas (see tests/db/workflow.test.js for the
// same numbers computed by the database).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addonEstimate, courseOptions, eventEstimate, functionEstimate, packageRate } from '../../src/utils/pricing.js'

const catalogue = {
  min_guest_count: 50,
  packages: [
    { id: 'basic', code: 'basic', is_custom: false, rates: [{ food_preference: 'veg', rate: '550.00', min_guests: 50 }, { food_preference: 'non_veg', rate: '750.00', min_guests: 50 }, { food_preference: 'both', rate: null, min_guests: 50 }], courses: [{ label: 'Starters', choices: 2, category_ids: ['c1'] }] },
    { id: 'custom', code: 'custom', is_custom: true, rates: [], courses: [] },
  ],
  addon_categories: [{ addons: [
    { id: 'chai', pricing_method: 'per_guest', price: 40 },
    { id: 'decor', pricing_method: 'custom', price: null },
    { id: 'jain', pricing_method: 'free', is_dietary: true, price: 0 },
    { id: 'tasting', pricing_method: 'fixed', price: 2500 },
  ] }],
  categories: [{ id: 'c1', name: 'Starters' }, { id: 'c2', name: 'Mains' }],
  dishes: [{ id: 'd1', category_id: 'c1', dietary_labels: ['vegetarian'] }, { id: 'd2', category_id: 'c1', dietary_labels: ['non_vegetarian'] }, { id: 'd3', category_id: 'c2', dietary_labels: [] }],
}

test('package rate per preference; Both is never derived from Non-Veg', () => {
  assert.deepEqual(packageRate(catalogue.packages[0], 'veg'), { rate: 550, minGuests: 50 })
  assert.equal(packageRate(catalogue.packages[0], 'both').rate, null)
  assert.equal(packageRate(catalogue.packages[1], 'veg').rate, null)
})

test('minimum guests: 40 guests are billed as 50; rates include GST (no tax added)', () => {
  const e = functionEstimate({ package_id: 'basic', food_preference: 'veg', guest_count: '40', addons: [{ addon_id: 'chai' }, { addon_id: 'jain' }] }, catalogue)
  assert.deepEqual([e.billable, e.packageAmount, e.addonsAmount, e.total, e.pending, e.belowMinimum], [50, 27500, 1600, 29100, false, true])
})

test('unset Both rate, Custom package or unpriced add-on → pending admin pricing', () => {
  assert.equal(functionEstimate({ package_id: 'basic', food_preference: 'both', guest_count: 100 }, catalogue).pending, true)
  assert.equal(functionEstimate({ package_id: 'custom', food_preference: 'veg', guest_count: 100 }, catalogue).pending, true)
  assert.equal(functionEstimate({ package_id: 'basic', food_preference: 'veg', guest_count: 100, addons: [{ addon_id: 'decor' }] }, catalogue).pending, true)
})

test('event total across functions', () => {
  const e = eventEstimate([
    { package_id: 'basic', food_preference: 'veg', guest_count: 40 },
    { package_id: 'basic', food_preference: 'non_veg', guest_count: 200, addons: [{ addon_id: 'tasting' }] },
  ], catalogue)
  assert.deepEqual([e.total, e.pending], [27500 + 150000 + 2500, false])
})

test('add-on methods', () => {
  assert.equal(addonEstimate({ pricing_method: 'per_guest', price: 10 }, 30, 2).amount, 600)
  assert.equal(addonEstimate({ pricing_method: 'fixed', price: 10 }, 30, 2).amount, 20)
  assert.equal(addonEstimate({ pricing_method: 'fixed', price: 10, is_included: true }, 30).amount, 0)
})

test('dish choices follow the package courses; Veg hides non-veg dishes; Custom shows every category', () => {
  assert.deepEqual(courseOptions(catalogue.packages[0], 'veg', catalogue).map((c) => [c.label, c.choices, c.dishes.map((d) => d.id)]), [['Starters', 2, ['d1']]])
  assert.deepEqual(courseOptions(catalogue.packages[0], 'both', catalogue)[0].dishes.map((d) => d.id), ['d1', 'd2'])
  assert.deepEqual(courseOptions(catalogue.packages[1], 'non_veg', catalogue).map((c) => c.label), ['Starters', 'Mains'])
})
