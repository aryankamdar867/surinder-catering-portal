import { courseOptions } from './pricing.js'

// Helpers for the AI Menu Planner on the public enquiry form. The server already validated
// the plan, but the customer may have changed their picks since, so applying re-checks the
// package's course allowances against the CURRENT selection (the same rule the form uses:
// a course is full once it has `choices` dishes).

/**
 * Adds planned dishes to a function's selection. Skips dishes the package no longer offers,
 * dishes already chosen, and anything that would overfill a course.
 * @returns {{ dishes: string[], added: string[], skipped: string[] }}
 */
export function applyPlannedDishes(fn, pkg, catalogue, dishIds) {
  const courses = courseOptions(pkg, fn.food_preference, catalogue).map((c) => ({ ...c, ids: new Set(c.dishes.map((d) => d.id)) }))
  const offered = new Set(courses.flatMap((c) => [...c.ids]))
  const dishes = [...fn.dishes]
  const added = []
  const skipped = []
  for (const id of dishIds) {
    if (dishes.includes(id)) continue
    const homes = courses.filter((c) => c.ids.has(id))
    const full = homes.some((c) => c.choices !== null && dishes.filter((d) => c.ids.has(d)).length >= c.choices)
    if (!offered.has(id) || full) {
      skipped.push(id)
      continue
    }
    dishes.push(id)
    added.push(id)
  }
  return { dishes, added, skipped }
}

/** Dietary options to pre-tick from what the customer already wrote in step 1. */
export function dietaryFromText(text = '') {
  const t = text.toLowerCase()
  return [
    /\bjain\b/.test(t) && 'jain',
    /\bvegan\b/.test(t) && 'vegan',
    /(no|without|avoid|free of)\s+onions?|onion[-\s]?free/.test(t) && 'no_onion',
    /(no|without|avoid|free of)\s+garlic|garlic[-\s]?free/.test(t) && 'no_garlic',
  ].filter(Boolean)
}

/** Initial planner state for one function. Lives in EnquirePage so it survives step changes. */
export const newPlannerState = () => ({ open: false, status: 'idle', options: null, result: null, error: '', basis: '', excluded: [], message: '' })
