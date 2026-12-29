// Unit tests for the public AI Menu Planner: api/_lib/menuPlanner.js, api/public-menu-plan.js
// (fake Supabase and Gemini: no network, no keys) and the form's apply helper.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CUSTOM_MAX_DISHES, MAX_CANDIDATES_PER_COURSE, PRIORITY_RULES, SYSTEM_PROMPT, candidateText, conflictOf, hideInternal, parseAllergies, planCourses,
  readPlanRequest, scrubText, shortlist, systemPrompt, validatePlan, verificationFor,
} from '../../api/_lib/menuPlanner.js'
import { createMemoryLimiter, createMenuPlanHandler } from '../../api/public-menu-plan.js'
import { clientKey } from '../../api/public-enquiry.js'
import { applyPlannedDishes, dietaryFromText } from '../../src/utils/menuPlan.js'

// --- Fixture catalogue (shape of get_public_catalogue()) ------------------------------------

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const CAT = { starters: uuid(901), mains: uuid(902), desserts: uuid(903), drinks: uuid(904) }
const VEG = ['vegetarian']
const NONVEG = ['non_vegetarian']
const dish = (n, name, category, labels, base_ingredients, cuisine = 'Indian') =>
  ({ id: uuid(n), name, category_id: category, dietary_labels: labels, base_ingredients, cuisine, taste_profile: 'Savoury' })

const DISHES = [
  dish(1, 'Paneer Tikka', CAT.starters, VEG, 'Paneer, Yoghurt, Spices'),
  dish(2, 'Hara Bhara Kebab', CAT.starters, VEG, 'Spinach, Peas'),
  dish(3, 'Aloo Tikki', CAT.starters, VEG, 'Potato, Spices'),
  dish(4, 'Chicken Tikka', CAT.starters, NONVEG, 'Chicken, Yoghurt'),
  dish(5, 'Peanut Chaat', CAT.starters, VEG, 'Peanuts, Onion, Lemon'),
  dish(6, 'Garlic Mushrooms', CAT.starters, VEG, 'Mushroom, Garlic', 'Continental'),
  dish(7, 'Dal Makhani', CAT.mains, VEG, 'Black Lentils, Butter, Cream'),
  dish(8, 'Chana Masala', CAT.mains, VEG, 'Chickpeas, Tomato'),
  dish(9, 'Butter Chicken', CAT.mains, NONVEG, 'Chicken, Butter, Tomato'),
  dish(10, 'Vegetable Pulao', CAT.mains, VEG, 'Rice, Peas, Beans'),
  dish(11, 'Gulab Jamun', CAT.desserts, VEG, 'Khoya, Sugar Syrup'),
  dish(12, 'Fruit Salad', CAT.desserts, VEG, 'Seasonal Fruit'),
  dish(13, 'Masala Lemonade', CAT.drinks, VEG, 'Lemon, Mint'),
]

const PKG = {
  basic: { id: uuid(801), code: 'basic', name: 'Basic', is_custom: false, rates: [], courses: [
    { label: 'Starters', choices: 2, category_ids: [CAT.starters] },
    { label: 'Main course', choices: 2, category_ids: [CAT.mains] },
    { label: 'Desserts', choices: 1, category_ids: [CAT.desserts] },
  ] },
  custom: { id: uuid(804), code: 'custom', name: 'Custom', is_custom: true, rates: [], courses: [] },
}
const ADDONS = [
  { id: uuid(701), name: 'Mocktail Counter', is_included: false, is_dietary: false },
  { id: uuid(702), name: 'Buffet setup', is_included: true, is_dietary: false },
  { id: uuid(703), name: 'Jain', is_included: false, is_dietary: true },
]
const CATALOGUE = {
  packages: Object.values(PKG),
  categories: [{ id: CAT.starters, name: 'Starters' }, { id: CAT.mains, name: 'Mains' }, { id: CAT.desserts, name: 'Desserts' }, { id: CAT.drinks, name: 'Beverages' }],
  dishes: DISHES,
  addon_categories: [{ id: uuid(601), name: 'Counters', addons: ADDONS }],
}

const brief = (over = {}) => ({ food_preference: 'veg', dietary: [], ...over })
const NO_ALLERGY = parseAllergies('')
const ids = (list) => list.map((d) => d.id ?? d.dish_id)

