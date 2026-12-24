// The account's plan, as Meshy names it in its OIDC userinfo reply: the `plan` claim of
// `GET <API origin>/openapi/oauth/userinfo` (free, starter, pro, premium, ultra, studio, enterprise,
// maxunlimited; max on older accounts), which the host reads itself with the sign-in's own token.
// Meshy counts the downloads of Free and Starter only; every other plan's downloads of its own tasks
// go uncounted. A reply that names no plan (a Meshy API that does not send the claim yet), a 404, or
// a credential the endpoint refuses (a 401 or a 403, as an API key gets before Meshy takes one there)
// leaves it unknown for a few hours. Only the host's own sign-in tries a 401 once more, with the
// token a renewal has put in its place; a stored profile's read takes its 401 as it comes (`auth
// status` never renews). A read that fails (the network, a timeout, a 429, a 5xx) leaves it unknown
// and is not kept. While it is unknown, a task Meshy sent without file links is never downloaded
// here, and no text names a plan.
// Plans are kept per key (a sign-in, or a stored profile): a known one for a few minutes, an
// unknown answer for a few hours, so an API that does not say the plan is not asked on every preview.
// One read runs per key for everyone who asks meanwhile: a caller's stop ends only its own wait.

/** Where Meshy's OIDC userinfo is, on the API origin of the site a sign-in is on (meshy.ai or meshy.cn). */
export const USERINFO_PATH = '/openapi/oauth/userinfo'

/** How long a userinfo read may take: as long as the Meshy CLI gives its own. */
export const USERINFO_TIMEOUT_MS = 10_000

/** How long a stored profile's `auth status` (a read of the credentials file) may take. */
const STATUS_TIMEOUT_MS = 30_000

/** How long a plan read is kept before its next use reads it again. */
export const PLAN_TTL_MS = 5 * 60_000

/** How long an answer that names no plan (a reply without one, or a refused credential) is kept. */
export const UNKNOWN_PLAN_TTL_MS = 3 * 3600_000

/** Neither the plan nor whether its downloads are counted is known. */
export const UNKNOWN_PLAN = Object.freeze({ plan: null, unmetered: null })

/** The plans whose downloads Meshy counts toward a monthly limit; any other plan's are not counted. */
const COUNTED_PLANS = new Set(['free', 'starter'])

/**
 * Replies that settle the plan as unknown for a while: no such endpoint (404), or a credential the
 * endpoint does not take (401, 403). Any other one that is not a 2xx is a failed read.
 */
const SETTLED_UNKNOWN = new Set([401, 403, 404])

/**
 * What the userinfo reply says: `{ plan, unmetered }` by the plan it names, `unmetered` false for
 * Free and Starter and true for any other plan (one Meshy adds later included). A reply that names
 * no plan is unknown; no other claim of it decides.
 */
export function planOf(body) {
  const plan = typeof body?.plan === 'string' && body.plan.trim() ? body.plan.trim().toLowerCase() : null
  return plan === null ? UNKNOWN_PLAN : Object.freeze({ plan, unmetered: !COUNTED_PLANS.has(plan) })
}

/** The userinfo URL on the origin of `base` (an API origin, or the CLI's `base_url`), or null. */
export function userinfoUrl(base) {
  try {
    return typeof base === 'string' && base ? `${new URL(base).origin}${USERINFO_PATH}` : null
  } catch {
    return null
  }
}

/**
 * GET userinfo on the origin of `base` with `token` (an OAuth access token or an API key) as a
 * bearer credential, within `timeoutMs`, and resolve to `{ status, body }`: `body` is the JSON a
 * 2xx reply carries, else null. No credential or no origin resolves to null, nothing asked. It
 * rejects when the request does not complete: the network, a redirect (the token never follows
 * one), `timeoutMs` (a TimeoutError), `signal` (an AbortError), or a 2xx whose body is no JSON.
 */
export async function readUserinfo(base, token, { fetchImpl = fetch, signal, timeoutMs = USERINFO_TIMEOUT_MS } = {}) {
  const url = userinfoUrl(base)
  if (!url || typeof token !== 'string' || !token) return null
  const timeout = AbortSignal.timeout(timeoutMs)
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
    redirect: 'error',
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
  })
  if (res.status < 200 || res.status > 299) {
    await res.body?.cancel().catch(() => {})
    return { status: res.status, body: null }
  }
  return { status: res.status, body: await res.json() }
}

