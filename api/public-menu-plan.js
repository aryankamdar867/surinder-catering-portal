import { createClient as supabaseCreateClient } from '@supabase/supabase-js'
import { classifyProviderError, generateMenu as geminiGenerateMenu, logProviderError } from './_lib/gemini.js'
import {
  OUTPUT_SCHEMA, addonText, conflictOf, briefText, candidateText, parseAllergies, planCourses, readPlanRequest,
  selectionWarnings, systemPrompt, validatePlan,
} from './_lib/menuPlanner.js'
import { clientIp, clientKey } from './public-enquiry.js'

// POST /api/public-menu-plan – the AI Menu Planner on the public enquiry form (no login).
//
// Guarantees:
//  * Only menu-relevant fields are read (event type, date/time, guests, package, food
//    preference, cuisines, dietary needs, allergies, chosen dishes). Contact details are never
//    requested, and emails/phone numbers/links typed into free text are removed before the
//    AI sees anything. The visitor's IP is only ever stored as an HMAC (RATE_LIMIT_SALT).
//  * The catalogue is the PUBLIC one (get_public_catalogue(), anon key): active dishes only,
//    exactly what the form offers. Package course limits use the form's own courseOptions().
//  * Dishes that clearly clash with the food preference, dietary needs or allergies are
//    removed BEFORE the AI is asked, and every pick is validated AFTER: unknown refs, dishes
//    outside the screened list, duplicates and anything over a course's allowance are dropped.
//    Each dish under a dietary rule or allergy is flagged for staff to confirm.
//  * Add-ons are suggestions only; nothing is priced or added here.
//  * Admin "AI priority dishes" (ai_priority_dishes, read with the service role) are a gentle
//    preference among dishes that ALREADY passed every rule above; they never reach the
//    customer. Without any (or if they can't be read) the planner works exactly as before.
//  * Rate limit per visitor and overall (claim_public_menu_plan_slot, service role only), plus
//    an in-memory first line. On Vercel a missing salt, secret or limiter refuses (fails closed).
//  * GEMINI_API_KEY and SUPABASE_SECRET_KEY stay on the server and are never logged.

const MAX_BODY_BYTES = 12_000
const UNAVAILABLE = 'The menu planner is unavailable right now. Please choose your dishes below, or try again shortly.'
const BUSY = 'You have asked for several menus. Please wait a few minutes, or choose your dishes below.'

/** Gemini finish reasons that mean the content was declined rather than a provider fault. */
const DECLINED = ['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'LANGUAGE', 'IMAGE_SAFETY']

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })
const fail = (status, error) => json(status, { error })

const isDeployed = (env) => env.VERCEL === '1' || Boolean(env.VERCEL_ENV)

/**
 * First-line limiter per server instance (Vercel reuses warm instances): 4 plans per 10
 * minutes per visitor. The database limiter is the real one; this one also covers local
 * development before that migration is applied.
 */
export function createMemoryLimiter({ limit = 4, windowMs = 10 * 60_000, now = Date.now } = {}) {
  const hits = new Map()
  return (key) => {
    const t = now()
    const recent = (hits.get(key) ?? []).filter((at) => t - at < windowMs)
    if (recent.length >= limit) {
      hits.set(key, recent)
      return false
    }
    recent.push(t)
    hits.set(key, recent)
    if (hits.size > 5000) hits.delete(hits.keys().next().value)
    return true
  }
}

const sharedLimiter = createMemoryLimiter()

/**
 * Active admin priority dishes that are candidates for this brief (so they already passed the
 * package, preference, dietary, allergy and availability rules). An error, or the table not
 * existing yet, means no priorities: the planner then behaves exactly as without them.
 */
async function loadPriority(service, eligible) {
  let data
  try {
    const result = await service.from('ai_priority_dishes').select('dish_id').eq('is_active', true)
    if (result.error) throw result.error
    data = result.data
  } catch (err) {
    console.warn('public-menu-plan: priority dishes unavailable, planning without them', err?.code ?? err?.name)
    return new Set()
  }
  return new Set((data ?? []).map((r) => r.dish_id).filter(eligible))
}

