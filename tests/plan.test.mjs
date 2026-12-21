// Unit tests for lib/plan.js: what a `balance get` result says about the plan, and the per-key
// cache that serves it, keeps balance reads made elsewhere, and never keeps a failed read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPlans, planOf, PLAN_TTL_MS, UNKNOWN_PLAN } from '../lib/plan.js'

const balance = (result) => ({ ok: true, result: { balance: 100, ...result } })

test('plan: a balance result names the plan and whether its downloads are counted, or says nothing', () => {
  assert.deepEqual(planOf({ plan: 'pro', downloads_unmetered: true }), { plan: 'pro', unmetered: true })
  assert.deepEqual(planOf({ plan: 'Starter ', downloads_unmetered: false }), { plan: 'starter', unmetered: false })
  // A plan Meshy adds later is passed on as it is.
  assert.deepEqual(planOf({ plan: 'team_plus', downloads_unmetered: true }), { plan: 'team_plus', unmetered: true })
  // An API key, or a Meshy API that does not send them yet.
  assert.equal(planOf({ balance: 100 }), UNKNOWN_PLAN)
  assert.equal(planOf(null), UNKNOWN_PLAN)
  assert.deepEqual(planOf({ plan: '', downloads_unmetered: 'yes' }), UNKNOWN_PLAN)
  assert.deepEqual(planOf({ downloads_unmetered: false }), { plan: null, unmetered: false })
})

test('plan: kept per key for a few minutes, read once at a time, and read again when asked fresh', async () => {
  let at = 0
  const reads = []
  const plans = createPlans({
    now: () => at,
    read: async (key) => {
      reads.push(key)
      return balance({ plan: key, downloads_unmetered: key !== 'free' })
    },
  })
  const [a, b] = await Promise.all([plans.get('pro'), plans.get('pro')])
  assert.deepEqual([a, b], [{ plan: 'pro', unmetered: true }, { plan: 'pro', unmetered: true }])
  assert.deepEqual(await plans.get('free'), { plan: 'free', unmetered: false })
  assert.deepEqual(reads, ['pro', 'free'])
  at = PLAN_TTL_MS - 1
  await plans.get('pro')
  assert.equal(reads.length, 2)
  await plans.get('pro', { fresh: true })
  assert.equal(reads.length, 3)
  at += PLAN_TTL_MS
  await plans.get('free')
  assert.deepEqual(reads, ['pro', 'free', 'pro', 'free'])
  plans.forget('free')
  await plans.get('free')
  assert.equal(reads.length, 5)
})

test('plan: a balance read made elsewhere is kept; no sign-in or a failed read is unknown and not kept', async () => {
  const reads = []
  let answer = { ok: false, error: { code: 'network' } }
  const plans = createPlans({ read: async (key) => { reads.push(key); return answer } })
  assert.deepEqual(plans.note('me', balance({ plan: 'starter', downloads_unmetered: false })), { plan: 'starter', unmetered: false })
  assert.deepEqual(await plans.get('me'), { plan: 'starter', unmetered: false })
  assert.equal(await plans.get(null), UNKNOWN_PLAN)
  assert.deepEqual(reads, [])
  assert.equal(await plans.get('other'), UNKNOWN_PLAN)
  answer = balance({ plan: 'max_unlimited', downloads_unmetered: true })
  assert.deepEqual(await plans.get('other'), { plan: 'max_unlimited', unmetered: true })
  assert.deepEqual(reads, ['other', 'other'])
  // A read that throws is unknown too; a stopped one is passed on.
  const thrown = createPlans({ read: async () => { throw new Error('spawn failed') } })
  assert.equal(await thrown.get('me'), UNKNOWN_PLAN)
  const stopped = createPlans({ read: async () => { throw Object.assign(new Error('Operation aborted'), { name: 'AbortError' }) } })
  await assert.rejects(stopped.get('me'), { name: 'AbortError' })
  // A failed read drops what was kept, so a stale plan is not served after it.
  plans.note('me', { ok: false })
  answer = balance({})
  assert.equal(await plans.get('me'), UNKNOWN_PLAN)
})
