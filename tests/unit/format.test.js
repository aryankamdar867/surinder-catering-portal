import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatCourseCount, formatPrice } from '../../src/utils/format.js'

const nbsp = (s) => s.replace(/\u00a0/g, ' ')

test('formatPrice drops .00 for whole rupees and keeps paise otherwise', () => {
  assert.equal(nbsp(formatPrice(550)), '₹550')
  assert.equal(nbsp(formatPrice('27500.00')), '₹27,500')
  assert.equal(nbsp(formatPrice(550.5)), '₹550.50')
  assert.equal(formatPrice('x'), '—')
})

test('formatCourseCount uses the singular for one', () => {
  assert.equal(formatCourseCount(1, 'Soups'), '1 soup')
  assert.equal(formatCourseCount(2, 'Soups'), '2 soups')
  assert.equal(formatCourseCount(1, 'Desserts'), '1 dessert')
  assert.equal(formatCourseCount(3, 'Main course'), '3 main courses')
  assert.equal(formatCourseCount(1, 'Welcome drinks'), '1 welcome drink')
  assert.equal(formatCourseCount(2, 'Rice'), '2 rice dishes')
  assert.equal(formatCourseCount(1, 'Chaats'), '1 chaat')
})
