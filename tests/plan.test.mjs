// Unit tests for lib/plan.js: what Meshy's OIDC userinfo (`GET /openapi/oauth/userinfo`, its `plan`
// claim) says about the plan (Free and Starter count downloads, any other plan does not), how the
// host reads it (a bearer token on the sign-in's own site, 10 seconds, no redirect), and the per-key
// cache that serves it: a known plan for minutes, an unknown answer (no plan named, a 404, or a
// refused credential) for hours, and a failed read (network, timeout, 5xx) not at all.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import {
  createPlans,
  planOf,
  PLAN_TTL_MS,
  readStoredUserinfo,
  readUserinfo,
  UNKNOWN_PLAN,
  UNKNOWN_PLAN_TTL_MS,
  USERINFO_PATH,
  USERINFO_TIMEOUT_MS,
  userinfoUrl,
} from '../lib/plan.js'

/** A userinfo reply as `readUserinfo` resolves to it. */
const info = (body) => ({ status: 200, body })
const replied = (status) => ({ status, body: null })
const offline = () => Promise.reject(new TypeError('fetch failed'))

test('plan: userinfo names the plan; Free and Starter count downloads, any other plan does not', () => {
  // The claims as Meshy sends them: `email` and `name` only where the token's scopes allow.
  assert.deepEqual(planOf({ sub: '018a210d-0000-7000-8000-000000000001', email: 'you@example.com', name: 'You', plan: 'free' }), { plan: 'free', unmetered: false })
  assert.deepEqual(planOf({ sub: '018a210d-0000-7000-8000-000000000001', plan: 'starter' }), { plan: 'starter', unmetered: false })
  assert.deepEqual(planOf({ plan: 'Starter ' }), { plan: 'starter', unmetered: false })
  for (const plan of ['pro', 'premium', 'ultra', 'studio', 'enterprise', 'maxunlimited', 'max']) {
    assert.deepEqual(planOf({ sub: 'user-1', plan }), { plan, unmetered: true }, plan)
  }
  assert.deepEqual(planOf({ plan: 'Studio' }), { plan: 'studio', unmetered: true })
  // A plan Meshy adds later is passed on as it is, its downloads not counted.
  assert.deepEqual(planOf({ plan: 'team_plus' }), { plan: 'team_plus', unmetered: true })
  // No plan named (userinfo before Meshy adds the claim): unknown, whatever else the reply says.
  assert.equal(planOf({ sub: 'user-1', email: 'you@example.com', name: 'You' }), UNKNOWN_PLAN)
  assert.equal(planOf(null), UNKNOWN_PLAN)
  assert.equal(planOf(undefined), UNKNOWN_PLAN)
  for (const plan of ['', '  ', null, 42, true, ['pro'], { name: 'pro' }]) {
    assert.equal(planOf({ sub: 'user-1', plan }), UNKNOWN_PLAN, JSON.stringify(plan))
  }
  // Only the plan decides: no other field does.
  assert.deepEqual(planOf({ plan: 'free', downloads_unmetered: true }), { plan: 'free', unmetered: false })
  assert.deepEqual(planOf({ plan: 'starter', downloads_unmetered: true }), { plan: 'starter', unmetered: false })
  assert.deepEqual(planOf({ plan: 'pro', downloads_unmetered: false }), { plan: 'pro', unmetered: true })
  assert.equal(planOf({ downloads_unmetered: true }), UNKNOWN_PLAN)
  assert.equal(planOf({ plan: '', downloads_unmetered: false }), UNKNOWN_PLAN)
})

