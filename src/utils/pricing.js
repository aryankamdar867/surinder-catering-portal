// Client-side ESTIMATES for the event builder. They mirror the database formulas
// (package_rate(), quotation_functions / quotation_addon_lines triggers in
// 20261212090300_quotation_approval_engine.sql), but the database always recomputes the real
// amounts; nothing here is trusted by the server.
//
//   billable guests = max(actual guests, minimum guests)
//   package amount  = per-guest rate (GST included) × billable guests
//   add-on amount   = per_guest: price × guests × qty; fixed / per_function / custom: price × qty;
//                     free, included and dietary options: 0
//   A rate or add-on price that isn't set → pending. No package chosen yet → pending too, but
//   hasPackage is false so the builder doesn't show the "confirm in quotation" message.

const round2 = (n) => Math.round(n * 100) / 100

/** The published rate for a package and food preference, or null (unset / Custom). */
export function packageRate(pkg, preference) {
  if (!pkg || pkg.is_custom) return { rate: null, minGuests: null }
  const r = (pkg.rates ?? []).find((x) => x.food_preference === preference)
  const rate = r?.rate === null || r?.rate === undefined ? null : Number(r.rate)
  return { rate, minGuests: r?.min_guests ?? null }
}

export function addonEstimate(addon, guests, quantity = 1) {
  if (!addon) return { amount: null, pending: true }
  if (addon.is_included || addon.is_dietary || addon.pricing_method === 'free') return { amount: 0, pending: false, free: true }
  if (addon.price === null || addon.price === undefined) return { amount: null, pending: true }
  const price = Number(addon.price)
  const amount = addon.pricing_method === 'per_guest' ? price * guests * quantity : price * quantity
  return { amount: round2(amount), pending: false }
}

/**
 * Estimate for one function. `catalogue` is get_public_catalogue()'s result.
 * Returns { billable, rate, packageAmount, addonsAmount, total, pending, belowMinimum }.
 */
export function functionEstimate(fn, catalogue) {
  const guests = Number.parseInt(fn.guest_count, 10) || 0
  const pkg = catalogue?.packages?.find((p) => p.id === fn.package_id)
  const { rate, minGuests } = packageRate(pkg, fn.food_preference)
  const min = minGuests ?? catalogue?.min_guest_count ?? 50
  const billable = Math.max(guests, min)
  const packageAmount = rate === null ? null : round2(rate * billable)
  const addons = (catalogue?.addon_categories ?? []).flatMap((c) => c.addons)
  let addonsAmount = 0
  let addonPending = false
  for (const sel of fn.addons ?? []) {
    const est = addonEstimate(addons.find((a) => a.id === (sel.addon_id ?? sel)), guests, Number(sel.quantity ?? 1))
    if (est.pending) addonPending = true
    else addonsAmount += est.amount
  }
  const pending = !pkg || rate === null || addonPending
  return {
    hasPackage: Boolean(pkg),
    billable,
    minGuests: min,
    belowMinimum: guests > 0 && guests < min,
    rate,
    packageAmount,
    addonsAmount: round2(addonsAmount),
    total: round2((packageAmount ?? 0) + addonsAmount),
    pending,
  }
}

/**
 * Sum over functions. `pending` if any function can't be fully priced; `unpriced` only if a chosen
 * package or add-on really has no price; `missingPackage` if a function has no package yet.
 */
export function eventEstimate(functions, catalogue) {
  const parts = functions.map((f) => functionEstimate(f, catalogue))
  return {
    parts,
    total: round2(parts.reduce((s, p) => s + p.total, 0)),
    pending: parts.some((p) => p.pending),
    unpriced: parts.some((p) => p.hasPackage && p.pending),
    missingPackage: parts.some((p) => !p.hasPackage),
  }
}

/** Dishes of the catalogue a function may choose from, grouped by the package's courses. */
export function courseOptions(pkg, preference, catalogue) {
  const vegOnly = preference === 'veg'
  const allowed = (d) => !vegOnly || !(d.dietary_labels ?? []).includes('non_vegetarian')
  const dishes = (catalogue?.dishes ?? []).filter(allowed)
  if (!pkg) return []
  if (pkg.is_custom) {
    return (catalogue?.categories ?? [])
      .map((c) => ({ label: c.name, choices: null, dishes: dishes.filter((d) => d.category_id === c.id) }))
      .filter((c) => c.dishes.length)
  }
  return (pkg.courses ?? []).map((c) => ({
    label: c.label,
    choices: c.choices,
    dishes: dishes.filter((d) => c.category_ids.includes(d.category_id)),
  }))
}
