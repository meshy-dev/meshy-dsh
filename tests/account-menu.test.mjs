// Offline tests for the Meshy page's avatar menu (src/client/account-menu.ts): its rows in order,
// and its links on the account's own site.
import test from 'node:test'
import assert from 'node:assert/strict'
import { menuLinks, MENU_ITEMS } from '../src/client/account-menu.ts'
import { SITES } from '../src/client/sites.ts'

test('avatar menu: My profile, plugin info, the GitHub star, then About us; no Get credits (the credits pill has it)', () => {
  assert.deepEqual([...MENU_ITEMS], ['profile', 'plugin', 'star', 'about'])
})

test('avatar menu: My profile and About us on the global site', () => {
  assert.deepEqual(menuLinks('global'), {
    profile: 'https://www.meshy.ai/settings/profile',
    about: 'https://www.meshy.ai',
  })
})

test('avatar menu: My profile and About us on the China site', () => {
  assert.deepEqual(menuLinks('cn'), {
    profile: 'https://meshy.cn/settings/profile',
    about: 'https://meshy.cn',
  })
})

test('avatar menu: every link stays on its own site', () => {
  for (const site of Object.keys(SITES)) {
    for (const href of Object.values(menuLinks(site))) assert.ok(href.startsWith(SITES[site].web), `${site}: ${href}`)
  }
})
