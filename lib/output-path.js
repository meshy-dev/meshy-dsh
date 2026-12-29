// The `-o` of a paid create, checked before the user is asked. The plugin takes `-o` out of a create
// and downloads once the task has finished (lib/tools.js), so the CLI never sees it and cannot refuse
// it before it spends. These are the CLI's own checks and messages (`tests/output-path.test.mjs` runs
// the bundled CLI beside them).
import { randomUUID } from 'node:crypto'
import { lstat, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'

/** What the CLI says about `-o` on a create that does not wait. */
export const OUTPUT_NEEDS_WAIT = '-o needs --wait: the files exist only once the task SUCCEEDED'

/** The files `make` brings, by the names they get in a directory: its GLB and the preview. */
const MAKE_FILES = ['model.glb', 'thumbnail.png']
const MAKE_EXTS = new Set(MAKE_FILES.map((file) => extname(file)))

/** Whether the path names a file (it ends in an extension of 2 to 6 letters or digits), not a directory. */
const namesFile = (path) => !path.endsWith('/') && !path.endsWith(sep) && /\.[A-Za-z0-9]{2,6}$/.test(path)

const missing = (err) => err?.code === 'ENOENT' || err?.code === 'ENOTDIR'

/** The path with the symbolic links of its existing part resolved; the rest as written. */
async function realPath(path) {
  const rest = []
  for (let at = path; ; at = dirname(at)) {
    try {
      return join(await realpath(at), ...rest)
    } catch (err) {
      if (!missing(err)) throw new Error(`cannot resolve ${path}: ${err.message}`)
      if (dirname(at) === at) return path
      rest.unshift(basename(at))
    }
  }
}

/** The entry at `path` itself, a link not followed; null when nothing is there. */
async function entryAt(path) {
  try {
    return await lstat(path)
  } catch (err) {
    if (err?.code === 'ENOENT') return null
    throw new Error(`cannot read ${path}: ${err.message}`)
  }
}

/**
 * The real path of `target`, which must be inside `root` with every link resolved and not be a link
 * itself.
 */
async function within(target, root) {
  const entry = await entryAt(target).catch(() => null)
  if (entry?.isSymbolicLink()) throw new Error(`-o ${target} is a symbolic link; refusing to write through it`)
  const real = await realPath(target)
  const rel = relative(root, real)
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error(`-o ${target} is outside ${root}`)
  return real
}

/**
 * `dir`, or the nearest directory above it that exists (`root` at the furthest), must take a new
 * file. Permission bits do not tell on every system, so one is created and removed.
 */
async function takesFile(dir, root) {
  let at = dir
  while (at !== root && !(await stat(at).catch(() => null))) at = dirname(at)
  const probe = join(at, `.meshy-preflight-${randomUUID()}`)
  try {
    await writeFile(probe, '', { flag: 'wx' })
  } catch (err) {
    throw new Error(`cannot write in ${at}: ${err.message} (nothing was submitted)`)
  }
  await rm(probe, { force: true })
}

/**
 * Throw, as the CLI does before it submits, when a new task's files could not be saved at `output`:
 * a path outside the workspace, or one where the file or its `meta.json` already exists, since a new
 * task's files replace nothing. `make` also says which files it brings, so those are checked too, and
 * that the directory takes a new file. The CLI runs in the workspace's real directory, so in a
 * workspace that is a symbolic link a relative path passes, and one that spells out the link itself is
 * refused, as the download after the task would refuse it.
 */
export async function checkOutputPath(workspace, output, { make = false } = {}) {
  const single = namesFile(output)
  const root = await realPath(workspace)
  const out = resolve(root, output)
  const name = basename(out)
  if (single && !extname(name)) {
    throw new Error(`-o ${output}: the file name ${name} is only an extension; give a name such as model${name}, or a directory`)
  }
  if (single && make && !MAKE_EXTS.has(extname(name).toLowerCase())) {
    throw new Error(`-o ${output} names none of the files the task can bring (${MAKE_FILES.join(', ')}); give a path ending in one of their extensions, or a directory (nothing was submitted)`)
  }
  const dir = await within(single ? dirname(out) : out, root)
  const names = single ? [`${basename(name, extname(name))}_meta.json`, name] : ['meta.json', ...(make ? MAKE_FILES : [])]
  for (const path of names.map((file) => join(dir, file))) {
    await within(path, root)
    if (await entryAt(path)) {
      throw new Error(`-o ${output}: ${path} already exists, and a new task's files replace nothing; choose another path (nothing was submitted)`)
    }
  }
  if (make) await takesFile(dir, root)
}
