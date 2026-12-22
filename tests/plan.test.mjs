// Unit tests for lib/plan.js: what Meshy's account endpoint (`meshy api GET /v2/me`) says about the
// plan (Free and Starter count downloads, any other plan does not), and the per-key cache that serves
// it: a known plan for minutes, an unknown answer (no such endpoint yet, or no plan named) for hours,
// and a failed read not at all.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPlans, planOf, PLAN_ARGS, PLAN_TTL_MS, UNKNOWN_PLAN, UNKNOWN_PLAN_TTL_MS } from '../lib/plan.js'

/** `meshy api GET /v2/me` as CLI 1.2.0 prints it: the reply's body under `result.body`. */
const me = (body) => ({ ok: true, command: 'api', result: { http_status: 200, method: 'GET', path: '/v2/me', body } })
const missing = { ok: false, command: 'api', result: null, error: { code: 'not_found', http_status: 404, message: 'GET /v2/me returned 404: Not Found' } }
const offline = { ok: false, command: 'api', result: null, error: { code: 'network', message: 'the API could not be reached' } }

test('plan: the account endpoint names the plan; Free and Starter count downloads, any other plan does not', () => {
  assert.deepEqual(PLAN_ARGS, ['api', 'GET', '/v2/me'])
  // The reply as Meshy sends it: `email` only where the credential may read it.
  assert.deepEqual(planOf({ id: '018a210d-0000-7000-8000-000000000001', email: 'you@example.com', plan: 'free' }), { plan: 'free', unmetered: false })
  assert.deepEqual(planOf({ id: '018a210d-0000-7000-8000-000000000001', plan: 'starter' }), { plan: 'starter', unmetered: false })
  assert.deepEqual(planOf({ plan: 'Starter ' }), { plan: 'starter', unmetered: false })
  for (const plan of ['pro', 'premium', 'ultra', 'studio', 'enterprise', 'maxunlimited', 'max']) {
    assert.deepEqual(planOf({ id: 'user-1', plan }), { plan, unmetered: true }, plan)
  }
  assert.deepEqual(planOf({ plan: 'Studio' }), { plan: 'studio', unmetered: true })
  // A plan Meshy adds later is passed on as it is, its downloads not counted.
  assert.deepEqual(planOf({ plan: 'team_plus' }), { plan: 'team_plus', unmetered: true })
  // No plan named: unknown, whatever else the reply says.
  assert.equal(planOf({ id: 'user-1', email: 'you@example.com' }), UNKNOWN_PLAN)
  assert.equal(planOf(null), UNKNOWN_PLAN)
  assert.equal(planOf(undefined), UNKNOWN_PLAN)
  for (const plan of ['', '  ', null, 42, true, ['pro'], { name: 'pro' }]) {
    assert.equal(planOf({ id: 'user-1', plan }), UNKNOWN_PLAN, JSON.stringify(plan))
  }
  // The field an earlier draft of the endpoint had decides nothing: only the plan does.
  assert.deepEqual(planOf({ plan: 'free', downloads_unmetered: true }), { plan: 'free', unmetered: false })
  assert.deepEqual(planOf({ plan: 'starter', downloads_unmetered: true }), { plan: 'starter', unmetered: false })
  assert.deepEqual(planOf({ plan: 'pro', downloads_unmetered: false }), { plan: 'pro', unmetered: true })
  assert.equal(planOf({ downloads_unmetered: true }), UNKNOWN_PLAN)
  assert.equal(planOf({ plan: '', downloads_unmetered: false }), UNKNOWN_PLAN)
})

test('plan: a plan that downloads uncounted and one that counts are read, kept per key for minutes, once at a time', async () => {
  let at = 0
  const reads = []
  const plans = createPlans({
    now: () => at,
    read: async (key) => {
      reads.push(key)
      return me({ id: 'user-1', plan: key })
    },
  })
  const [a, b] = await Promise.all([plans.get('pro'), plans.get('pro')])
  assert.deepEqual([a, b], [{ plan: 'pro', unmetered: true }, { plan: 'pro', unmetered: true }])
  assert.deepEqual(await plans.get('free'), { plan: 'free', unmetered: false })
  assert.deepEqual(reads, ['pro', 'free'])
  at = PLAN_TTL_MS - 1
  await plans.get('pro')
  assert.equal(reads.length, 2)
  at += PLAN_TTL_MS
  await plans.get('free')
  assert.deepEqual(reads, ['pro', 'free', 'free'])
  plans.forget('free')
  await plans.get('free')
  assert.equal(reads.length, 4)
  assert.equal(await plans.get(null), UNKNOWN_PLAN)
  assert.equal(reads.length, 4)
})

test('plan: without the endpoint (404) or a plan in its reply the plan is unknown and kept for hours; asked fresh, it is read again', async () => {
  let at = 0
  let answer = missing
  let reads = 0
  const plans = createPlans({ now: () => at, read: async () => { reads++; return answer } })
  assert.equal(await plans.get('me'), UNKNOWN_PLAN)
  at = UNKNOWN_PLAN_TTL_MS - 1
  assert.equal(await plans.get('me'), UNKNOWN_PLAN)
  assert.equal(reads, 1)
  at = UNKNOWN_PLAN_TTL_MS
  assert.equal(await plans.get('me'), UNKNOWN_PLAN)
  assert.equal(reads, 2)
  // A reply without a plan, or with an empty one, is kept the same way.
  answer = me({ id: 'user-1' })
  assert.equal(await plans.get('me', { fresh: true }), UNKNOWN_PLAN)
  assert.equal(await plans.get('me'), UNKNOWN_PLAN)
  assert.equal(reads, 3)
  answer = me({ id: 'user-1', plan: '' })
  assert.equal(await plans.get('me', { fresh: true }), UNKNOWN_PLAN)
  at += PLAN_TTL_MS
  assert.equal(await plans.get('me'), UNKNOWN_PLAN)
  assert.equal(reads, 4)
  // Once Meshy has the endpoint, a fresh read (the recheck on return from checkout) sees it at once.
  answer = me({ id: 'user-1', plan: 'pro' })
  assert.deepEqual(await plans.get('me', { fresh: true }), { plan: 'pro', unmetered: true })
  assert.equal(reads, 5)
})

test('plan: a read that fails is unknown and not kept; a stopped one is passed on', async () => {
  let reads = 0
  const plans = createPlans({ read: async () => { reads++; return offline } })
  assert.equal(await plans.get('me'), UNKNOWN_PLAN)
  assert.equal(await plans.get('me'), UNKNOWN_PLAN)
  assert.equal(reads, 2)
  const thrown = createPlans({ read: async () => { throw new Error('spawn failed') } })
  assert.equal(await thrown.get('me'), UNKNOWN_PLAN)
  const stopped = createPlans({ read: async () => { throw Object.assign(new Error('Operation aborted'), { name: 'AbortError' }) } })
  await assert.rejects(stopped.get('me'), { name: 'AbortError' })
  // A failed read drops a plan kept before, so a stale one is not served after it.
  let answer = me({ id: 'user-1', plan: 'starter' })
  const kept = createPlans({ read: async () => answer })
  assert.deepEqual(await kept.get('me'), { plan: 'starter', unmetered: false })
  answer = offline
  assert.equal(await kept.get('me', { fresh: true }), UNKNOWN_PLAN)
  answer = me({ id: 'user-1', plan: 'pro' })
  assert.deepEqual(await kept.get('me'), { plan: 'pro', unmetered: true })
})
