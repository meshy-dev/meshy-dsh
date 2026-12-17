// Run the shipped browser factory against the host routes. The HTTP bridge, job
// registry, rendering hooks and update wait are stand-ins. No account or model call.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { runInNewContext } from 'node:vm'
import { createHostRuntime } from '../lib/index.js'
import { withSchema } from './fixtures/schema.mjs'

async function until(condition, message, timeout = 1500) {
  const end = Date.now() + timeout
  while (!condition() && Date.now() < end) await wait(5)
  assert.ok(condition(), message)
}

async function fixture(t, withJobs = true, onChanges) {
  const cwd = mkdtempSync(join(tmpdir(), 'meshy-stream-'))
  writeFileSync(join(cwd, 'model.glb'), 'glTF')
  const agent = { session: { header: { id: 's', cwd } } }
  const runs = []
  const jobs = []
  const host = createHostRuntime({
    sessions: { get: id => ({ header: { id, cwd } }) },
    jobs: { start(spec) {
      const id = 'job-' + jobs.length
      jobs.push(spec.run({ id }))
      return id
    } },
  }, { cliImpl: withSchema((args, opts) => {
    if (args[1] !== 'stream') return { ok: false }
    return new Promise((resolve, reject) => {
      runs.push({ resolve, reject, opts })
      opts.signal?.addEventListener('abort', () => reject(opts.signal.reason))
    })
  }) })
  host.service.ui.openModel('s', { file: 'history.glb' })
  const routes = new Map(host.routes.map(([path, , handle]) => [path, handle]))
  routes.set('/api/meshy.update', () => Response.json({}))
  const requests = new Set(), paths = []
  let checked = false
  let failNext = false
  let draining = false
  const server = createServer(async (req, res) => {
    if (draining) return res.writeHead(503).end()
    if (failNext && req.url.includes('changes=')) {
      failNext = false
      return res.writeHead(503).end()
    }
    requests.add(req)
    const abort = new AbortController()
    res.on('close', () => { if (!res.writableEnded) abort.abort() })
    try {
      const url = new URL(req.url, 'http://host')
      const response = await routes.get(url.pathname)(new Request(url, { signal: abort.signal }))
      res.writeHead(response.status, Object.fromEntries(response.headers))
      for await (const chunk of response.body) res.write(chunk)
      res.end()
    } finally {
      requests.delete(req)
    }
  })
  server.listen(0, '::1')
  await once(server, 'listening')
  const request = async (url, init) => {
    paths.push(url)
    const response = await fetch('http://[::1]:' + server.address().port + '/' + url, init)
    if (url.includes('changes=') && response.ok) {
      checked = true
      if (onChanges) return { status: response.status, json: async () => onChanges(await response.json(), init.signal) }
    }
    return response
  }
  const streams = []
  class Source {
    abort = new AbortController()
    constructor(url) {
      streams.push(this)
      void request(url, { signal: this.abort.signal }).catch(() => {})
    }
    close() { this.abort.abort() }
  }
  let session = 's'
  const followers = new Set()
  let notify, rows = []
  const opened = [], cleanups = [], views = {}
  const effect = fn => cleanups.push(fn())
  const ctx = {
    effect, locale: { register() {}, bind: () => key => key },
    slots: { inject: (_, register) => register(), register(spec, view) { views[spec.name] = view } },
    sidebarRightTabs: { register() {} }, documentPreviews: { register() {} },
    remote: { workspaceFiles: {} },
    sidebarRight: {
      mounted: { getSnapshot: () => session, subscribe(fn) { followers.add(fn); return () => followers.delete(fn) } },
      openTab: (_, opts) => opened.push(opts.params?.target),
    },
    jobs: withJobs ? {
      watchRows: () => () => {},
      state: { getSnapshot: () => ({ rows: { s: rows } }), subscribe(fn) { notify = fn; return () => { notify = null } } },
    } : undefined,
    inject(deps, fn) { if (deps.every(d => d === 'remote.workspaceFiles' || this[d])) fn(this) },
  }
  const snapshots = []
  const hooks = {
    useEffect: effect, useSyncExternalStore: (_, get) => { snapshots.push(get); return get() }, useRef: current => ({ current }),
    useState: value => [typeof value === 'function' ? value() : value, () => {}],
    useMemo: fn => fn(), useCallback: fn => fn, jsx() {}, jsxs() {},
  }
  const dispose = () => { for (const fn of cleanups.splice(0).reverse()) if (typeof fn === 'function') fn() }
  t.after(() => {
    dispose()
    for (const stream of streams) stream.close()
    server.close()
    server.closeAllConnections()
    rmSync(cwd, { recursive: true, force: true })
  })
  runInNewContext(readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load: ({ factory }) => factory(() => hooks).apply(ctx) } },
    fetch: request, EventSource: Source, AbortController, AbortSignal, URLSearchParams,
    setTimeout: (fn, ms) => setTimeout(fn, ms / 50), clearTimeout,
    setInterval: (fn, ms) => setInterval(fn, ms / 50), clearInterval,
  })
  await until(() => checked || (streams.length && requests.size), 'initial check')
  return {
    host, streams, opened, jobs, runs, dispose, agent, views, paths, snapshots,
    failCheck() { failNext = true },
    switchTo(id) { session = id; for (const fn of followers) fn() },
    async start(skipRunning = false) {
      const result = await host.tools[0].execute({ args: ['tasks', 'stream', '0190aaaa-bbbb-cccc-dddd-eeeeeeeeeeee'] }, { agent })
      rows = [...rows, { id: result.jobId, kind: 'meshy', status: 'running' }]
      if (!skipRunning) notify?.()
      const row = rows.at(-1)
      jobs.at(-1).done.then(result => {
        rows = rows.map(r => r === row ? { ...r, status: result.status } : r)
        notify?.()
      })
    },
    resume() { draining = false },
    async drain() {
      draining = true
      await until(() => !requests.size, 'accepted requests must finish: ' + [...requests].map(r => r.url), 200)
    },
  }
}

