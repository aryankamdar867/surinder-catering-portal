// Google Gemini client for /api/menu-suggestions: the model plan, the HTTP call and the
// hedged multi-model request. Files under api/_lib are helpers, not routes.

/** Overall budget for the AI call. Overridable for tests; capped below the 60 s function limit. */
export const aiDeadlineMs = () => {
  const n = Number(process.env.MENU_SUGGESTIONS_AI_TIMEOUT_MS)
  return Number.isFinite(n) && n > 0 ? Math.min(n, 45_000) : 45_000
}

const UNAVAILABLE = 'Menu suggestions are unavailable right now. Please try again shortly.'

// Google Gemini (generateContent REST API). The primary model reasons briefly (thinking
// level "low"). Gemini models are often overloaded ("high demand" 503s, or requests that
// hang), each model separately, so fallbacks from other model lines back it up.
// Override with GEMINI_MODEL, GEMINI_FALLBACK_MODEL (a comma-separated list; "none"
// disables fallbacks) and GEMINI_THINKING_LEVEL (minimal | low | medium | high | none).
const DEFAULT_MODEL = 'gemini-4-hydrogen'
const DEFAULT_FALLBACK_MODELS = 'gemini-3.5-flash-lite,gemini-3.5-flash'
const DEFAULT_THINKING_LEVEL = 'low'
/**
 * Hedging: if a model has not answered after this long, the next one starts alongside it
 * and the first good answer wins. A model that fails starts the next one at once.
 * The primary normally answers in ~15 s, the fallbacks in ~5–15 s.
 */
const HEDGE_AFTER_MS = [20_000, 10_000]
const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models'

/** An HTTP error from the Gemini API (status + Google's error status/message). */
export class ProviderError extends Error {
  constructor(status, body) {
    super(body?.error?.message ?? `Gemini API returned HTTP ${status}`)
    this.name = 'ProviderError'
    this.status = status
    this.type = body?.error?.status ?? null
  }
}

/** Maps a failed Gemini call to a refund reason and a customer-facing message. */
export function classifyProviderError(err) {
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError' || err?.status === 504) {
    return { reason: 'provider_timeout', status: 504, message: 'Our menu assistant took too long. Please try again.' }
  }
  if (err?.status === 429) {
    return { reason: 'provider_rate_limited', status: 503, message: 'Our menu assistant is busy. Please try again in a minute.' }
  }
  if (err?.status === 503) {
    return { reason: 'provider_overloaded', status: 503, message: 'Our menu assistant is busy. Please try again in a minute.' }
  }
  return { reason: 'provider_error', status: 502, message: UNAVAILABLE }
}

/** The models to try, in order, from the environment (with defaults). */
export function modelPlan(env = process.env) {
  const primary = env.GEMINI_MODEL?.trim() || DEFAULT_MODEL
  const fallbackSetting = env.GEMINI_FALLBACK_MODEL?.trim() || DEFAULT_FALLBACK_MODELS
  const fallbacks = fallbackSetting === 'none' ? [] : fallbackSetting.split(',').map((m) => m.trim()).filter(Boolean)
  const level = env.GEMINI_THINKING_LEVEL?.trim() || DEFAULT_THINKING_LEVEL
  const plan = [{ model: primary, thinkingLevel: level === 'none' ? null : level }]
  // Fallbacks get no thinking settings, which some (lite) models do not accept.
  for (const model of fallbacks) {
    if (!plan.some((step) => step.model === model)) plan.push({ model, thinkingLevel: null })
  }
  return plan
}