// --- Input -------------------------------------------------------------------------------

describe('readPlanRequest', () => {
  const good = { event_type: 'wedding', guest_count: 150, food_preference: 'veg', package_id: PKG.basic.id }

  test('accepts a minimal brief and defaults the rest', () => {
    const { brief: b, selected } = readPlanRequest(good)
    assert.equal(b.service_type, 'buffet')
    assert.deepEqual(selected, [])
  })

  test('rejects a missing event type, guests, preference or package with a helpful message', () => {
    for (const [patch, msg] of [[{ event_type: 'rave' }, /type of event/], [{ guest_count: 0 }, /guests/], [{ food_preference: 'x' }, /food preference/], [{ package_id: 'basic' }, /package/]]) {
      assert.match(readPlanRequest({ ...good, ...patch }).error, msg)
    }
  })

  test('never forwards contact fields, and scrubs emails, phones and links from free text', () => {
    const { brief: b } = readPlanRequest({
      ...good, full_name: 'Asha Rao', phone: '+91 98765 43210', email: 'asha@example.com', venue_name: 'Taj',
      preferences: 'Call me on +91 98765 43210 or asha@example.com, see https://x.y/menu – more chaat please',
    })
    const text = JSON.stringify(b)
    for (const secret of ['Asha', '98765', 'asha@example.com', 'Taj', 'https://']) assert.ok(!text.includes(secret), secret)
    assert.match(b.preferences, /more chaat please/)
  })

  test('only known dietary flags and valid uuids survive', () => {
    const { brief: b, selected } = readPlanRequest({ ...good, dietary: ['jain', 'keto', 'no_garlic'], selected_dish_ids: [uuid(1), 'drop table', uuid(1)] })
    assert.deepEqual(b.dietary, ['jain', 'no_garlic'])
    assert.deepEqual(selected, [uuid(1)])
  })

  test('scrubText caps length', () => assert.equal(scrubText('a'.repeat(900), 50).length, 50))
})

// --- Dietary and allergy screening -------------------------------------------------------------