test('an idle restored session drains even with retained Studio, card and preview views', async t => {
  const f = await fixture(t)
  const props = { t: key => key, sessionId: 's' }
  f.views['sidebar.right.pane.tab.title'](props)
  f.views['sidebar.right.pane.tab'](props)
  f.views['tool.call.toolview']({ ...props, phase: 'result', toolName: 'meshy', block: { kind: 'result', content: [] } })
  f.views['sidebar.right.tab.document']({ ...props, content: {}, resourceAddress: 'dsh-resource://file/session/s/model.fbx' })
  await wait(80)
  await f.drain()
  assert.equal(f.streams.length, 0)
  assert.equal(f.opened.length, 0)
  assert.equal(f.paths.some(url => url.includes('meshy.events')), false)
})

test('fast previews and Cordis notifications survive idle and a missed check without jobs support', async t => {
  const f = await fixture(t, false)
  await f.host.tools[2].execute({ file: 'model.glb' }, { agent: f.agent })
  f.host.service.ui.openModel('s', { file: 'second.glb' })
  f.host.service.ui.openTasks('another')
  f.host.events.emit({ type: 'open', workspace: f.agent.session.header.cwd, sessionId: 'another', target: { file: 'other.glb' } })
  await until(() => f.opened.length === 2, 'both opens arrive')
  assert.deepEqual(f.opened.map(o => o.file), ['model.glb', 'second.glb'])
  assert.equal(f.streams.length, 0)
  writeFileSync(join(f.agent.session.header.cwd, 'asset.glb'), 'glTF')
  await f.host.service.models.announce(f.agent.session.header.cwd, 'asset.glb')
  await until(() => f.paths.some(url => url.endsWith('tasks?session=s')), 'workspace announcement refreshes assets')
  await f.start()
  f.failCheck()
  f.host.service.ui.openModel('s', { file: 'last.glb' })
  f.runs[0].reject(Error('failed'))
  await until(() => f.opened.length === 3, 'last event delivered after recovery')
  await f.drain()
})

test('a fast task opens Studio without mounted cards, even if the roster skips running', async t => {
  const f = await fixture(t)
  await f.start(true)
  const task = { id: '0190aaaa-bbbb-cccc-dddd-eeeeeeeeeeee', type: 'image-to-3d', status: 'SUCCEEDED', progress: 100 }
  f.runs[0].resolve({ ok: true, result: { task } })
  await f.jobs[0].done
  await until(() => f.opened.some(o => o?.taskId === task.id), 'late discovery of a completed task')
  await wait(150)
  assert.equal(f.opened.length, 1)
  assert.equal(f.streams.length, 0)
  await f.drain()
})

