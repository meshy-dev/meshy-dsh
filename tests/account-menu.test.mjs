// Offline tests for the Meshy page's avatar menu (src/client/account-menu.ts): its rows in order,
// and its links on the account's own site.
import test from 'node:test'
import assert from 'node:assert/strict'
import { linkSite, menuLinks, MENU_ITEMS } from '../src/client/account-menu.ts'
import { SITES } from '../src/client/sites.ts'

test('avatar menu: My profile, plugin info, the GitHub star, then About us; no Get credits (the credits pill has it)', () => {
  assert.deepEqual([...MENU_ITEMS], ['profile', 'plugin', 'star', 'about'])
})

test('avatar menu: My profile and About us on the global site', () => {
  assert.deepEqual(menuLinks('global'), {
    profile: 'https://www.meshy.ai/settings/profile?utm_source=dsh',
    about: 'https://www.meshy.ai/?utm_source=dsh',
  })
})

test('avatar menu: My profile and About us on the China site', () => {
  assert.deepEqual(menuLinks('cn'), {
    profile: 'https://meshy.cn/settings/profile?utm_source=dsh',
    about: 'https://meshy.cn/?utm_source=dsh',
  })
})

test('avatar menu: every link stays on its own site', () => {
  for (const site of Object.keys(SITES)) {
    for (const href of Object.values(menuLinks(site))) assert.ok(href.startsWith(SITES[site].web), `${site}: ${href}`)
  }
})

test("links go to the account's site once signed in, even when the time zone suggests the other one", () => {
  assert.equal(linkSite({ authenticated: true, region: 'global' }, 'cn'), 'global')
  assert.equal(linkSite({ authenticated: true, region: 'cn' }, 'global'), 'cn')
  // Signed out there is no account site yet: the guess from the time zone.
  assert.equal(linkSite({ authenticated: false, region: 'global' }, 'cn'), 'cn')
  assert.equal(linkSite(undefined, 'cn'), 'cn')
})