describe('dietary screening', () => {
  const cases = [
    ['veg excludes non-veg', brief(), 'Chicken Tikka', true],
    ['non-veg keeps non-veg', brief({ food_preference: 'non_veg' }), 'Chicken Tikka', false],
    ['Jain excludes potato', brief({ dietary: ['jain'] }), 'Aloo Tikki', true],
    ['Jain excludes mushroom and garlic', brief({ dietary: ['jain'] }), 'Garlic Mushrooms', true],
    ['Jain keeps spinach kebab', brief({ dietary: ['jain'] }), 'Hara Bhara Kebab', false],
    ['vegan excludes paneer', brief({ dietary: ['vegan'] }), 'Paneer Tikka', true],
    ['vegan excludes butter and cream', brief({ dietary: ['vegan'] }), 'Dal Makhani', true],
    ['vegan excludes khoya sweets', brief({ dietary: ['vegan'] }), 'Gulab Jamun', true],
    ['vegan keeps chana', brief({ dietary: ['vegan'] }), 'Chana Masala', false],
    ['no onion excludes onion', brief({ dietary: ['no_onion'] }), 'Peanut Chaat', true],
    ['no garlic excludes garlic', brief({ dietary: ['no_garlic'] }), 'Garlic Mushrooms', true],
    ['Jain on a non-veg event still excludes meat', brief({ food_preference: 'both', dietary: ['jain'] }), 'Butter Chicken', true],
  ]
  for (const [name, b, dishName, excluded] of cases) {
    test(name, () => assert.equal(Boolean(conflictOf(DISHES.find((d) => d.name === dishName), b, [])), excluded))
  }

  test('vegan also excludes dishes traditionally made with butter, ghee or milk (found in the live test)', () => {
    const veganBrief = brief({ dietary: ['vegan'] })
    for (const name of ['Subj Makhanwala', 'Rasgulla', 'Kaju Kishmish Suji ka Halwa', 'Butter Naan', 'Mix Veg Kulcha', 'Mini Brownies and Blondies', 'Trifle Pudding', 'Warm Apple Crumble', 'Mud Pie']) {
      assert.ok(conflictOf({ name, base_ingredients: 'Vegetables', dietary_labels: VEG }, veganBrief, []), name)
    }
    assert.equal(conflictOf({ name: 'Fresh Fruit', base_ingredients: 'Seasonal Fruit', dietary_labels: VEG }, veganBrief, []), null)
  })

  test('allergies: peanuts and dairy are screened by ingredient words', () => {
    const { rules } = parseAllergies('Peanut allergy and lactose intolerant')
    const out = DISHES.filter((d) => conflictOf(d, brief(), rules)).map((d) => d.name)
    for (const n of ['Peanut Chaat', 'Paneer Tikka', 'Dal Makhani', 'Gulab Jamun']) assert.ok(out.includes(n), n)
    assert.ok(!out.includes('Chana Masala'))
  })

  test('"nuts" does not falsely match peanuts, and peanuts do not trigger tree nuts', () => {
    assert.deepEqual(parseAllergies('peanuts').rules.map((r) => r.key), ['peanut'])
    assert.deepEqual(parseAllergies('tree nuts, cashew').rules.map((r) => r.key), ['tree_nut'])
  })

  test('an allergy we cannot recognise is still flagged for staff, never assumed safe', () => {
    const allergies = parseAllergies('celery')
    assert.equal(allergies.unrecognised, true)
    assert.match(verificationFor(DISHES[7], brief(), allergies), /allergy needs/)
  })

  test('verification: always set under dietary rules or allergies, absent otherwise', () => {
    assert.equal(verificationFor(DISHES[7], brief(), NO_ALLERGY), null)
    assert.match(verificationFor(DISHES[7], brief({ dietary: ['jain', 'no_garlic'] }), NO_ALLERGY), /Jain and garlic-free preparation/)
    assert.match(verificationFor(DISHES[7], brief(), parseAllergies('sesame')), /no sesame/)
    // A matching "-free" label is real data: no check needed for that allergen.
    assert.equal(verificationFor({ ...DISHES[7], dietary_labels: ['vegetarian', 'nut_free'] }, brief(), parseAllergies('cashews')), null)
  })

  test('dietaryFromText pre-ticks options from step 1 notes', () => {
    assert.deepEqual(dietaryFromText('Jain food for 20, no onion or garlic please'), ['jain', 'no_onion'])
    assert.deepEqual(dietaryFromText('Strictly VEGAN, garlic-free'), ['vegan', 'no_garlic'])
  })
})

// --- Package courses ------------------------------------------------------------------------------

describe('planCourses', () => {
  test('Basic: open slots count the customer\'s existing picks; candidates exclude them and conflicts', () => {
    const courses = planCourses(PKG.basic, brief(), CATALOGUE, [uuid(1)], NO_ALLERGY)
    const starters = courses.find((c) => c.label === 'Starters')
    assert.equal(starters.open, 1)
    assert.ok(!ids(starters.candidates).includes(uuid(1)), 'already chosen')
    assert.ok(!ids(starters.candidates).includes(uuid(4)), 'non-veg screened')
    assert.ok(!courses.some((c) => ids(c.candidates).includes(uuid(13))), 'drinks are not in Basic')
  })

  test('long courses are shortlisted: preferred cuisines first, then variety across cuisines', () => {
    const many = ['Indian', 'Oriental', 'Continental'].flatMap((cuisine) =>
      Array.from({ length: 30 }, (_, i) => dish(200 + i + cuisine.length * 100, `${cuisine} ${i}`, CAT.mains, VEG, 'Veg', cuisine)))
    const list = shortlist(many, ['oriental'])
    assert.equal(list.length, MAX_CANDIDATES_PER_COURSE)
    assert.ok(list.slice(0, 30).every((d) => d.cuisine === 'Oriental'))
    const rest = list.slice(30).map((d) => d.cuisine)
    assert.ok(rest.includes('Indian') && rest.includes('Continental'), 'not just the first cuisine alphabetically')
    assert.equal(shortlist(many.slice(0, 5)).length, 5)
  })

  test('Custom: every category is a course with no limit', () => {
    const courses = planCourses(PKG.custom, brief({ food_preference: 'both' }), CATALOGUE, [], NO_ALLERGY)
    assert.equal(courses.length, 4)
    assert.ok(courses.every((c) => c.choices === null && c.open === null))
  })
})

