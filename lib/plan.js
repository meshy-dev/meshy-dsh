// The account's plan, as Meshy's account endpoint reports it (`meshy api GET /v2/me`): its `plan`
// (free, starter, pro, premium, ultra, studio, enterprise, maxunlimited; max on older accounts).
// Meshy counts the downloads of Free and Starter only; every other plan's downloads of its own tasks
// go uncounted. A Meshy API without that endpoint yet (404), a reply that names no plan, or a failed
// read leaves it unknown: then a task Meshy sent without file links is never downloaded here, and
// no text names a plan.
// Plans are kept per key (a sign-in, or a stored profile): a known one for a few minutes, an
// unknown answer for a few hours, so an API without the endpoint is not asked on every preview.

/** The CLI arguments that read the plan: the request as the API reference names it. */
export const PLAN_ARGS = ['api', 'GET', '/v2/me']

/** How long a plan read is kept before its next use reads it again. */
export const PLAN_TTL_MS = 5 * 60_000

/** How long an answer that names no plan (no such endpoint yet, or a reply without one) is kept. */
export const UNKNOWN_PLAN_TTL_MS = 3 * 3600_000

/** Neither the plan nor whether its downloads are counted is known. */
export const UNKNOWN_PLAN = Object.freeze({ plan: null, unmetered: null })

/** The plans whose downloads Meshy counts toward a monthly limit; any other plan's are not counted. */
const COUNTED_PLANS = new Set(['free', 'starter'])

/**
 * What the account endpoint's reply says: `{ plan, unmetered }` by the plan it names, `unmetered`
 * false for Free and Starter and true for any other plan (one Meshy adds later included). A reply
 * that names no plan is unknown; no other field of it decides.
 */
export function planOf(body) {
  const plan = typeof body?.plan === 'string' && body.plan.trim() ? body.plan.trim().toLowerCase() : null
  return plan === null ? UNKNOWN_PLAN : Object.freeze({ plan, unmetered: !COUNTED_PLANS.has(plan) })
}

/**
 * What a `meshy api GET /v2/me` envelope says, and whether to keep it: a reply (its body is
 * `result.body`) or a 404 is an answer, kept; any other failure is unknown and not kept.
 */
function answerOf(envelope) {
  if (envelope?.ok === true) return { plan: planOf(envelope.result?.body), kept: true }
  const missing = envelope?.error?.code === 'not_found' || envelope?.error?.http_status === 404
  return { plan: UNKNOWN_PLAN, kept: missing }
}

/**
 * Plans kept by key. `read(key, { signal })` resolves to that key's `meshy api GET /v2/me`
 * envelope. `get` serves a kept plan (with `fresh`, none), and one read runs per key at a time.
 * A null key (no known sign-in) is unknown.
 */
export function createPlans({ read, now = Date.now, ttlMs = PLAN_TTL_MS, unknownTtlMs = UNKNOWN_PLAN_TTL_MS }) {
  const kept = new Map()
  const reading = new Map()

  async function get(key, { fresh = false, signal } = {}) {
    if (key == null) return UNKNOWN_PLAN
    const hit = kept.get(key)
    if (!fresh && hit && now() - hit.at < (hit.plan === UNKNOWN_PLAN ? unknownTtlMs : ttlMs)) return hit.plan
    let pending = reading.get(key)
    if (!pending) {
      pending = (async () => {
        let answer
        try {
          answer = answerOf(await read(key, { signal }))
        } catch (err) {
          if (err?.name === 'AbortError') throw err
          answer = answerOf(null)
        }
        if (answer.kept) kept.set(key, { plan: answer.plan, at: now() })
        else kept.delete(key)
        return answer.plan
      })().finally(() => reading.delete(key))
      reading.set(key, pending)
    }
    return pending
  }

  /** Drop what is kept for `key`, or for every key. */
  function forget(key) {
    if (key === undefined) kept.clear()
    else kept.delete(key)
  }

  return { get, forget }
}