test('parallel jobs, progress, final files and cancellation never hold the update wait', async t => {
  const f = await fixture(t)
  const props = { t: key => key, sessionId: 's' }
  f.views['sidebar.right.pane.tab.title'](props)
  f.views['tool.call.toolview']({ ...props, phase: 'start', toolName: 'meshy', block: {} })
  await f.start()
  await f.start()
  const id = '0190aaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
  const task = { id, type: 'image-to-3d', status: 'IN_PROGRESS', progress: 45 }
  f.runs[0].opts.onEvent({ result: { task } })
  await until(() => f.opened.some(o => o?.taskId === id), 'auto-open for the first task')
  assert.equal(f.snapshots.filter(get => get()?.tasks?.some(row => row.progress === 45)).length, 2)
  await f.drain()
  f.resume()
  writeFileSync(join(f.agent.session.header.cwd, 'saved.glb'), 'glTF')
  f.runs[0].resolve({ ok: true, result: {
    task: { ...task, status: 'SUCCEEDED', progress: 100 },
    downloads: { state: 'completed', files: [{ key: 'model.glb', path: join(f.agent.session.header.cwd, 'saved.glb'), status: 'written' }] },
  } })
  await f.jobs[0].done
  await until(() => f.opened.some(o => o?.file === 'saved.glb'), 'auto-preview saved model')
  await until(() => f.snapshots.some(get => get()?.models?.some(model => model.file === 'saved.glb')), 'refresh assets')
  f.jobs[1].cancel()
  await f.jobs[1].done
  assert.equal(f.streams.length, 0)
  await f.drain()
})

test('switch and unload stop checks while work continues, and never replay old opens', async t => {
  const f = await fixture(t)
  await f.start()
  f.switchTo('other')
  await wait(70)
  f.host.service.ui.openTasks('s')
  const count = f.paths.length
  await wait(150)
  assert.ok(f.paths.slice(count).every(url => url.includes('session=other')))
  f.switchTo('s')
  await wait(150)
  assert.equal(f.opened.length, 0)
  f.dispose()
  await f.drain()
  f.resume()
  const final = f.paths.length
  await wait(150)
  assert.equal(f.paths.length, final)
  assert.equal(f.streams.length, 0)
  f.jobs[0].cancel()
  await f.jobs[0].done
})

test('a watched task outside the journal finishes away from the chat despite a late progress response', async t => {
  const late = Promise.withResolvers()
  let signal
  const f = await fixture(t, true, async (data, requestSignal) => {
    if (!signal && data.events.some(e => e.progress === 70)) {
      signal = requestSignal
      await late.promise
    }
    return data
  })
  t.after(() => late.resolve())
  f.views['sidebar.right.pane.tab.title']({ sessionId: 's', t: key => key })
  const task = { id: '0190aaaa-bbbb-cccc-dddd-eeeeeeeeeeee', type: 'image-to-3d', status: 'IN_PROGRESS', progress: 45 }
  const row = () => f.snapshots.find(get => get()?.tasks)().tasks.find(r => r.taskId === task.id)
  await f.start()
  f.runs[0].opts.onEvent({ result: { task } })
  await until(() => row()?.progress === 45, 'live progress')
  assert.equal(row().journal, undefined)
  f.runs[0].opts.onEvent({ result: { task: { ...task, progress: 70 } } })
  await until(() => signal, 'progress response in flight')
  f.switchTo('other')
  assert.ok(signal.aborted)
  writeFileSync(join(f.agent.session.header.cwd, 'saved.glb'), 'glTF')
  f.runs[0].resolve({ ok: true, result: {
    task: { ...task, status: 'SUCCEEDED', progress: 100 },
    downloads: { state: 'completed', files: [{ key: 'model.glb', path: join(f.agent.session.header.cwd, 'saved.glb'), status: 'written' }] },
  } })
  await f.jobs[0].done
  f.switchTo('s')
  await until(() => row()?.status === 'SUCCEEDED', 'missed completion replaces 45%')
  late.resolve()
  await until(() => f.snapshots.some(get => get()?.models?.some(m => m.file === 'saved.glb')), 'saved file visible')
  await wait(120)
  assert.equal(row().progress, 100)
  assert.equal(row().localFile, 'saved.glb')
  assert.equal(f.opened.length, 1)
  await f.drain()
})