// --- Validating model output -----------------------------------------------------------------------

function context(pkg = PKG.basic, b = brief(), selected = [], allergies = NO_ALLERGY) {
  const courses = planCourses(pkg, b, CATALOGUE, selected, allergies)
  const refs = new Map()
  courses.flatMap((c) => c.candidates).forEach((d) => refs.has(d.id) || refs.set(d.id, `d${refs.size + 1}`))
  const addons = ADDONS.filter((a) => !a.is_included && !a.is_dietary)
  return { courses, refs, addons, addonRefs: new Map(addons.map((a, i) => [a.id, `a${i + 1}`])), isCustom: pkg.is_custom, brief: b, allergies }
}
const pick = (ctx, n, name) => ({ ref: ctx.refs.get(uuid(n)), name: name ?? DISHES.find((d) => d.id === uuid(n)).name, reason: 'Fits.' })

describe('validatePlan', () => {
  test('a good Basic plan is kept, with course labels and no verification', () => {
    const ctx = context()
    const plan = validatePlan({ summary: 'Nice.', notes: '', dishes: [pick(ctx, 1), pick(ctx, 2), pick(ctx, 8), pick(ctx, 10), pick(ctx, 12)], addons: [] }, ctx)
    assert.deepEqual(ids(plan.dishes), [uuid(1), uuid(2), uuid(8), uuid(10), uuid(12)])
    assert.equal(plan.dishes[0].course, 'Starters')
    assert.equal(plan.dishes[0].verify, null)
    assert.deepEqual(plan.unfilled, [])
  })

  test('over-limit picks are dropped and empty courses reported', () => {
    const ctx = context()
    const plan = validatePlan({ summary: '', notes: '', dishes: [pick(ctx, 1), pick(ctx, 2), pick(ctx, 3), pick(ctx, 8)], addons: [] }, ctx)
    assert.deepEqual(ids(plan.dishes), [uuid(1), uuid(2), uuid(8)])
    assert.equal(plan.dropped, 1)
    assert.deepEqual(plan.unfilled, [{ course: 'Main course', remaining: 1 }, { course: 'Desserts', remaining: 1 }])
  })

  test('the customer\'s own picks use up the allowance', () => {
    const ctx = context(PKG.basic, brief(), [uuid(1), uuid(2)])
    const plan = validatePlan({ summary: '', notes: '', dishes: [{ ref: 'd99', name: 'Aloo Tikki', reason: '' }, pick(ctx, 8)], addons: [] }, ctx)
    assert.deepEqual(ids(plan.dishes), [uuid(8)], 'no starter slots left')
  })

  test('invented refs, mismatched names, screened dishes and duplicates are rejected', () => {
    const ctx = context()
    const plan = validatePlan({ summary: '', notes: '', dishes: [
      { ref: 'd999', name: 'Lobster Thermidor', reason: '' },
      { ref: 'x1', name: 'Chicken Tikka', reason: '' }, // real dish, but non-veg: not a candidate
      { ref: ctx.refs.get(uuid(1)), name: 'Something Else', reason: '' }, // ref/name disagree, name unknown
      pick(ctx, 8), pick(ctx, 8),
    ], addons: [] }, ctx)
    assert.deepEqual(ids(plan.dishes), [uuid(8)])
    assert.equal(plan.dropped, 4)
  })

  test('a slipped ref is corrected by an exact candidate name', () => {
    const ctx = context()
    const plan = validatePlan({ summary: '', notes: '', dishes: [{ ref: ctx.refs.get(uuid(2)), name: 'Chana Masala', reason: '' }], addons: [] }, ctx)
    assert.deepEqual(ids(plan.dishes), [uuid(8)])
  })

  test('add-ons: only pickable ones, never included or dietary options, max 3', () => {
    const ctx = context()
    const plan = validatePlan({ summary: '', notes: '', dishes: [pick(ctx, 8)], addons: [
      { ref: 'a1', name: 'Mocktail Counter', reason: 'Summer.' },
      { ref: 'zz', name: 'Buffet setup', reason: '' },
      { ref: 'zz', name: 'Jain', reason: '' },
    ] }, ctx)
    assert.deepEqual(plan.addons.map((a) => a.addon_id), [uuid(701)])
  })

  test('Custom: no course limits but capped in total', () => {
    const many = Array.from({ length: 40 }, (_, i) => dish(100 + i, `Dish ${i}`, CAT.mains, VEG, 'Lentils'))
    const catalogue = { ...CATALOGUE, dishes: [...DISHES, ...many] }
    const courses = planCourses(PKG.custom, brief(), catalogue, [], NO_ALLERGY)
    const refs = new Map(courses.flatMap((c) => c.candidates).map((d, i) => [d.id, `d${i + 1}`]))
    const plan = validatePlan({ summary: '', notes: '', dishes: many.map((d) => ({ ref: refs.get(d.id), name: d.name, reason: '' })), addons: [] },
      { courses, refs, addons: [], addonRefs: new Map(), isCustom: true, brief: brief(), allergies: NO_ALLERGY })
    assert.equal(plan.dishes.length, CUSTOM_MAX_DISHES)
  })

  test('dietary rules and allergies flag every planned dish for staff', () => {
    const ctx = context(PKG.basic, brief({ dietary: ['no_garlic'] }), [], parseAllergies('sesame'))
    const plan = validatePlan({ summary: '', notes: '', dishes: [pick(ctx, 8)], addons: [] }, ctx)
    assert.match(plan.dishes[0].verify, /garlic-free preparation and no sesame/)
  })

  test('garbage, empty or all-invalid output gives null (an error for the customer, not an empty menu)', () => {
    const ctx = context()
    for (const output of [null, 'text', {}, { dishes: 'd1' }, { dishes: [] }, { dishes: [{ ref: 'nope', name: 'nope' }] }]) {
      assert.equal(validatePlan(output, ctx), null)
    }
  })
})