/**
 * Userinfo read with the credential the credentials file holds for `profile` (null: the active
 * one), on that profile's site, as `meshy auth status --show-token` gives it. `auth status` never
 * renews a login, so a profile signed out, unreadable or whose token has expired resolves to null
 * (no credential, not kept): a later CLI call with it may renew it.
 */
export async function readStoredUserinfo(cli, profile, { fetchImpl, signal, timeoutMs, now = Date.now } = {}) {
  const status = await cli(['auth', 'status', '--show-token', ...(profile ? [`--profile=${profile}`] : [])], { timeoutMs: STATUS_TIMEOUT_MS, signal })
  const r = status?.ok === true ? status.result : null
  if (r?.authenticated !== true || typeof r.token !== 'string' || !r.token) return null
  if (typeof r.expires_at === 'number' && r.expires_at <= now()) return null
  return readUserinfo(r.base_url, r.token, { fetchImpl, signal, timeoutMs })
}

/**
 * What a userinfo reply says, and whether to keep it: a 2xx is an answer (its plan, or unknown
 * when it names none), kept; so are a 404 and a refused credential (401, 403), as unknown. No reply
 * (no credential to read with, or a read that failed) and any other status are unknown, not kept.
 */
function answerOf(reply) {
  const status = reply?.status
  if (Number.isInteger(status) && status >= 200 && status <= 299) return { plan: planOf(reply.body), kept: true }
  return { plan: UNKNOWN_PLAN, kept: SETTLED_UNKNOWN.has(status) }
}

/**
 * `pending`, unless `signal` stops first: then its reason. The caller stops waiting; whatever
 * `pending` does goes on for the others.
 */
function waitUnlessStopped(pending, signal) {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason)
    signal.addEventListener('abort', stop, { once: true })
    pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}

/**
 * Plans kept by key. `read(key)` resolves to that key's userinfo reply (`readUserinfo`), or null
 * with no credential to read with; it rejects when the read fails. It is shared by every caller
 * waiting for that key, so no caller's stop reaches it: `read` bounds it itself (its timeout, the
 * plugin's own lifetime). `get` serves a kept plan; else it waits for the read running for that key,
 * or starts one. With `fresh` (asked after the plan may have changed: a return from checkout) it
 * serves no kept plan and takes no read started before it: it starts its own, which callers after it
 * share. Only the latest read started for a key keeps its answer, so an earlier one that ends later
 * never puts back a plan the fresh one has replaced. `signal` stops the caller's own wait alone. A
 * null key (no known sign-in) is unknown.
 */
export function createPlans({ read, now = Date.now, ttlMs = PLAN_TTL_MS, unknownTtlMs = UNKNOWN_PLAN_TTL_MS }) {
  const kept = new Map()
  /** The latest read started per key, `{ plan }`, while it runs. */
  const reading = new Map()

  function start(key) {
    const run = {}
    reading.set(key, run)
    const latest = () => reading.get(key) === run
    run.plan = (async () => {
      let answer
      try {
        answer = answerOf(await read(key))
      } catch (err) {
        // A stop (the plugin unloaded) is passed on; a timeout (TimeoutError) or any other failure
        // is a failed read.
        if (err?.name === 'AbortError') throw err
        answer = answerOf(null)
      }
      if (latest()) {
        if (answer.kept) kept.set(key, { plan: answer.plan, at: now() })
        else kept.delete(key)
      }
      return answer.plan
    })().finally(() => {
      if (latest()) reading.delete(key)
    })
    return run.plan
  }

  async function get(key, { fresh = false, signal } = {}) {
    if (key == null) return UNKNOWN_PLAN
    const hit = kept.get(key)
    if (!fresh && hit && now() - hit.at < (hit.plan === UNKNOWN_PLAN ? unknownTtlMs : ttlMs)) return hit.plan
    signal?.throwIfAborted()
    const pending = (!fresh && reading.get(key)?.plan) || start(key)
    return signal ? waitUnlessStopped(pending, signal) : pending
  }

  /** Drop what is kept for `key`, or for every key. */
  function forget(key) {
    if (key === undefined) kept.clear()
    else kept.delete(key)
  }

  return { get, forget }
}