export async function callGemini({ apiKey, model, thinkingLevel, systemText, userText, schema, signal }) {
  const generationConfig = { responseMimeType: 'application/json', responseSchema: schema, maxOutputTokens: 16000 }
  if (thinkingLevel) generationConfig.thinkingConfig = { thinkingLevel }
  const res = await fetch(`${GEMINI_ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemText }] },
      contents: [{ role: 'user', parts: [{ text: userText }] }],
      generationConfig,
    }),
    signal,
  })
  if (res.ok) return res.json()
  throw new ProviderError(res.status, await res.json().catch(() => null))
}

/**
 * Asks the models in plan order, hedged: the next model starts when the previous one fails
 * or has been running for HEDGE_AFTER_MS, and the first successful answer wins (the others
 * are cancelled). Everything shares one overall deadline. Throws the most telling error
 * when every model fails: an overload or rate limit over a timeout over anything else.
 */
export async function generateMenu({ apiKey, systemText, userText, schema, plan = modelPlan(), deadlineMs = aiDeadlineMs(),
  hedgeAfterMs = HEDGE_AFTER_MS, call = callGemini }) {
  const deadline = AbortSignal.timeout(deadlineMs)
  const controllers = []
  const errors = []
  /** Cancels the requests that lost the race. */
  const cancelOthers = (winner) => controllers.forEach((c) => c !== winner && c.abort())

  return new Promise((resolve, reject) => {
    let next = 0
    let running = 0
    let settled = false
    let hedgeTimer = null

    const settleFailure = () => {
      settled = true
      clearTimeout(hedgeTimer)
      const rank = (err) => (err?.status === 503 || err?.status === 429 ? 2 : err?.name === 'TimeoutError' ? 1 : 0)
      const best = errors.reduce((a, b) => (rank(b) > rank(a) ? b : a), errors[0])
      reject(best ?? Object.assign(new Error('AI deadline reached'), { name: 'TimeoutError' }))
    }

    const startNext = () => {
      clearTimeout(hedgeTimer)
      if (settled) return
      if (next >= plan.length || deadline.aborted) {
        if (running === 0) settleFailure()
        return
      }
      const i = next++
      const step = plan[i]
      const controller = new AbortController()
      controllers.push(controller)
      running++
      hedgeTimer = setTimeout(startNext, hedgeAfterMs[Math.min(i, hedgeAfterMs.length - 1)])
      call({ apiKey, ...step, systemText, userText, schema, signal: AbortSignal.any([controller.signal, deadline]) }).then(
        (response) => {
          running--
          if (settled) return
          settled = true
          clearTimeout(hedgeTimer)
          cancelOthers(controller)
          if (i > 0) console.error('menu-suggestions: answered by fallback model', step.model)
          resolve(response)
        },
        (err) => {
          running--
          if (settled) return
          // A cancelled request after the overall deadline is a timeout, not an abort.
          const error = deadline.aborted && err?.name === 'AbortError'
            ? Object.assign(new Error('AI deadline reached'), { name: 'TimeoutError' })
            : err
          errors.push(error)
          logProviderError(`${classifyProviderError(error).reason} (${step.model})`, error)
          if (next < plan.length && !deadline.aborted) startNext()
          else if (running === 0) settleFailure()
        },
      )
    }

    deadline.addEventListener('abort', () => {
      if (!settled && running === 0) settleFailure()
    })
    startNext()
  })
}

/** Removes anything that looks like a credential before text reaches the logs. */
export function redact(value) {
  return String(value ?? '')
    .replace(/AIza[A-Za-z0-9_-]{20,}/g, 'AIza[redacted]')
    .replace(/sb_(secret|publishable)_[A-Za-z0-9_-]+/g, 'sb_$1_[redacted]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[jwt redacted]')
    .replace(/(bearer|x-api-key|x-goog-api-key)[\s:=]+\S+/gi, '$1 [redacted]')
    .replace(/([?&]key=)[^&\s]+/gi, '$1[redacted]')
    .slice(0, 300)
}

/** Logs status and error type only – never the brief, headers or keys. */
export function logProviderError(reason, err) {
  console.error('menu-suggestions: AI request failed', JSON.stringify({
    reason,
    status: err?.status ?? null,
    type: err?.type ?? err?.name ?? null,
    message: redact(err?.message),
  }))
}
