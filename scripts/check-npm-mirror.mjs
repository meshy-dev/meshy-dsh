// Read full packuments (including time) and hash archives without installing anything.
// Use fixed origins and plain GETs, independent of npm configuration and credentials.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

const npm = 'https://registry.npmjs.org'
const mirror = 'https://registry.npmmirror.com'
const exact = /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/

function requireSync(ok, reason) {
  if (!ok) throw new Error(reason)
}

async function get(url, options, redirect) {
  const init = { redirect: 'manual', signal: AbortSignal.timeout(45_000) }
  const request = options.fetch ?? fetch
  let response = await request(url, init)
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel()
    // Never send a request to a URL supplied by a registry.
    requireSync(redirect && response.headers.get('location') === redirect, 'unexpected redirect')
    response = await request(redirect, init)
  }
  if (response.status !== 200) {
    await response.body?.cancel()
    throw new Error(`HTTP ${response.status}`)
  }
  return response.body
}

async function metadata(origin, name, version, options) {
  const body = await get(`${origin}/${name.replace('/', '%2f')}`, options)
  const chunks = []
  let size = 0
  for await (const chunk of body) {
    size += chunk.length
    requireSync(size <= 8 * 1024 * 1024, 'oversized metadata')
    chunks.push(chunk)
  }
  let data
  try {
    data = JSON.parse(Buffer.concat(chunks))
  } catch {
    throw new Error('invalid registry JSON')
  }
  const entry = data?.versions?.[version]
  requireSync(entry?.name === name && entry.version === version, 'missing or incorrect version')
  const time = data.time?.[version]
  requireSync(typeof time === 'string' && Number.isFinite(Date.parse(time)) &&
    new Date(time).toISOString() === time, 'missing or invalid publication time')
  return { ...entry, time }
}

async function archive(name, version, dist, options) {
  const file = `${name.split('/').at(-1)}-${version}.tgz`
  const url = `${mirror}/${name}/-/${file}`
  requireSync(dist.tarball === url, 'unexpected mirror tarball URL')
  const cdn = `https://cdn.npmmirror.com/packages/${name.replace('@', '%40')}/${version}/${file}`
  const body = await get(url, options, cdn)
  const sha512 = createHash('sha512')
  const sha1 = createHash('sha1')
  let size = 0
  for await (const chunk of body) {
    size += chunk.length
    requireSync(size <= 128 * 1024 * 1024, 'oversized tarball')
    sha512.update(chunk)
    sha1.update(chunk)
  }
  requireSync(`sha512-${sha512.digest('base64')}` === dist.integrity && sha1.digest('hex') === dist.shasum,
    'mirror tarball hash mismatch')
}

async function verify(name, version, lock, options) {
  const id = `${name}@${version}`
  const release = name === 'meshy-dsh'
  const attempts = release ? 11 : 3
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let phase = 'npm'
    try {
      const source = await metadata(npm, name, version, options)
      phase = 'npmmirror'
      const target = await metadata(mirror, name, version, options)
      requireSync(source.time === target.time, 'publication time mismatch')
      for (const field of ['integrity', 'shasum']) {
        const expected = source.dist?.[field]
        requireSync(typeof expected === 'string' && expected && expected === target.dist?.[field],
          `missing or different dist.${field}`)
      }
      if (lock) requireSync(source.dist.integrity === lock.integrity, 'lockfile integrity mismatch')
      if (name === 'meshy-cli') {
        requireSync(isDeepStrictEqual(source.optionalDependencies, lock.optionalDependencies) &&
          isDeepStrictEqual(target.optionalDependencies, lock.optionalDependencies), 'optionalDependencies mismatch')
      }
      phase = 'npmmirror tarball'
      await archive(name, version, target.dist, options)
      console.log(`Verified ${id} (${source.time})`)
      return
    } catch (error) {
      const reason = `${id} ${phase}: ${error.message}`
      if (attempt === attempts) {
        let advice = 'Check the lockfile and both registries. Wait for mirror sync and rerun before publishing.'
        if (release) {
          const status = phase === 'npm' ? 'Publication not confirmed on npm.' : 'Published on npm. Mirror sync unconfirmed.'
          advice = `${status} Check both registries and rerun verify-release. Do not republish.`
        }
        throw new Error(`${reason}. ${advice}`)
      }
      console.warn(`${reason}. Retrying (${attempt}/${attempts})`)
      await (options.sleep ?? sleep)(release ? 30_000 : attempt * 2_000)
    }
  }
}

export async function checkDependencies(pkg, packages, options = {}) {
  const version = pkg.dependencies?.['meshy-cli']
  const cli = packages['node_modules/meshy-cli']
  requireSync(typeof version === 'string' && exact.test(version) && cli?.version === version &&
    packages['']?.dependencies?.['meshy-cli'] === version, 'Expected matching exact meshy-cli pins')
  const platforms = Object.entries(cli.optionalDependencies ?? {})
  requireSync(platforms.length > 0, 'Missing platform packages in lockfile')
  await verify('meshy-cli', version, cli, options)
  // pnpm checks release times even for targets that are skipped on the runner.
  // Check in pairs to bound concurrent downloads.
  for (let i = 0; i < platforms.length; i += 2) {
    await Promise.all(platforms.slice(i, i + 2).map(async ([name, pin]) => {
      requireSync(/^@meshy-ai\/cli-[a-z0-9-]+$/.test(name) && typeof pin === 'string' && exact.test(pin),
        'Expected exact Meshy platform pins')
      const lock = packages[`node_modules/meshy-cli/node_modules/${name}`] ?? packages[`node_modules/${name}`]
      requireSync(lock?.version === pin, `Missing or incorrect lockfile entry for ${name}@${pin}`)
      await verify(name, pin, lock, options)
    }))
  }
}

export async function checkRelease(tag, options = {}) {
  requireSync(tag?.startsWith('v') && exact.test(tag.slice(1)), 'Expected v<version>')
  await verify('meshy-dsh', tag.slice(1), undefined, options)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length === 2) {
      const read = file => JSON.parse(readFileSync(file, 'utf8'))
      await checkDependencies(read('package.json'), read('package-lock.json').packages)
    } else {
      requireSync(process.argv[2] === '--release' && process.argv.length === 4, 'Usage: check-npm-mirror.mjs [--release v<version>]')
      await checkRelease(process.argv[3])
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
