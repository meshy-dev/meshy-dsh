// The account's plan, as `balance get` reports it for a browser sign-in: `plan` (free, starter, pro,
// ...) and `downloads_unmetered` (whether the plan's downloads of its own tasks go uncounted). An API
// key, a Meshy API that does not send them yet, or a failed read leaves both unknown: then a task
// Meshy sent without file links is never downloaded here, and no text names a plan.
// Plans are kept per key (a sign-in, or a stored profile) for a few minutes, and a balance read made
// for another reason (a status read, a token renewal) is kept too, so most uses read nothing.

/** How long a plan read is kept before its next use reads it again. */
export const PLAN_TTL_MS = 5 * 60_000

/** Neither the plan nor whether its downloads are counted is known. */
export const UNKNOWN_PLAN = Object.freeze({ plan: null, unmetered: null })

/** What a `balance get` result says: `{ plan, unmetered }`, each null where it says nothing. */
export function planOf(result) {
  const plan = typeof result?.plan === 'string' && result.plan.trim() ? result.plan.trim().toLowerCase() : null
  const unmetered = typeof result?.downloads_unmetered === 'boolean' ? result.downloads_unmetered : null
  return plan === null && unmetered === null ? UNKNOWN_PLAN : Object.freeze({ plan, unmetered })
}

/**
 * Plans kept by key. `read(key, { signal })` resolves to that key's `balance get` envelope. `get`
 * serves a kept plan younger than `ttlMs` (with `fresh`, none), and one read runs per key at a time;
 * `note` keeps the plan of a balance read made elsewhere. A null key (no known sign-in) is unknown.
 * A failed read is unknown and not kept, so the next use reads again.
 */
export function createPlans({ read, now = Date.now, ttlMs = PLAN_TTL_MS }) {
  const kept = new Map()
  const reading = new Map()

  function note(key, envelope) {
    if (key == null) return UNKNOWN_PLAN
    if (envelope?.ok !== true) {
      kept.delete(key)
      return UNKNOWN_PLAN
    }
    const plan = planOf(envelope.result)
    kept.set(key, { plan, at: now() })
    return plan
  }

  async function get(key, { fresh = false, signal } = {}) {
    if (key == null) return UNKNOWN_PLAN
    const hit = kept.get(key)
    if (!fresh && hit && now() - hit.at < ttlMs) return hit.plan
    let pending = reading.get(key)
    if (!pending) {
      pending = (async () => {
        try {
          return note(key, await read(key, { signal }))
        } catch (err) {
          if (err?.name === 'AbortError') throw err
          return note(key, null)
        }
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

  return { get, note, forget }
}