// --- Apply helper (the form) ----------------------------------------------------------------------------

describe('applyPlannedDishes', () => {
  const fn = (dishes = []) => ({ food_preference: 'veg', dishes })

  test('adds planned dishes into the current selection', () => {
    const r = applyPlannedDishes(fn([uuid(1)]), PKG.basic, CATALOGUE, [uuid(2), uuid(8)])
    assert.deepEqual(r.dishes, [uuid(1), uuid(2), uuid(8)])
    assert.deepEqual(r.skipped, [])
  })

  test('re-checks limits against picks made after planning, and skips dishes the package no longer offers', () => {
    const r = applyPlannedDishes(fn([uuid(1), uuid(3)]), PKG.basic, CATALOGUE, [uuid(2), uuid(13), uuid(4), uuid(8)])
    assert.deepEqual(r.added, [uuid(8)])
    assert.deepEqual(r.skipped, [uuid(2), uuid(13), uuid(4)])
  })
})

// --- Endpoint ----------------------------------------------------------------------------------------------

const ENV = { VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_T', SUPABASE_SECRET_KEY: 'sb_secret_T', GEMINI_API_KEY: 'AIzaTEST', RATE_LIMIT_SALT: 'salt' }
const geminiAnswer = (obj, finishReason = 'STOP') => ({ candidates: [{ finishReason, content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] })

function setup({ slot = { data: { allowed: true }, error: null }, answer, env = ENV, throws = null, allowLocal = () => true, catalogue = CATALOGUE,
  priority = { data: [], error: null } } = {}) {
  const calls = []
  const createClient = (url, key) => ({
    // ai_priority_dishes: from().select().eq() resolves like a PostgREST query.
    from: (table) => ({
      select: () => ({
        eq: async (col, val) => {
          calls.push(['priority', key, { table, col, val }])
          return priority
        },
      }),
    }),
    rpc: async (name, args) => {
      calls.push([name, key, args])
      if (name === 'get_public_catalogue') return { data: catalogue, error: null }
      return slot
    },
  })
  const generateMenu = async (req) => {
    calls.push(['ai', req])
    if (throws) throw throws
    // Default: answer with whatever ref the prompt gave Chana Masala, plus a few bad picks.
    const ref = req.userText.match(/(d\d+) \| Chana Masala/)?.[1]
    return geminiAnswer(answer ?? { summary: 'A warm menu.', notes: '', dishes: [{ ref, name: 'Chana Masala', reason: 'Hearty.' }, { ref: 'd404', name: 'Ghost', reason: '' }], addons: [] })
  }
  return { handler: createMenuPlanHandler({ createClient, env, generateMenu, allowLocal }), calls }
}

const post = (body, ip = '203.0.113.9') =>
  new Request('http://localhost/api/public-menu-plan', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
const GOOD = {
  event_type: 'wedding', guest_count: 200, food_preference: 'veg', package_id: PKG.basic.id, function_date: '2027-01-15', function_time: '19:30',
  full_name: 'Asha Rao', email: 'asha@example.com', phone: '+91 98765 43210', venue_name: 'Grand Palace', preferences: 'call 9876543210',
}

describe('public menu plan endpoint', () => {
  test('happy path: public catalogue (anon key), hashed-IP claim (secret key), then AI; output validated', async () => {
    const { handler, calls } = setup()
    const res = await handler(post(GOOD))
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.deepEqual(ids(body.dishes), [uuid(8)], 'the invented dish is dropped')
    assert.equal(body.dropped, undefined, 'internal counters are not exposed')
    assert.deepEqual(calls.map((c) => c[0]), ['get_public_catalogue', 'claim_public_menu_plan_slot', 'priority', 'ai'])
    assert.equal(calls[0][1], ENV.VITE_SUPABASE_PUBLISHABLE_KEY)
    assert.equal(calls[1][1], ENV.SUPABASE_SECRET_KEY)
    assert.equal(calls[1][2].p_client_key, clientKey('203.0.113.9', 'salt'))
  })

  test('the AI prompt has the event context but no personal details, IP or ids', async () => {
    const { handler, calls } = setup()
    await handler(post(GOOD))
    const { systemText, userText } = calls.find((c) => c[0] === 'ai')[1]
    const prompt = systemText + userText
    for (const secret of ['Asha', 'asha@example.com', '98765', '9876543210', 'Grand Palace', '203.0.113.9', uuid(8), 'AIzaTEST']) {
      assert.ok(!prompt.includes(secret), `prompt leaks ${secret}`)
    }
    for (const context of ['Wedding', 'Guests: 200', 'dinner', 'winter', 'Basic', 'Starters 2']) assert.ok(prompt.includes(context), context)
    assert.ok(!prompt.includes('Chicken Tikka'), 'non-veg dishes are never offered for a veg event')
  })

  test('rate limited by the database or in memory: 429 and no AI call', async () => {
    for (const opts of [{ slot: { data: { allowed: false, reason: 'visitor' }, error: null } }, { allowLocal: () => false }]) {
      const { handler, calls } = setup(opts)
      assert.equal((await handler(post(GOOD))).status, 429)
      assert.ok(!calls.some((c) => c[0] === 'ai'))
    }
  })

  test('limiter function missing: refused on Vercel (fails closed), allowed locally', async () => {
    const slot = { data: null, error: { code: 'PGRST202' } }
    assert.equal((await setup({ slot, env: { ...ENV, VERCEL: '1' } }).handler(post(GOOD))).status, 503)
    assert.equal((await setup({ slot }).handler(post(GOOD))).status, 200)
  })

  test('on Vercel without RATE_LIMIT_SALT nothing runs', async () => {
    const { handler, calls } = setup({ env: { ...ENV, RATE_LIMIT_SALT: '', VERCEL: '1' } })
    assert.equal((await handler(post(GOOD))).status, 503)
    assert.equal(calls.length, 0)
  })

  test('invalid AI responses: not JSON, truncated, or no valid dishes → 502 with a friendly message', async () => {
    for (const answer of [geminiAnswer('not json'), geminiAnswer({ dishes: [] }, 'MAX_TOKENS'), geminiAnswer({ summary: 'x', dishes: [{ ref: 'd1', name: 'Pizza' }] })]) {
      const createClient = () => ({ rpc: async (n) => (n === 'get_public_catalogue' ? { data: CATALOGUE, error: null } : { data: { allowed: true }, error: null }) })
      const handler = createMenuPlanHandler({ createClient, env: ENV, generateMenu: async () => answer, allowLocal: () => true })
      const res = await handler(post(GOOD))
      assert.equal(res.status, 502)
      assert.match((await res.json()).error, /choose your dishes/)
    }
  })

  test('provider overloaded or timed out → 503 / 504', async () => {
    assert.equal((await setup({ throws: Object.assign(new Error('busy'), { status: 503 }) }).handler(post(GOOD))).status, 503)
    assert.equal((await setup({ throws: Object.assign(new Error('slow'), { name: 'TimeoutError' }) }).handler(post(GOOD))).status, 504)
  })

  test('bad requests never reach the limiter or the AI', async () => {
    for (const [body, status] of [['{bad', 400], [{ ...GOOD, guest_count: -1 }, 400], [{ ...GOOD, package_id: uuid(999) }, 409], ['x'.repeat(13_000), 413]]) {
      const { handler, calls } = setup()
      assert.equal((await handler(post(body))).status, status)
      assert.ok(!calls.some((c) => c[0] === 'claim_public_menu_plan_slot' || c[0] === 'ai'))
    }
  })

  test('a full package or requirements nothing fits are explained, without an AI call', async () => {
    const full = { ...GOOD, selected_dish_ids: [uuid(1), uuid(2), uuid(8), uuid(10), uuid(12)] }
    assert.equal((await setup().handler(post(full))).status, 409)
    const dairyOnly = { ...CATALOGUE, dishes: DISHES.filter((d) => ['Paneer Tikka', 'Dal Makhani', 'Gulab Jamun'].includes(d.name)) }
    const { handler, calls } = setup({ catalogue: dairyOnly })
    const res = await handler(post({ ...GOOD, dietary: ['vegan'] }))
    assert.equal(res.status, 422)
    assert.match((await res.json()).error, /our team will plan the menu with you/)
    assert.ok(!calls.some((c) => c[0] === 'ai' || c[0] === 'claim_public_menu_plan_slot'))
  })

  test('the customer\'s own clashing picks come back as warnings', async () => {
    const { handler } = setup()
    const res = await handler(post({ ...GOOD, dietary: ['no_garlic'], selected_dish_ids: [uuid(6)] }))
    assert.equal(res.status, 200)
    assert.match((await res.json()).warnings[0], /Garlic Mushrooms: contains garlic/)
  })
})

describe('memory limiter', () => {
  test('allows 4 per window per visitor, then refuses until the window passes', () => {
    let t = 0
    const allow = createMemoryLimiter({ now: () => t })
    assert.deepEqual([1, 2, 3, 4, 5].map(() => allow('k')), [true, true, true, true, false])
    assert.equal(allow('other'), true)
    t = 11 * 60_000
    assert.equal(allow('k'), true)
  })
})

// --- AI priority dishes (admin) ------------------------------------------------------------------------------

const rowsFor = (...ns) => ({ data: ns.map((n) => ({ dish_id: uuid(n) })), error: null })
const promptOf = (calls) => {
  const { systemText, userText } = calls.find((c) => c[0] === 'ai')[1]
  return { systemText, userText }
}

describe('AI priority dishes', () => {
  test('with no priority dishes the prompt is exactly the same as before (empty, missing table or error)', async () => {
    const baseline = setup()
    await baseline.handler(post(GOOD))
    const expected = promptOf(baseline.calls)
    assert.equal(expected.systemText, SYSTEM_PROMPT)
    assert.ok(!expected.userText.includes('priority'))
    for (const priority of [{ data: null, error: { code: '42P01' } }, rowsFor(4), rowsFor(999)]) {
      // a missing table, a non-veg dish for a veg event, and a dish not on the menu: all mean "none"
      const run = setup({ priority })
      assert.equal((await run.handler(post(GOOD))).status, 200)
      assert.deepEqual(promptOf(run.calls), expected)
    }
  })

  test('priorities are read with the service key and tagged on eligible candidates only', async () => {
    const { handler, calls } = setup({ priority: rowsFor(2, 8, 4) })
    await handler(post(GOOD))
    const read = calls.find((c) => c[0] === 'priority')
    assert.equal(read[1], ENV.SUPABASE_SECRET_KEY)
    assert.deepEqual(read[2], { table: 'ai_priority_dishes', col: 'is_active', val: true })
    const { systemText, userText } = promptOf(calls)
    assert.ok(systemText.endsWith(PRIORITY_RULES))
    assert.match(userText, /Hara Bhara Kebab \|[^\n]*\| priority/)
    assert.match(userText, /Chana Masala \|[^\n]*\| priority/)
    assert.ok(!userText.includes('Chicken Tikka'), 'a non-veg priority dish never reaches a veg brief')
  })

  test('priority never overrides dietary needs, allergies, chosen dishes or package limits', async () => {
    // Paneer Tikka and Peanut Chaat are priorities, but the brief is vegan with a peanut allergy;
    // Hara Bhara Kebab is a priority the customer already chose.
    const { handler, calls } = setup({ priority: rowsFor(1, 5, 2) })
    await handler(post({ ...GOOD, dietary: ['vegan'], allergies: 'peanuts', selected_dish_ids: [uuid(2)] }))
    const { systemText, userText } = promptOf(calls)
    assert.equal(systemText, SYSTEM_PROMPT, 'no eligible priority left, so no priority instructions')
    for (const name of ['Paneer Tikka', 'Peanut Chaat']) assert.ok(!userText.includes(name), name)

    const ctx = context(PKG.basic, brief(), [], NO_ALLERGY)
    const priority = new Set([uuid(1), uuid(2), uuid(3)])
    const plan = validatePlan({ summary: '', notes: '', dishes: [pick(ctx, 1), pick(ctx, 2), pick(ctx, 3)], addons: [] }, { ...ctx, priority })
    assert.deepEqual(ids(plan.dishes), [uuid(1), uuid(2)], 'a third priority starter is still over the limit of 2')
    assert.equal(plan.priorityUsed, 2)
  })

  test('shortlisting a long course always keeps the priority dishes', () => {
    const many = Array.from({ length: 80 }, (_, i) => dish(300 + i, `Curry ${String(i).padStart(2, '0')}`, CAT.mains, VEG, 'Veg', i % 2 ? 'Indian' : 'Oriental'))
    const priority = new Set([uuid(379), uuid(378)])
    const list = shortlist(many, [], MAX_CANDIDATES_PER_COURSE, priority)
    assert.equal(list.length, MAX_CANDIDATES_PER_COURSE)
    assert.ok(ids(list).includes(uuid(379)) && ids(list).includes(uuid(378)))
    assert.deepEqual(shortlist(many, [], MAX_CANDIDATES_PER_COURSE, new Set()), shortlist(many), 'unchanged without priorities')
  })

  test('candidateText and systemPrompt only change when priorities are present', () => {
    const ctx = context()
    assert.equal(candidateText(ctx.courses, ctx.refs, new Set()), candidateText(ctx.courses, ctx.refs))
    assert.ok(candidateText(ctx.courses, ctx.refs, new Set([uuid(8)])).includes('Chana Masala | Indian | veg | ingredients: Chickpeas, Tomato | taste: Savoury | priority'))
    assert.equal(systemPrompt(false), SYSTEM_PROMPT)
  })

  test('internal wording never reaches the customer', async () => {
    assert.equal(hideInternal('A lovely menu. We have paneer in stock. Enjoy!'), 'A lovely menu. Enjoy!')
    const { handler } = setup({
      priority: rowsFor(8),
      answer: { summary: 'Warm winter food. Chana Masala is a kitchen priority to reduce wastage.', notes: 'Uses surplus stock.',
        dishes: [{ ref: 'd1', name: 'Chana Masala', reason: 'Hearty and comforting. Prioritised to use stock.' }], addons: [] },
    })
    const res = await handler(post(GOOD))
    const text = await res.text()
    assert.equal(res.status, 200)
    for (const word of ['priorit', 'stock', 'wastage', 'surplus', 'priorityUsed']) assert.ok(!text.toLowerCase().includes(word.toLowerCase()), word)
    const body = JSON.parse(text)
    assert.equal(body.summary, 'Warm winter food.')
    assert.equal(body.dishes[0].reason, 'Hearty and comforting.')
  })

  test('without priorities the customer text is left exactly as the model wrote it', async () => {
    const { handler } = setup({ answer: { summary: 'Plenty of choice in stock-pot soups.', notes: '', dishes: [{ ref: 'd1', name: 'Chana Masala', reason: 'Hearty.' }], addons: [] } })
    assert.equal((await (await handler(post(GOOD))).json()).summary, 'Plenty of choice in stock-pot soups.')
  })
})
