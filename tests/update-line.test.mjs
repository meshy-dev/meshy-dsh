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

test('update line: laid over the space above the bar, so the page does not move; its copy is in both languages', () => {
  const css = readFileSync(new URL('../src/client/common.tsx', import.meta.url), 'utf8')
  const rule = (selector) => css.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{([^}]*)\\}'))?.[1] ?? ''
  assert.match(rule('.meshy-bar'), /position:relative/)
  const line = rule('.meshy-update-line')
  assert.match(line, /position:absolute/)
  assert.match(line, /bottom:100%/)
  // 24px tall and 12px off the bar: inside the 48px above it (the page's 40px top padding and the bar's 8px margin).
  const height = Number(line.match(/height:(\d+)px/)[1]), gap = Number(line.match(/margin-bottom:(\d+)px/)[1])
  assert.ok(height + gap <= 48 - 8, `${height}+${gap} fits above the bar with room to spare`)
  assert.match(rule('.meshy-page-inner'), /padding:40px/)
  assert.match(rule('.meshy-bar'), /margin:8px 0/)
  for (const key of ['update.title', 'update.action', 'update.hint', 'update.hide']) assert.ok(en[key] && zh[key], key)
})