test('catch-up retries a missing cursor in its own chat and leaves the first live auto-open available', async t => {
  let missedReads = 0
  const f = await fixture(t, false, data => {
    if (data.events.some(e => e.taskId === 'missed') && ++missedReads === 1) return { events: [] }
    return data
  })
  f.views['sidebar.right.pane.tab.title']({ sessionId: 's', t: key => key })
  await until(() => f.snapshots.some(get => get()?.loaded), 'first snapshot')
  f.switchTo('other')
  const emit = (sessionId, taskId) => f.host.events.emit({
    type: 'task', sessionId, workspace: f.agent.session.header.cwd, taskId, status: 'SUCCEEDED', progress: 100,
  })
  emit('s', 'missed')
  f.host.service.ui.openTasks('s')
  f.switchTo(null)
  emit('other', 'foreign')
  f.switchTo('s')
  const tasks = () => f.snapshots.find(get => get()?.tasks)().tasks
  await until(() => tasks().some(r => r.taskId === 'missed'), 'recovered the first task')
  assert.equal(missedReads, 2)
  assert.equal(tasks().length, 1)
  assert.equal(f.opened.length, 0)
  emit('s', 'live')
  await until(() => f.opened.length === 1, 'live auto-open')
  assert.equal(f.opened[0].taskId, 'live')
})

test('a cursor gap discards unverified progress without replaying opens', async t => {
  const f = await fixture(t, false)
  f.views['sidebar.right.pane.tab.title']({ sessionId: 's', t: key => key })
  const tasks = () => f.snapshots.find(get => get()?.tasks)().tasks
  f.host.events.emit({ type: 'task', sessionId: 's', taskId: 'lost', status: 'IN_PROGRESS', progress: 45 })
  await until(() => tasks().some(r => r.progress === 45), 'live progress')
  f.switchTo('other')
  f.host.events.emit({ type: 'task', sessionId: 's', taskId: 'lost', status: 'SUCCEEDED', progress: 100 })
  for (let i = 0; i < 260; i++) f.host.service.ui.openTasks('s')
  f.switchTo('s')
  await until(() => !tasks().some(r => r.progress === 45), 'expired progress cleared')
  assert.equal(f.opened.length, 1)
  f.host.service.ui.openModel('s', { file: 'new.glb' })
  await until(() => f.opened.length === 2, 'new cursor works')
  assert.equal(f.opened[1].file, 'new.glb')
  assert.equal(tasks().some(r => r.progress === 45), false)
})

test('cursor reads filter routes, signal gaps and count overlapping inline calls', { timeout: 5000 }, async t => {
  const f = await fixture(t, false)
  const route = f.host.routes.find(([path]) => path === '/api/meshy.tasks')[2]
  const read = async (after = '') => (await route(new Request('http://host/api/meshy.tasks?session=s&changes=' + after))).json()
  const { cursor } = await read()
  const calls = ['a', 'b'].map(callId => f.host.service.run({
    agent: f.agent, callId, args: ['tasks', 'stream', '0190aaaa-bbbb-cccc-dddd-eeeeeeeeeeee'],
  }))
  t.after(() => {
    for (const run of f.runs) run.resolve({ ok: true })
  })
  await until(() => f.runs.length === 2, 'inline calls started')
  assert.equal((await read(cursor)).active, true)
  // The title lookups can finish in either order, so either call can reach the CLI first.
  f.runs[0].resolve({ ok: true })
  await Promise.race(calls)
  assert.equal((await read(cursor)).active, true)
  f.runs[1].resolve({ ok: true })
  await Promise.all(calls)
  await f.host.service.models.announce(f.agent.session.header.cwd, 'model.glb')
  const batch = await read(cursor)
  assert.equal(batch.active, false)
  assert.equal(batch.events.length, 1)
  assert.equal(batch.events[0].type, 'model')
  assert.equal(JSON.stringify(batch).includes(f.agent.session.header.cwd), false)
  for (let i = 0; i < 300; i++) f.host.service.ui.openTasks('another')
  const gap = await read(cursor)
  assert.equal(gap.reset, true)
  assert.deepEqual(gap.events, [])
})
