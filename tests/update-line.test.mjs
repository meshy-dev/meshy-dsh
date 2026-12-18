// The one-line update notice above the Meshy page's bar: when it shows, closing a version's notice, and its place.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { hideUpdate, readHiddenUpdate, updateToShow, UPDATE_HIDDEN_KEY } from '../src/client/update-line.ts'
import { en, zh } from '../src/client/locales.ts'

const memory = () => {
  const items = new Map()
  return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, String(v)), items }
}

test('update line: shows a newer version, not when there is none, and not once its notice was closed', () => {
  assert.equal(updateToShow('0.6.1', null), '0.6.1')
  assert.equal(updateToShow(null, null), null)
  assert.equal(updateToShow(undefined, null), null)
  assert.equal(updateToShow('', null), null)
  assert.equal(updateToShow('0.6.1', '0.6.1'), null, 'closed for this version')
  assert.equal(updateToShow('0.6.2', '0.6.1'), '0.6.2', 'a later version shows again')
})

test('update line: a closed version is kept in local storage; storage that fails keeps it closed for the page only', () => {
  const store = memory()
  assert.equal(readHiddenUpdate(store), null)
  hideUpdate(store, '0.6.1')
  assert.equal(store.items.get(UPDATE_HIDDEN_KEY), '0.6.1')
  assert.equal(readHiddenUpdate(store), '0.6.1')
  const broken = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
  assert.equal(readHiddenUpdate(broken), null)
  assert.doesNotThrow(() => hideUpdate(broken, '0.6.1'))
  assert.equal(readHiddenUpdate(undefined), null)
})

test("update line: laid over the bar's own space above it, and the bar pinned at the top, so the page does not move", () => {
  const css = readFileSync(new URL('../src/client/common.tsx', import.meta.url), 'utf8')
  const rule = (selector) => css.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{([^}]*)\\}'))?.[1] ?? ''
  const bar = rule('.meshy-bar')
  assert.match(bar, /position:sticky;top:0/, 'the bar stays at the top as the page scrolls')
  assert.match(bar, /margin:0 0 -24px/)
  const room = Number(bar.match(/padding-top:(\d+)px/)[1])
  assert.equal(room, 48, 'the 48px above the bar is its own, so it is pinned with it')
  assert.match(rule('.meshy-page-inner'), /padding:0 32px 48px/, 'the page adds no space of its own above the bar')
  const line = rule('.meshy-update-line')
  assert.match(line, /position:absolute/)
  const top = Number(line.match(/top:(\d+)px/)[1]), height = Number(line.match(/height:(\d+)px/)[1])
  assert.ok(top + height <= room, `${top}+${height} sits inside those ${room}px`)
  // Under it the page's own colour, the hairline only once the page has scrolled; the layers over the page sit higher.
  assert.match(rule('.meshy-bar::before'), /background:var\(--dsw-alias-bg-base\)/)
  assert.match(rule('.meshy-bar::after'), /opacity:0/)
  assert.match(rule('.meshy-bar[data-scrolled]::after'), /opacity:1/)
  const z = Number(bar.match(/z-index:(\d+)/)[1])
  assert.ok(z < Number(rule('.meshy-video-layer').match(/z-index:(\d+)/)[1]), 'a work opened large covers the bar')
  for (const key of ['update.title', 'update.action', 'update.hint', 'update.hide']) assert.ok(en[key] && zh[key], key)
})