test('plan: userinfo is asked on the sign-in\'s own site with its token as a bearer credential, for 10 seconds, following no redirect', async () => {
  assert.equal(USERINFO_PATH, '/openapi/oauth/userinfo')
  assert.equal(USERINFO_TIMEOUT_MS, 10_000)
  // The CLI's base_url, or an API origin: the global site, the China site, a test API.
  assert.equal(userinfoUrl('https://api.meshy.ai/openapi/v2'), 'https://api.meshy.ai/openapi/oauth/userinfo')
  assert.equal(userinfoUrl('https://api.meshy.cn/openapi/v2'), 'https://api.meshy.cn/openapi/oauth/userinfo')
  assert.equal(userinfoUrl('https://api.meshy.cn'), 'https://api.meshy.cn/openapi/oauth/userinfo')
  assert.equal(userinfoUrl('http://127.0.0.1:8080/openapi/v2'), 'http://127.0.0.1:8080/openapi/oauth/userinfo')
  for (const base of [null, undefined, '', 'not a url', 42]) assert.equal(userinfoUrl(base), null, String(base))

  const asked = []
  const fetchImpl = async (url, init) => {
    asked.push({ url, init })
    return Response.json({ sub: 'user-1', plan: 'pro' })
  }
  assert.deepEqual(await readUserinfo('https://api.meshy.cn/openapi/v2', 'eyJhbGci.cn.sig', { fetchImpl }), { status: 200, body: { sub: 'user-1', plan: 'pro' } })
  const [{ url, init }] = asked
  assert.equal(url, 'https://api.meshy.cn/openapi/oauth/userinfo')
  assert.equal(init.method, 'GET')
  assert.deepEqual(init.headers, { authorization: 'Bearer eyJhbGci.cn.sig', accept: 'application/json' })
  assert.equal(init.redirect, 'error')
  assert.ok(init.signal instanceof AbortSignal)
  // An API key goes the same way.
  await readUserinfo('https://api.meshy.ai', 'msy_key', { fetchImpl })
  assert.deepEqual([asked[1].url, asked[1].init.headers.authorization], ['https://api.meshy.ai/openapi/oauth/userinfo', 'Bearer msy_key'])
  // Without a token or a site, nothing is asked.
  assert.equal(await readUserinfo('https://api.meshy.ai', '', { fetchImpl }), null)
  assert.equal(await readUserinfo(null, 'msy_key', { fetchImpl }), null)
  assert.equal(asked.length, 2)

  // A reply that is not a 2xx comes back by its status alone.
  for (const status of [401, 403, 404, 500, 503]) {
    assert.deepEqual(await readUserinfo('https://api.meshy.ai', 'msy_key', { fetchImpl: async () => new Response('{"error":"invalid_token"}', { status }) }), { status, body: null })
  }
  // A 2xx that is no JSON, the network, and a redirect (which fetch refuses) reject.
  await assert.rejects(readUserinfo('https://api.meshy.ai', 'msy_key', { fetchImpl: async () => new Response('<html>', { status: 200 }) }))
  await assert.rejects(readUserinfo('https://api.meshy.ai', 'msy_key', { fetchImpl: offline }), TypeError)

  // A read that takes too long is stopped at its timeout; the caller's stop is passed on.
  const hang = (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)))
  // The timeout's own timer does not keep the process alive, so the test holds it open meanwhile.
  const alive = setInterval(() => {}, 1000)
  try {
    await assert.rejects(readUserinfo('https://api.meshy.ai', 'msy_key', { fetchImpl: hang, timeoutMs: 20 }), { name: 'TimeoutError' })
  } finally {
    clearInterval(alive)
  }
  const stop = new AbortController()
  const stopped = readUserinfo('https://api.meshy.ai', 'msy_key', { fetchImpl: hang, signal: stop.signal })
  stop.abort()
  await assert.rejects(stopped, { name: 'AbortError' })
})