export function createMenuPlanHandler({
  createClient = supabaseCreateClient, env = process.env, generateMenu = geminiGenerateMenu, allowLocal = sharedLimiter,
} = {}) {
  return async function handle(request) {
    const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL
    const publishableKey = env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY
    const secretKey = env.SUPABASE_SECRET_KEY
    const apiKey = env.GEMINI_API_KEY
    const salt = env.RATE_LIMIT_SALT || (isDeployed(env) ? null : 'local-development-salt')
    if (!supabaseUrl || !publishableKey || !secretKey || !apiKey || !salt) {
      console.error('public-menu-plan: server settings missing (GEMINI_API_KEY, SUPABASE_SECRET_KEY, RATE_LIMIT_SALT or Supabase URL/key)')
      return fail(503, UNAVAILABLE)
    }

    // 1. Request
    const raw = await request.text().catch(() => '')
    if (raw.length > MAX_BODY_BYTES) return fail(413, 'That request is too large.')
    let body
    try {
      body = JSON.parse(raw)
    } catch {
      return fail(400, 'Invalid request.')
    }
    const { brief, selected, avoid, error: inputError } = readPlanRequest(body)
    if (inputError) return fail(400, inputError)

    // 2. Public catalogue (the same data the form shows)
    const noSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
    const { data: catalogue, error: catalogueError } = await createClient(supabaseUrl, publishableKey, noSession).rpc('get_public_catalogue')
    if (catalogueError || !catalogue) {
      console.error('public-menu-plan: catalogue failed', catalogueError?.code)
      return fail(502, "We couldn't load our menu. Please try again.")
    }
    const pkg = catalogue.packages.find((p) => p.id === brief.package_id)
    if (!pkg) return fail(409, 'That package is no longer available. Please choose another.')

    const allergies = parseAllergies(brief.allergies)
    const courses = planCourses(pkg, brief, catalogue, selected, allergies)
    const offered = new Set(courses.flatMap((c) => [...c.allDishIds]))
    const selectedDishes = catalogue.dishes.filter((d) => selected.includes(d.id) && offered.has(d.id))
    const openSlots = courses.reduce((n, c) => n + (c.open ?? Infinity), 0)
    if (!pkg.is_custom && openSlots === 0) return fail(409, 'Every course in this package already has its full choice of dishes.')
    if (!courses.some((c) => c.candidates.length && (c.open === null || c.open > 0))) {
      return fail(422, 'No dishes on our menu clearly fit these requirements. Please add them to your notes and our team will plan the menu with you.')
    }

    // 3. Rate limit (before any AI cost). The raw IP never leaves this function.
    const key = clientKey(clientIp(request), salt)
    if (!allowLocal(key)) return fail(429, BUSY)
    const service = createClient(supabaseUrl, secretKey, noSession)
    const { data: slot, error: slotError } = await service.rpc('claim_public_menu_plan_slot', { p_client_key: key })
    if (slotError) {
      const missing = slotError.code === 'PGRST202' || slotError.code === '42883'
      if (!missing || isDeployed(env)) {
        console.error('public-menu-plan: rate limit check failed', slotError.code)
        return fail(503, UNAVAILABLE)
      }
      console.warn('public-menu-plan: claim_public_menu_plan_slot() is not in the database yet; using the in-memory limit (local only)')
    } else if (slot?.allowed !== true) {
      return fail(429, slot?.reason === 'global' ? UNAVAILABLE : BUSY)
    }

    // 4. Admin priority dishes: only those that survived this brief's screening count.
    const dishById = new Map(catalogue.dishes.map((d) => [d.id, d]))
    const eligible = (id) => offered.has(id) && !selected.includes(id) && dishById.has(id) && !conflictOf(dishById.get(id), brief, allergies.rules)
    const priority = await loadPriority(service, eligible)
    const planned = priority.size ? planCourses(pkg, brief, catalogue, selected, allergies, priority) : courses

    // 5. Ask the AI. Short refs keep the prompt small; ids never go to the model.
    const refs = new Map()
    planned.flatMap((c) => c.candidates).forEach((d) => refs.has(d.id) || refs.set(d.id, `d${refs.size + 1}`))
    const addons = catalogue.addon_categories.flatMap((c) => c.addons).filter((a) => !a.is_included && !a.is_dietary)
    const addonRefs = new Map(addons.map((a, i) => [a.id, `a${i + 1}`]))
    const avoidDishes = catalogue.dishes.filter((d) => avoid.includes(d.id))

    let response
    try {
      response = await generateMenu({
        apiKey,
        schema: OUTPUT_SCHEMA,
        systemText: systemPrompt(priority.size > 0),
        userText: [
          briefText({ brief, pkg, courses: planned, selectedDishes, avoidDishes, allergies }),
          '',
          '<candidate_dishes>',
          candidateText(planned, refs, priority),
          '</candidate_dishes>',
          '<addons>',
          addonText(addons, addonRefs) || 'none',
          '</addons>',
        ].join('\n'),
      })
    } catch (err) {
      const failure = classifyProviderError(err)
      logProviderError(`public-menu-plan ${failure.reason}`, err)
      return fail(failure.status, failure.status === 504 ? 'Our menu planner took too long. Please try again.' : UNAVAILABLE)
    }

    // 6. Validate everything the model said.
    const candidate = response?.candidates?.[0]
    if (response?.promptFeedback?.blockReason || DECLINED.includes(candidate?.finishReason)) {
      console.error('public-menu-plan: model declined', response?.promptFeedback?.blockReason ?? candidate?.finishReason)
      return fail(422, "We couldn't plan a menu from these details. Try changing your notes, or choose your dishes below.")
    }
    let result = null
    if (candidate?.finishReason === 'STOP') {
      try {
        result = JSON.parse((candidate.content?.parts ?? []).filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join(''))
      } catch {
        result = null
      }
    }
    const plan = validatePlan(result, { courses: planned, refs, addons, addonRefs, isCustom: pkg.is_custom, brief, allergies, priority })
    if (!plan) {
      console.error('public-menu-plan: unusable model output', candidate?.finishReason ?? 'none', response?.responseId ?? null)
      return fail(502, UNAVAILABLE)
    }
    if (plan.dropped) console.warn('public-menu-plan: dropped invalid or over-limit picks:', plan.dropped)

    if (priority.size) console.info('public-menu-plan: priority dishes offered', priority.size, 'chosen', plan.priorityUsed)
    // Internal counters (and anything about priority) never go back to the customer.
    const { dropped, priorityUsed, ...publicPlan } = plan // eslint-disable-line no-unused-vars
    return json(200, { ...publicPlan, warnings: selectionWarnings(selectedDishes, brief, allergies) })
  }
}

export const POST = (request) => createMenuPlanHandler()(request)
