import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { checkDependencies, checkRelease } from '../scripts/check-npm-mirror.mjs'

test('CI and publication gate on dependency sync and verify the release without OIDC', () => {
  const workflow = name => readFileSync(new URL('../.github/workflows/' + name + '.yml', import.meta.url), 'utf8')
  assert.match(workflow('ci'), /check-npm-mirror\.mjs/)
  const [before, publish, after] = workflow('publish').split(/\n  (?:publish|verify-release):\n/)
  assert.match(before, /check-npm-mirror\.mjs/)
  assert.match(publish, /needs: check-dependencies/)
  assert.match(publish, /ref: \$\{\{ needs\.check-dependencies\.outputs\.commit \}\}/)
  assert.match(publish, /id-token: write/)
  assert.match(after, /needs: publish/)
  assert.match(after, /check-npm-mirror\.mjs --release "\$TAG"/)
  assert.doesNotMatch(before + after, /id-token: write/)
})

const win = '@meshy-ai/cli-win32-x64'
const cli = 'meshy-cli'
const version = '2.3.4'
const time = '2026-01-02T03:04:05.678Z'
const bytes = Buffer.from('archive')
const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64')
const shasum = createHash('sha1').update(bytes).digest('hex')

function fixture(change = () => {}) {
  const optionalDependencies = { [win]: version, '@meshy-ai/cli-new-target': version }
  const pkg = { version: '9.9.9', dependencies: { [cli]: version } }
  const packages = {
    '': pkg,
    ['node_modules/' + cli]: { version, integrity, optionalDependencies },
    ...Object.fromEntries(Object.keys(optionalDependencies).map(name => ['node_modules/' + name, { version, integrity }])),
  }
  const requests = []
  const options = {
    sleep: async () => {},
    async fetch(url, init) {
      assert.equal(init.redirect, 'manual')
      assert.ok(init.signal)
      const { origin, pathname } = new URL(url)
      requests.push(origin + pathname)
      const name = decodeURIComponent(pathname.slice(1).split('/-/')[0])
      const archive = pathname.endsWith('.tgz')
      const data = {
        time: { [version]: time },
        'dist-tags': { latest: '4.0.0' },
        versions: {
          [version]: {
            name, version,
            optionalDependencies: name === cli ? { ...optionalDependencies } : undefined,
            dist: { integrity, shasum, tarball: origin + '/' + name + '/-/' + name.split('/').at(-1) + '-' + version + '.tgz' },
          },
        },
      }
      if (origin === 'https://registry.npmmirror.com') {
        const response = change({ name, archive, data, dist: data.versions[version].dist })
        if (response) return response
      }
      return archive ? new Response(bytes) : Response.json(data)
    },
  }
  return {
    requests, packages,
    dependencies: () => checkDependencies(pkg, packages, options),
    release: () => checkRelease('v' + version, options),
  }
}

test('checks every locked platform including new ones, ignoring latest and the unreleased plugin', async () => {
  const f = fixture()
  await f.dependencies()
  assert.equal(f.requests.filter(url => url.endsWith('.tgz')).length, 3)
  assert.ok(f.requests.some(url => url.endsWith('/cli-new-target-2.3.4.tgz')))
  assert.ok(f.requests.every(url => !url.includes('meshy-dsh')))
})

for (const [reason, mutate, error] of [
  ['missing version', ({ data }) => { delete data.versions[version] }, /version/],
  ['missing time', ({ data }) => { delete data.time[version] }, /time/],
  ['stale timestamp', ({ data }) => { data.time[version] = '2025-01-01T00:00:00Z' }, /time/],
  ['wrong version', ({ data }) => { data.versions[version].version = '2.3.3' }, /version/],
  ['wrong integrity', ({ dist }) => { dist.integrity = 'sha512-other' }, /integrity/],
  ['missing shasum', ({ dist }) => { delete dist.shasum }, /shasum/],
  ['failed download', ({ archive }) => archive && new Response('', { status: 503 }), /503/],
  ['bad bytes', ({ archive }) => archive && new Response('corrupt'), /hash/],
  ['foreign archive', ({ dist }) => { dist.tarball = 'https://example.org/a' }, /tarball/],
  ['unsafe redirect', ({ archive }) => archive && Response.redirect('https://example.org/a'), /redirect/],
]) {
  test('rejects Windows package with ' + reason, async () => {
    const f = fixture(info => info.name === win && mutate(info))
    await assert.rejects(f.dependencies(), err => err.message.includes(win + '@' + version) && error.test(err.message))
    assert.ok(f.requests.every(url => !url.includes('example.org')))
  })
}

test('rejects missing locked package and missing mirror optional dependency', async () => {
  const f = fixture()
  delete f.packages['node_modules/' + win]
  await assert.rejects(f.dependencies(), /win32-x64/)
  await assert.rejects(fixture(({ data, name }) => {
    if (name === cli) delete data.versions[version].optionalDependencies[win]
  }).dependencies(), /optionalDependencies/)
})

test('rejects a locked hash even if both registries agree with each other', async () => {
  const f = fixture()
  f.packages['node_modules/' + win].integrity = 'sha512-wrong'
  await assert.rejects(f.dependencies(), /lockfile integrity/)
})

test('follows the expected scoped CDN redirect and hashes its response', async () => {
  const cdn = 'https://cdn.npmmirror.com/packages/%40meshy-ai/cli-win32-x64/2.3.4/cli-win32-x64-2.3.4.tgz'
  const f = fixture(({ archive, name }) => archive && name === win && Response.redirect(cdn))
  await f.dependencies()
  assert.ok(f.requests.includes(cdn))
})

test('release tolerates propagation delay and checks only the tag version', async () => {
  let attempts = 0
  const f = fixture(({ data, archive }) => {
    if (!archive && ++attempts < 3) delete data.versions[version]
  })
  await f.release()
  assert.equal(attempts, 3)
  assert.ok(f.requests.every(url => url.includes('meshy-dsh')))
})

test('release gives up with clear recovery instructions after publication', async () => {
  const f = fixture(() => new Response('', { status: 404 }))
  await assert.rejects(f.release(), /published.*sync.*rerun/i)
  assert.ok(f.requests.length < 50)
})
