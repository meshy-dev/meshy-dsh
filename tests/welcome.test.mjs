// Offline tests for when the Meshy page's welcome opens by itself (src/client/welcome-state.ts):
// once per announcement, again for a new one, never over another dialog, and without storage.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSeenStore, otherDialogOpen, shouldOffer, WELCOME_ID } from '../src/client/welcome-state.ts'

function memoryStorage() {
  const items = new Map()
  return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => { items.set(key, String(value)) } }
}

const shown = { isConnected: true, getClientRects: () => [{}] }
const page = (open = null) => ({ hidden: false, querySelector: (selector) => (open && selector.includes(open) ? {} : null) })

test('welcome: opens once, then not again after it is closed, across page loads', () => {
  const storage = memoryStorage()
  const seen = createSeenStore(() => storage)
  assert.equal(WELCOME_ID, 'welcome-1')
  assert.equal(shouldOffer({ id: WELCOME_ID, seen, node: shown, doc: page() }), true)
  seen.add(WELCOME_ID)
  assert.equal(shouldOffer({ id: WELCOME_ID, seen, node: shown, doc: page() }), false)
  // A new page load reads the same storage.
  const reloaded = createSeenStore(() => storage)
  assert.equal(shouldOffer({ id: WELCOME_ID, seen: reloaded, node: shown, doc: page() }), false)
})

test('welcome: a new announcement id opens it again, and both stay recorded', () => {
  const storage = memoryStorage()
  const seen = createSeenStore(() => storage)
  seen.add('welcome-1')
  assert.equal(shouldOffer({ id: 'welcome-2', seen, node: shown, doc: page() }), true)
  seen.add('welcome-2')
  assert.equal(shouldOffer({ id: 'welcome-2', seen, node: shown, doc: page() }), false)
  assert.deepEqual(JSON.parse(storage.getItem('meshy-dsh:announcements')), ['welcome-1', 'welcome-2'])
})

test('welcome: not over another dialog, a hidden tab, or a page not laid out', () => {
  const seen = createSeenStore(() => memoryStorage())
  // A native dialog or the host's aria-modal one.
  assert.equal(otherDialogOpen(page('dialog[open]')), true)
  assert.equal(otherDialogOpen(page('[aria-modal="true"]')), true)
  assert.equal(otherDialogOpen(page()), false)
  assert.equal(shouldOffer({ id: WELCOME_ID, seen, node: shown, doc: page('dialog[open]') }), false)
  assert.equal(shouldOffer({ id: WELCOME_ID, seen, node: shown, doc: page('[aria-modal="true"]') }), false)
  assert.equal(shouldOffer({ id: WELCOME_ID, seen, node: shown, doc: { ...page(), hidden: true } }), false)
  assert.equal(shouldOffer({ id: WELCOME_ID, seen, node: { isConnected: true, getClientRects: () => [] }, doc: page() }), false)
  assert.equal(shouldOffer({ id: WELCOME_ID, seen, node: null, doc: page() }), false)
})

test('welcome: without storage it is kept in memory for the page', () => {
  const broken = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
  const seen = createSeenStore(() => broken)
  assert.equal(seen.has(WELCOME_ID), false)
  seen.add(WELCOME_ID)
  assert.equal(seen.has(WELCOME_ID), true)
  const none = createSeenStore(() => undefined)
  none.add(WELCOME_ID)
  assert.equal(none.has(WELCOME_ID), true)
})

test('welcome: four tools (site, Blender, Unity, Unreal) with a See all link, and a Games card, in every language', async () => {
  const { en, zh } = await import('../src/client/locales.ts')
  const src = (await import('node:fs')).readFileSync(new URL('../src/client/welcome.tsx', import.meta.url), 'utf8')
  for (const lang of [en, zh]) {
    for (const key of ['welcome.try.games', 'welcome.try.games.body', 'welcome.tools.unreal', 'welcome.tools.unreal.detail', 'welcome.tools.seeAll']) assert.ok(lang[key], key)
    for (const gone of ['welcome.try.animate', 'welcome.try.animate.body', 'welcome.tools.all', 'welcome.tools.all.detail']) assert.equal(lang[gone], undefined, gone)
  }
  assert.match(src, /id: 'unreal', path: '\/integrations\/unreal-engine'/, 'Unreal links its own page (the /integrations/unreal path is a 404)')
  assert.match(src, /id: 'games', preset: 'gameProps', media: 'home-batch-models-cover-/, 'the Games card shows the game props and opens their example')
})