test('plan: a real redirect from userinfo is refused: the read fails and is not kept, and the token goes nowhere else', async () => {
  const listen = (handle) => new Promise((resolve) => {
    const server = createServer(handle)
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
  const elsewhere = []
  const target = await listen((req, res) => {
    elsewhere.push([req.url, req.headers.authorization ?? null])
    res.setHeader('content-type', 'application/json')
    res.end('{"sub":"user-1","plan":"pro"}')
  })
  let code = 302
  const asked = []
  const origin = await listen((req, res) => {
    asked.push([req.url, req.headers.authorization])
    res.writeHead(code, { location: `http://127.0.0.1:${target.address().port}/openapi/oauth/userinfo` })
    res.end()
  })
  try {
    const base = `http://127.0.0.1:${origin.address().port}/openapi/v2`
    for (code of [301, 302, 303, 307, 308]) {
      // The global fetch, as the host reads with it.
      await assert.rejects(readUserinfo(base, 'eyJhbGci.secret.sig'), TypeError, String(code))
    }
    // A failed read: unknown, and asked again next time.
    const plans = createPlans({ read: () => readUserinfo(base, 'eyJhbGci.secret.sig') })
    assert.equal(await plans.get('me'), UNKNOWN_PLAN)
    assert.equal(await plans.get('me'), UNKNOWN_PLAN)
    assert.equal(asked.length, 7)
    assert.ok(asked.every(([url, auth]) => url === '/openapi/oauth/userinfo' && auth === 'Bearer eyJhbGci.secret.sig'))
    assert.deepEqual(elsewhere, [])
  } finally {
    for (const server of [origin, target]) {
      server.closeAllConnections()
      server.close()
    }
  }
})

test('plan: a stored profile\'s plan is read with the token and site the credentials file holds for it; none to read with is null', async () => {
  const cli = []
  const asked = []
  const fetchImpl = async (url, init) => {
    asked.push([url, init.headers.authorization])
    return Response.json({ sub: 'user-2', plan: 'studio' })
  }
  const status = (result, ok = true) => async (argv, opts) => {
    cli.push([argv, opts.timeoutMs])
    return { ok, command: 'auth.status', result }
  }
  const signedIn = { authenticated: true, kind: 'api_key', token: 'msy_print', expires_at: null, base_url: 'https://api.meshy.cn/openapi/v2' }
  assert.deepEqual(await readStoredUserinfo(status(signedIn), 'print team', { fetchImpl }), { status: 200, body: { sub: 'user-2', plan: 'studio' } })
  assert.deepEqual(cli, [[['auth', 'status', '--show-token', '--profile=print team'], 30_000]])
  assert.deepEqual(asked, [['https://api.meshy.cn/openapi/oauth/userinfo', 'Bearer msy_print']])
  // No profile: the active one.
  await readStoredUserinfo(status({ ...signedIn, base_url: 'https://api.meshy.ai/openapi/v2', token: 'eyJhbGci.a.sig', expires_at: Date.now() + 3600_000 }), null, { fetchImpl })
  assert.deepEqual(cli[1][0], ['auth', 'status', '--show-token'])
  assert.deepEqual(asked[1], ['https://api.meshy.ai/openapi/oauth/userinfo', 'Bearer eyJhbGci.a.sig'])
  // Signed out, unreadable, no token, or a token `auth status` (which never renews) shows expired.
  for (const [result, ok] of [
    [{ authenticated: false }, false],
    [null, false],
    [{ ...signedIn, token: '' }, true],
    [{ ...signedIn, kind: 'oauth', token: 'eyJhbGci.old.sig', expires_at: 1_000 }, true],
  ]) {
    assert.equal(await readStoredUserinfo(status(result, ok), 'gone', { fetchImpl, now: () => 2_000 }), null, JSON.stringify(result))
  }
  assert.equal(asked.length, 2)
})

test('plan: a plan that downloads uncounted and one that counts are read, kept per key for minutes, once at a time', async () => {
  let at = 0
  const reads = []
  const plans = createPlans({
    now: () => at,
    read: async (key) => {
      reads.push(key)
      return info({ sub: 'user-1', plan: key })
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

test('plan: one read serves everyone waiting for a key; a caller that stops ends its own wait alone, and the read goes on for the rest', async () => {
  const reads = []
  const plans = createPlans({ read: (...args) => new Promise((resolve, reject) => reads.push({ args, resolve, reject })) })
  const pro = { plan: 'pro', unmetered: true }
  // The agent's call starts the read; the viewer and another call wait for the same one.
  const agent = new AbortController()
  const stopped = plans.get('me', { signal: agent.signal })
  const viewer = plans.get('me')
  const other = new AbortController()
  const waiting = plans.get('me', { signal: other.signal })
  assert.equal(reads.length, 1)
  // No caller's stop is handed to the read: it is the reader's own.
  assert.deepEqual(reads[0].args, ['me'])
  agent.abort()
  await assert.rejects(stopped, { name: 'AbortError' })
  reads[0].resolve(info({ sub: 'user-1', plan: 'pro' }))
  assert.deepEqual([await viewer, await waiting], [pro, pro])
  // Its answer is kept as any other.
  assert.deepEqual(await plans.get('me', { signal: agent.signal }), pro)
  assert.equal(reads.length, 1)

  // A caller stopped before it asks starts no read.
  const gone = new AbortController()
  gone.abort()
  await assert.rejects(plans.get('you', { signal: gone.signal }), { name: 'AbortError' })
  assert.equal(reads.length, 1)
  // The read stopped itself (the plugin unloaded): everyone waiting is stopped, and nothing is kept.
  const first = plans.get('you')
  const second = plans.get('you', { signal: new AbortController().signal })
  reads[1].reject(new DOMException('This operation was aborted', 'AbortError'))
  await assert.rejects(first, { name: 'AbortError' })
  await assert.rejects(second, { name: 'AbortError' })
  const next = plans.get('you')
  assert.equal(reads.length, 3)
  reads[2].resolve(info({ sub: 'user-2', plan: 'free' }))
  assert.deepEqual(await next, { plan: 'free', unmetered: false })
})

test('plan: a fresh read takes no read started before it; callers after it share it, and the earlier read keeps nothing whenever it ends', async () => {
  const free = { plan: 'free', unmetered: false }
  const pro = { plan: 'pro', unmetered: true }
  const replies = []
  const plans = createPlans({ read: () => new Promise((resolve) => replies.push(resolve)) })
  // A read started before an upgrade is still running when the user comes back from checkout.
  const before = plans.get('me')
  const fresh = plans.get('me', { fresh: true })
  assert.equal(replies.length, 2)
  // A caller after the fresh read shares it.
  const after = plans.get('me')
  assert.equal(replies.length, 2)
  replies[1](info({ sub: 'user-1', plan: 'pro' }))
  assert.deepEqual([await fresh, await after], [pro, pro])
  // The earlier read ends later with the plan from before: its own caller gets it; it is not kept.
  replies[0](info({ sub: 'user-1', plan: 'free' }))
  assert.deepEqual(await before, free)
  assert.deepEqual(await plans.get('me'), pro)
  assert.equal(replies.length, 2)

  // The earlier read ends first: nothing it says is served while the fresh read runs.
  const answers = []
  const again = createPlans({ read: () => new Promise((resolve) => answers.push(resolve)) })
  const old = again.get('me')
  const recheck = again.get('me', { fresh: true })
  answers[0](info({ sub: 'user-1', plan: 'free' }))
  assert.deepEqual(await old, free)
  const meanwhile = again.get('me')
  assert.equal(answers.length, 2)
  answers[1](info({ sub: 'user-1', plan: 'pro' }))
  assert.deepEqual([await recheck, await meanwhile], [pro, pro])
  assert.deepEqual(await again.get('me'), pro)
  assert.equal(answers.length, 2)
  // An earlier read that fails after the fresh one does not drop what that one kept.
  const failing = []
  const third = createPlans({ read: () => new Promise((resolve) => failing.push(resolve)) })
  const stale = third.get('me')
  const checked = third.get('me', { fresh: true })
  failing[1](info({ sub: 'user-1', plan: 'pro' }))
  assert.deepEqual(await checked, pro)
  failing[0](replied(503))
  assert.equal(await stale, UNKNOWN_PLAN)
  assert.deepEqual(await third.get('me'), pro)
  assert.equal(failing.length, 2)
})

test('plan: no plan in the reply, a 404, or a refused credential (401, 403) is unknown and kept for hours; asked fresh, it is read again', async () => {
  for (const first of [info({ sub: 'user-1' }), info({ sub: 'user-1', plan: '' }), replied(404), replied(401), replied(403)]) {
    const label = JSON.stringify(first)
    let at = 0
    let answer = first
    let reads = 0
    const plans = createPlans({ now: () => at, read: async () => { reads++; return answer } })
    assert.equal(await plans.get('me'), UNKNOWN_PLAN, label)
    at = UNKNOWN_PLAN_TTL_MS - 1
    assert.equal(await plans.get('me'), UNKNOWN_PLAN, label)
    assert.equal(reads, 1, label)
    at = UNKNOWN_PLAN_TTL_MS
    assert.equal(await plans.get('me'), UNKNOWN_PLAN, label)
    assert.equal(reads, 2, label)
    // Kept past a known plan's minutes.
    at += PLAN_TTL_MS
    assert.equal(await plans.get('me'), UNKNOWN_PLAN, label)
    assert.equal(reads, 2, label)
    // Once Meshy sends the claim (or takes the credential), a fresh read (the recheck on return from
    // checkout) sees it at once.
    answer = info({ sub: 'user-1', plan: 'pro' })
    assert.deepEqual(await plans.get('me', { fresh: true }), { plan: 'pro', unmetered: true }, label)
    assert.equal(reads, 3, label)
  }
})

test('plan: a read that fails (network, timeout, a 5xx, no credential) is unknown and not kept; a stopped one is passed on', async () => {
  const timedOut = () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError') }
  for (const [label, read] of [
    ['network', offline],
    ['timeout', async () => timedOut()],
    ['500', async () => replied(500)],
    ['502', async () => replied(502)],
    ['503', async () => replied(503)],
    ['429', async () => replied(429)],
    ['no credential', async () => null],
    ['spawn failed', async () => { throw new Error('spawn failed') }],
  ]) {
    let reads = 0
    const plans = createPlans({ read: async () => { reads++; return read() } })
    assert.equal(await plans.get('me'), UNKNOWN_PLAN, label)
    assert.equal(await plans.get('me'), UNKNOWN_PLAN, label)
    assert.equal(reads, 2, label)
  }
  const stopped = createPlans({ read: async () => { throw Object.assign(new Error('Operation aborted'), { name: 'AbortError' }) } })
  await assert.rejects(stopped.get('me'), { name: 'AbortError' })
  // A failed read drops a plan kept before, so a stale one is not served after it.
  let answer = async () => info({ sub: 'user-1', plan: 'starter' })
  const kept = createPlans({ read: async () => answer() })
  assert.deepEqual(await kept.get('me'), { plan: 'starter', unmetered: false })
  answer = async () => replied(500)
  assert.equal(await kept.get('me', { fresh: true }), UNKNOWN_PLAN)
  answer = async () => info({ sub: 'user-1', plan: 'pro' })
  assert.deepEqual(await kept.get('me'), { plan: 'pro', unmetered: true })
})
