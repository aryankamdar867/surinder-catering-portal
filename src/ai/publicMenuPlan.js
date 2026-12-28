// Calls /api/public-menu-plan (the AI key and all validation stay on the server).
// Sends ONLY menu-relevant details: no name, phone, email, venue or address.

/**
 * @param {{ details: object, fn: object, options: { cuisines: string[], dietary: string[], allergies: string, preferences: string }, avoid?: string[] }} input
 * @returns {Promise<{ summary: string, notes: string, dishes: { dish_id: string, course: string, reason: string, verify: string|null }[],
 *   addons: { addon_id: string, reason: string }[], unfilled: { course: string, remaining: number }[], warnings: string[] }>}
 */
export async function requestMenuPlan({ details, fn, options, avoid = [] }, { signal } = {}) {
  let response
  try {
    response = await fetch('/api/public-menu-plan', {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        event_type: details.event_type,
        event_type_other: details.event_type === 'other' ? details.event_type_other : '',
        service_type: details.service_type,
        dietary_notes: details.dietary_requirements,
        function_name: fn.name,
        function_date: fn.function_date,
        function_time: fn.function_time,
        guest_count: Number.parseInt(fn.guest_count, 10),
        food_preference: fn.food_preference,
        package_id: fn.package_id,
        selected_dish_ids: fn.dishes,
        avoid_dish_ids: avoid,
        cuisines: options.cuisines,
        dietary: options.dietary,
        allergies: options.allergies,
        preferences: options.preferences,
      }),
    })
  } catch (err) {
    if (err.name === 'AbortError') throw err
    throw new Error('Network error. Check your internet connection and try again.', { cause: err })
  }
  const body = await response.json().catch(() => null)
  if (!response.ok || !body || !Array.isArray(body.dishes)) {
    throw new Error(body?.error ?? 'The menu planner is unavailable right now. Please choose your dishes below.')
  }
  return body
}
