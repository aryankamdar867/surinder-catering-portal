import { supabase } from '@/lib/supabase.js'

// Packages, rates, menus (course allowances), add-ons and settings.
// Public visitors read only get_public_catalogue() (public fields of active rows). Staff read
// the tables (RLS); only active admins can write them, and every price change is audited.

async function run(query) {
  const { data, error } = await query
  if (error) throw error
  return data
}

let cached = null
/** The public catalogue (packages, published rates, courses, add-ons, dishes). Cached briefly. */
export async function getPublicCatalogue({ fresh = false } = {}) {
  if (!fresh && cached && Date.now() - cached.at < 60_000) return cached.data
  const data = await run(supabase.rpc('get_public_catalogue'))
  cached = { at: Date.now(), data }
  return data
}

// --- Admin management -------------------------------------------------------------

export async function getPricingAdmin() {
  const [packages, rates, courses, settings, categories] = await Promise.all([
    run(supabase.from('packages').select('*').order('sort_order')),
    run(supabase.from('package_rates').select('*')),
    run(supabase.from('package_courses').select('*').order('sort_order')),
    run(supabase.from('app_settings').select('key, value')),
    run(supabase.from('categories').select('id, name').order('sort_order')),
  ])
  return {
    packages: packages.map((p) => ({ ...p, rates: rates.filter((r) => r.package_id === p.id), courses: courses.filter((c) => c.package_id === p.id) })),
    minGuests: Number(settings.find((s) => s.key === 'min_guest_count')?.value ?? 50),
    categories,
  }
}

const amountOrNull = (v) => (v === '' || v === null || v === undefined ? null : Number(v))

/** Insert or update one rate cell (package × preference × segment). Empty = not set. */
export function saveRate({ id, package_id, food_preference, segment = 'standard', rate, min_guests }) {
  const row = { package_id, food_preference, segment, rate: amountOrNull(rate), min_guests: amountOrNull(min_guests) }
  return id
    ? run(supabase.from('package_rates').update(row).eq('id', id).select().single())
    : run(supabase.from('package_rates').insert(row).select().single())
}

export function savePackage(id, values) {
  const row = { name: values.name, description: values.description || null, is_active: values.is_active }
  return run(supabase.from('packages').update(row).eq('id', id).select().single())
}

export function saveMinGuests(value) {
  return run(supabase.from('app_settings').update({ value: Number(value) }).eq('key', 'min_guest_count'))
}

export function saveCourse(course) {
  const row = { package_id: course.package_id, label: course.label, category_ids: course.category_ids, choices: Number(course.choices), sort_order: course.sort_order ?? 0 }
  return course.id
    ? run(supabase.from('package_courses').update(row).eq('id', course.id).select().single())
    : run(supabase.from('package_courses').insert(row).select().single())
}

export function deleteCourse(id) {
  return run(supabase.from('package_courses').delete().eq('id', id))
}

export async function getAddonsAdmin() {
  const [categories, addons, dishCategories] = await Promise.all([
    run(supabase.from('addon_categories').select('*').order('sort_order')),
    run(supabase.from('addons').select('*').order('sort_order')),
    run(supabase.from('categories').select('id, name').order('sort_order')),
  ])
  return { categories: categories.map((c) => ({ ...c, addons: addons.filter((a) => a.category_id === c.id) })), dishCategories }
}

const ADDON_FIELDS = ['category_id', 'name', 'description', 'pricing_method', 'price', 'is_included', 'is_dietary', 'free_when_confirmed', 'dish_category_id', 'is_active', 'sort_order']
export function saveAddon(addon) {
  const row = Object.fromEntries(ADDON_FIELDS.filter((k) => k in addon).map((k) => [k, k === 'price' ? amountOrNull(addon[k]) : addon[k] === '' ? null : addon[k]]))
  return addon.id
    ? run(supabase.from('addons').update(row).eq('id', addon.id).select().single())
    : run(supabase.from('addons').insert(row).select().single())
}
