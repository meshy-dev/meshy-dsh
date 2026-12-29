// Task journal reading, a cache of CLI `tasks get` reads, the account library, bounded
// workspace GLB discovery, safe Meshy asset streaming, and the per-workspace asset index.
// The CLI runner and its command catalog are passed in, so this module never spawns a process
// and keeps no list of the CLI's commands. Task objects are the v2 API's (`input` and `output`).
import { createReadStream } from 'node:fs'
import { mkdir, readdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'

/** Where the CLI kept its operation journal before 0.4.0: one for the whole workspace. */
export const JOURNAL = ['.meshy', 'operations']
/** Since 0.4.0 each chat has its own CLI state directory (`DSH_MESHY_STATE_DIR`) under here. */
export const SESSIONS_DIR = ['.meshy', 'sessions']
/** Hidden folder where task models may also be stored. */
export const MESHY_MODELS_DIR = ['.meshy', 'models']
/** Per-workspace index of the files each task saved (task id -> asset entry). */
export const ASSET_INDEX = ['.meshy', 'dsh-assets.json']
const MAX_ASSETS = 500
/** Files remembered for one task. */
const MAX_FILES = 64
/** How well a saved file previews: a GLB, a 3MF, another model, an image, then anything else. */
const FILE_RANKS = [/\.glb$/i, /\.3mf$/i, /\.fbx$/i, /\.obj$/i, /\.stl$/i, /\.(?:png|jpe?g|webp)$/i]
/** Model files the viewer reads from a workspace. */
export const MODEL_EXTS = new Set(['.glb', '.3mf', '.fbx', '.obj', '.stl'])
const fileRank = (file) => {
  const i = FILE_RANKS.findIndex((re) => re.test(file))
  return i < 0 ? FILE_RANKS.length : i
}

/** API assets live this long on non-Enterprise plans (public docs: Asset Retention). */
export const RETENTION_DAYS = 3
const RETENTION_MS = RETENTION_DAYS * 24 * 3600_000

/** CLI create commands whose v2 task type is not their name (`meshy rigging create` makes a `rig`). */
const TYPE_OF_COMMAND = { rigging: 'rig', 'rigging.check': 'rig-check', animations: 'animate' }

/**
 * The resource a row shows for a task: its v2 task type, from the type itself (a
 * `text-to-3d-preview` task is a `text-to-3d` row, told apart by its `type`) or from the CLI
 * command that created it (`print.repair` or a journal's `print.repair.create` → `print-repair`).
 * Creative Lab stages keep their command (`creative-lab.figure.build`), and 0.8 names pass as
 * they are.
 */
export function resourceOf(name) {
  if (typeof name !== 'string' || !name) return null
  const base = name.replace(/\.create$/, '')
  if (Object.hasOwn(TYPE_OF_COMMAND, base)) return TYPE_OF_COMMAND[base]
  if (base.startsWith('creative-lab.')) return base
  if (/^text-to-3d-(?:preview|refine)$/.test(base)) return 'text-to-3d'
  return base.replace(/\./g, '-')
}

/**
 * What a task is expected to produce before its output says: `image` for a resource whose name
 * ends in "image" (the CLI's 2D generators), `model` for any other. Only a running task needs it.
 */
export function kindOfResource(resource) {
  return /(?:^|-)image$/.test(String(resource ?? '')) ? 'image' : 'model'
}

/**
 * What a task produced, read from its output: `model` (model files, or a motion clip from text or
 * video to motion, shown with the models), `image` (pictures only), `none` (it finished with
 * neither, such as a printability report), or null while unknown.
 */
export function outputKind(view) {
  if (!view) return null
  if (view.glb || view.formats?.length > 0 || view.produced === 'model') return 'model'
  if (view.imageUrls?.length > 0 || view.produced === 'image') return 'image'
  return view.status === 'SUCCEEDED' ? 'none' : null
}

const filled = (v) => typeof v === 'string' && v.length > 0
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

/** A task's results: `output` in a v2 task, the task itself in a shape without one. */
const outputOf = (task) => isObject(task?.output) ? task.output : isObject(task) ? task : {}
/** What a task was asked for: `input` in a v2 task (its request, as sent). */
const inputOf = (task) => isObject(task?.input) ? task.input : isObject(task) ? task : {}

/**
 * What a task's output fields hold, whatever their URLs: `model`, `image` or null. A URL this
 * plugin will not fetch still says what the task made, so it never reads as having made nothing,
 * and neither do model files sent without their links (`withheldOf`).
 */
function producedOf(task) {
  const out = outputOf(task)
  const urls = isObject(out.model_urls) ? Object.values(out.model_urls) : []
  if (urls.some(filled) || Object.entries(out).some(([k, v]) => /_glb_url$/.test(k) && filled(v))) return 'model'
  // A motion clip, even one Meshy cannot serve right now (`motion_url: null`).
  if (filled(out.motion_url) || filled(out.motion_format)) return 'model'
  if (Array.isArray(out.image_urls) && out.image_urls.some(filled)) return 'image'
  return withheldOf(task) ? 'model' : null
}

/**
 * Whether a value links a file other than a preview: an http(s) URL anywhere in it, in objects and
 * arrays alike, outside `thumbnail` fields and `task_error`. The CLI reads a task's files the same way.
 */
function linksFile(value, key = '') {
  if (key.includes('thumbnail') || key === 'task_error') return false
  if (typeof value === 'string') return /^https?:\/\//i.test(value)
  if (Array.isArray(value)) return value.some((item) => linksFile(item))
  return isObject(value) && Object.entries(value).some(([k, v]) => linksFile(v, k))
}

/** The rig and animation files the API's download operation hands out, as the CLI asks for them. */
const GATED_FIELDS = ['rigged_character_glb_url', 'rigged_character_fbx_url', 'animation_glb_url', 'animation_fbx_url']
const GATED_CLIPS = ['walking_glb_url', 'walking_fbx_url', 'running_glb_url', 'running_fbx_url']

/** Whether an output names model files the API hands out on request, linked or not: `model_urls`, or a rig's or an animation's GLB or FBX. */
function namesModel(out) {
  return isObject(out.model_urls)
    || GATED_FIELDS.some((key) => key in out)
    || (isObject(out.basic_animations) && GATED_CLIPS.some((key) => key in out.basic_animations))
}

/**
 * Whether a finished task's model files came without their links: its output names them
 * (`model_urls: {}`, `rigged_character_glb_url: null`) but links no file besides its previews. The
 * API sends a task so when the account's plan, or the sign-in, may not download its files freely;
 * the CLI then asks the API for each file it saves, which counts as a download or is refused. The
 * test is the CLI's own, kept to model files: a relief that made only its depth map links that
 * map, so it is not one.
 */
function withheldOf(task) {
  if (task?.status !== 'SUCCEEDED') return false
  const out = outputOf(task)
  // A web preview is not a downloadable model, even in a GLB field.
  const previewOnly = (url) => typeof url === 'string' && /\.meshy(?:[?#]|$)/i.test(url)
  if (Object.values(out.model_urls ?? {}).some(previewOnly)
    || GATED_FIELDS.some((key) => previewOnly(out[key]))
    || GATED_CLIPS.some((key) => previewOnly(out.basic_animations?.[key]))) return true
  return namesModel(out) && !linksFile(out)
}

const ASSET_KINDS = new Set(['model', 'image', 'none'])

/** Tasks that make a motion clip, without a character: from a description or from a video. */
export const MOTION_RESOURCES = ['text-to-motion', 'video-to-motion']

/** The account library's rows (the left Meshy page), by resource: the generations people browse. */
export const LIBRARY_RESOURCES = ['text-to-3d', 'image-to-3d', 'multi-image-to-3d', 'retexture', 'rig', 'animate', ...MOTION_RESOURCES, 'text-to-image', 'image-to-image']

/** A task id as the API issues them; never starts with "-", so it cannot read as an option. */
export const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/

/** Statuses after which a task never changes again. */
export const TERMINAL = new Set(['SUCCEEDED', 'FAILED', 'CANCELED', 'EXPIRED'])

/** Maximum GLB file size streamed for 3D previews (256 MiB). */
export const MAX_GLB = 256 << 20

/** Bounded workspace walk limits for `.glb` discovery. */
export const MAX_DEPTH = 6
export const MAX_MODELS = 200
const MAX_DIRS = 2000
const SKIP_DIRS = new Set([
  'node_modules', '.git', 'bower_components', 'vendor', 'target', 'build', 'dist', 'out', 'venv', '__pycache__',
])
/** Model files the viewer opens: GLB, and 3MF print files (a multi-color print, say). */
const GLB_RE = /\.(?:glb|3mf)$/i

/**
 * The CLI state directory of one chat: `<workspace>/.meshy/sessions/<id>`. The id is made
 * path-safe, so it can never leave that folder.
 */
export function sessionStateDir(workspace, sessionId) {
  const safe = String(sessionId ?? '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '_').slice(0, 120) || 'unknown'
  return join(workspace, ...SESSIONS_DIR, safe)
}

// Record names as the CLI writes them (a UUID, or a caller's --operation-id made path-safe).
const OPERATION_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.json$/
const MAX_RECORD = 64 << 10
const MAX_PARSED = 4000
/** Parsed records by path, kept while the file's mtime and size stay the same. */
const parsed = new Map()

function normalize(r) {
  if (r?.schema_version !== 1 || typeof r.operation_id !== 'string' || typeof r.resource !== 'string' || typeof r.state !== 'string') return null
  const startedAt = Date.parse(r.started_at)
  if (!Number.isFinite(startedAt)) return null
  return {
    operationId: r.operation_id,
    // The CLI records the create command (`image-to-3d.create`); 0.8 recorded the resource.
    resource: resourceOf(r.resource),
    state: r.state,
    taskId: typeof r.task_id === 'string' ? r.task_id : null,
    startedAt,
    error: typeof r.error === 'string' ? r.error : null,
    // The API the CLI submitted to; a task from another origin cannot be read with this sign-in.
    apiOrigin: typeof r.api_origin === 'string' && r.api_origin ? r.api_origin : null,
  }
}

/**
 * The operation records in `dir` started at or after `since` (epoch ms), newest first. A missing
 * directory, an unreadable file or a malformed record is skipped, never thrown.
 */
export async function readJournal(dir, { since = 0, limit = 50 } = {}) {
  let names
  try {
    names = await readdir(dir)
  } catch {
    return []
  }
  if (parsed.size > MAX_PARSED) parsed.clear()
  const records = []
  await Promise.all(names.filter((name) => OPERATION_FILE.test(name)).map(async (name) => {
    const file = join(dir, name)
    let info
    try {
      info = await stat(file)
    } catch {
      return
    }
    if (!info.isFile() || info.size > MAX_RECORD || info.mtimeMs < since) return
    let hit = parsed.get(file)
    if (!hit || hit.mtimeMs !== info.mtimeMs || hit.size !== info.size) {
      let record = null
      try {
        record = normalize(JSON.parse(await readFile(file, 'utf8')))
      } catch {
        // Half-written or malformed record: skip it this poll.
      }
      hit = { mtimeMs: info.mtimeMs, size: info.size, record }
      parsed.set(file, hit)
    }
    if (hit.record && hit.record.startedAt >= since) records.push(hit.record)
  }))
  records.sort((a, b) => b.startedAt - a.startedAt || (a.operationId < b.operationId ? -1 : a.operationId > b.operationId ? 1 : 0))
  return records.slice(0, limit)
}

const isAssetHost = (host) => ['meshy.ai', 'meshy.cn'].some((domain) => host === domain || host.endsWith(`.${domain}`))

/** An https URL on Meshy's own hosts, or null: the only URLs shown or fetched. */
export function assetUrl(value) {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && isAssetHost(url.hostname) ? url.href : null
  } catch {
    return null
  }
}

/**
 * Every GLB a finished task produced, by variant: `model` (model_urls.glb), `rigged`
 * (rigged_character_glb_url), `animation` (animation_glb_url), `motion` (a video to motion clip,
 * `motion_url` when its `motion_format` is `glb`: the motion on Meshy's stand-in character), and one
 * per basic animation (`walking`, `running`, ...). Armature-only GLBs carry no mesh and are left
 * out, as are motion clips in FBX or BVH (text to motion), which carry a skeleton alone.
 */
export function glbsOf(task) {
  const out = {}
  if (withheldOf(task)) return out
  const put = (variant, value) => {
    const url = assetUrl(value)
    if (url && !out[variant] && !Object.values(out).includes(url)) out[variant] = url
  }
  const result = outputOf(task)
  put('model', result.model_urls?.glb)
  put('rigged', result.rigged_character_glb_url)
  put('animation', result.animation_glb_url)
  if (String(result.motion_format ?? '').toLowerCase() === 'glb') put('motion', result.motion_url)
  const animations = isObject(result.basic_animations) ? result.basic_animations : {}
  for (const [key, value] of Object.entries(animations)) {
    const m = /^([a-z0-9]+)_glb_url$/.exec(key)
    if (m) put(m[1], value)
  }
  for (const [key, value] of Object.entries(result)) {
    const m = /^([a-z0-9_]+?)_glb_url$/.exec(key)
    if (m && !m[1].includes('armature')) put(m[1], value)
  }
  return out
}

/** Variants in the order a viewer should prefer: a playing animation before a bind pose. */
const GLB_PREFERENCE = ['model', 'animation', 'walking', 'running', 'rigged']

/** The GLB to show first: the model, else an animated character, else the rigged one. */
function glbOf(task, glbs = glbsOf(task)) {
  for (const variant of GLB_PREFERENCE) if (glbs[variant]) return glbs[variant]
  return Object.values(glbs)[0] ?? null
}

function formatsOf(task, glb) {
  const formats = []
  const out = outputOf(task)
  const urls = isObject(out.model_urls) ? out.model_urls : {}
  for (const [fmt, value] of Object.entries(urls)) {
    const key = fmt.toLowerCase()
    if (/^[a-z0-9]{2,8}$/.test(key) && assetUrl(value)) formats.push(key)
  }
  if (glb && !formats.includes('glb')) formats.unshift('glb')
  // A motion clip's own file: FBX or BVH from text to motion, GLB from video to motion.
  const motion = String(out.motion_format ?? '').toLowerCase()
  if (/^[a-z0-9]{2,8}$/.test(motion) && assetUrl(out.motion_url) && !formats.includes(motion)) formats.push(motion)
  return formats
}

const num = (v) => typeof v === 'number' && Number.isFinite(v) ? v : null
const text = (v) => typeof v === 'string' && v ? v : null

/** Epoch ms from a number (ms) or an ISO string, else null. */
function epochMs(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  if (typeof value === 'string' && value) {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

/** Normalized task view extracted from a task object the CLI printed. `glb` stays host-side. */
export function viewOf(task) {
  if (!task || typeof task !== 'object') return null
  const out = outputOf(task)
  const input = inputOf(task)
  const glbs = glbsOf(task)
  const glb = glbOf(task, glbs)
  const withheld = withheldOf(task)
  const imageUrls = Array.isArray(out.image_urls) ? out.image_urls.map(assetUrl).filter(Boolean) : []
  return {
    taskId: text(task.id) ?? text(task.task_id),
    status: text(task.status),
    progress: num(task.progress),
    name: text(task.name),
    prompt: text(input.prompt) ?? text(input.texture_prompt) ?? text(task.name),
    type: text(task.type),
    createdAt: num(task.created_at),
    finishedAt: num(task.finished_at),
    expiresAt: epochMs(task.expires_at),
    credits: num(task.consumed_credits),
    thumbnail: assetUrl(out.thumbnail_url) ?? imageUrls[0] ?? null,
    glb,
    glbs,
    // A print file (`model_urls['3mf']`), shown when the task has no GLB; host-side like `glb`.
    printFile: withheld ? null : assetUrl(out.model_urls?.['3mf']) ?? assetUrl(out.model_urls?.['3MF']),
    // Public: which GLB variants exist (the URLs stay host-side).
    variants: Object.keys(glbs),
    formats: withheld ? [] : formatsOf(task, glb),
    imageUrls,
    produced: producedOf(task),
    withheld,
    parentTaskId: text(input.input_task_id) ?? text(input.preview_task_id) ?? text(input.rig_task_id) ?? null,
    rigType: rigTypeOf(task),
    motion: motionOf(task),
    error: text(task.task_error?.message),
  }
}

/**
 * A motion clip task's clip: its file format (`fbx`, `bvh` or `glb`, null until it is made) and its
 * length in milliseconds (the clip's, else the length a text to motion asked for). Null for any
 * other task.
 */
function motionOf(task) {
  if (!MOTION_RESOURCES.includes(task?.type)) return null
  const out = outputOf(task)
  const input = inputOf(task)
  const asked = num(input.duration)
  return {
    format: text(out.motion_format)?.toLowerCase() ?? null,
    durationMs: num(out.duration_ms) ?? (asked !== null ? Math.round(asked * 1000) : null),
  }
}

/**
 * The skeleton a rig task was asked for, from the request it records: `quadruped` (a four-legged
 * animal) or `biped`, the API's default when the request names none. Null for any other task, and
 * for a rig whose request is not on record. The Studio offers a motion made from a description or
 * a video only to a biped, as the API applies one only there.
 */
function rigTypeOf(task) {
  if (!isObject(task?.input) || !/^rig(?:ging)?$/.test(task.type ?? '')) return null
  return text(task.input.animation_type) ?? 'biped'
}

/**
 * Live task states read through `cli(args)` (which resolves to the CLI's JSON envelope).
 * A running task is cached for `liveMs`, a terminal task for `doneMs`, and concurrent asks share
 * one in-flight call (max `concurrency` simultaneous CLI invocations). Reads are kept for one
 * `account()`, the sign-in the CLI reads with, until it changes (it never takes an earlier value
 * again); while it is null nothing is kept or shared. A read that ran across a change is answered
 * as it is but not kept: the host reads it again for its caller. A task the native tool submitted
 * with a `--profile` (`bind`) is read with that profile, by the Studio and a model preview alike,
 * each time it is asked for (only a read in flight is shared), so a profile that was removed or
 * lost access to it stops showing it at the next read; the binding lives as long as this reader,
 * so after a restart the task is read with the active sign-in again.
 */
export function createTaskStates({ cli, catalog, now = Date.now, liveMs = 4000, doneMs = 10 * 60_000, concurrency = 2, account = () => '' }) {
  const cache = new Map()
  /**
   * The profile each task was created with, by task id, when the native tool's create named one;
   * kept for as long as this reader (one plugin instance), a name per task the agent created.
   */
  const profiles = new Map()
  let turn
  let active = 0
  const waiting = []
  const acquire = () => new Promise((resolveAcquire) => {
    if (active < concurrency) { active++; resolveAcquire() } else waiting.push(resolveAcquire)
  })
  const release = () => {
    const next = waiting.shift()
    if (next) next()
    else active--
  }

  async function read(args, signal) {
    await acquire()
    try {
      const out = await cli(args, signal ? { signal } : undefined)
      if (!out?.ok) {
        const failed = text(out?.error?.message) ?? 'the Meshy CLI could not read this task'
        // A 404 never turns into a task later (another account or API), so it is cached as final.
        const notFound = out?.error?.code === 'not_found' || out?.error?.http_status === 404
        if (isAuthError(out)) return { failed, refused: true }
        return notFound ? { failed, notFound: true } : { failed }
      }
      return { view: viewOf(out.result?.task) }
    } finally {
      release()
    }
  }

  /**
   * Read a task's state: `{ view }`, `{ failed }` (plus `notFound: true` on a 404, kept as long as
   * a finished task), or undefined when the resource name or the id is malformed. A bound task is
   * read with its profile; when that no longer reads it (a revoked key, a removed profile), what
   * the active sign-in reads of it is used if it can read it (a task on another site is not
   * there, so it never can), and the profile's failure otherwise.
   */
  async function get(resource, taskId, { fresh = false, signal } = {}) {
    const base = catalog.taskArgs(resource, 'get', taskId)
    if (!base) return undefined
    const task = `${resource} ${taskId}`
    const named = profiles.get(taskId)
    const args = named ? [...base, `--profile=${named}`] : base
    const who = account()
    if (who !== turn) { cache.clear(); turn = who }
    const key = named ? `${task} ${named}` : task
    const shared = who !== null && !fresh
    const hit = cache.get(key)
    // A bound task is never answered from what its profile read before: whether the profile still
    // reads it is only known by reading it again.
    if (!fresh && !named && hit?.state) {
      const ttl = TERMINAL.has(hit.state.view?.status) || hit.state.notFound ? doneMs : liveMs
      if (now() - hit.at < ttl) return hit.state
    }
    if (!fresh && hit?.reading) return hit.reading
    // A CLI that cannot start or throws is a failed read like any other (a stop still throws), so
    // a bound read still falls back, and a fallback that throws keeps the profile's failure.
    const attempt = (cliArgs) => read(cliArgs, signal).catch((err) => {
      if (err?.name === 'AbortError' || signal?.aborted) throw err
      return { failed: String(err?.message ?? err) }
    })
    const reading = attempt(args)
      .then(async (state) => {
        if (!named || state.view) return state
        const active = await attempt(base)
        return active.view ? active : state
      })
      .then(({ refused, ...state }) => {
        if (who === null || account() !== who) return state
        // A failed read keeps the last state it had, except a 404 (the API no longer has the task,
        // so the Studio shows its saved files) and a bound one: once its profile and the active
        // sign-in both fail (a revoked key), what that profile read is not shown again.
        const kept = state.failed && !state.notFound && hit?.state?.view && !named ? { ...hit.state, failed: state.failed } : state
        // A refused sign-in (a token expired or just replaced) is answered like any failure, with the
        // task as last read where the line above keeps it (a running one is still polled), but it is
        // not kept: the entry this read took is put back as it was (with nothing kept, the next read
        // asks the CLI again), and one another read has taken since is left alone.
        if (refused) {
          if (cache.get(key)?.reading === reading) {
            if (hit) cache.set(key, hit)
            else cache.delete(key)
          }
          return kept
        }
        cache.set(key, { at: now(), state: kept })
        return kept
      })
    if (shared) cache.set(key, { ...hit, reading })
    return reading
  }

  function invalidate(resource, taskId) {
    const task = `${resource} ${taskId}`
    cache.delete(task)
    if (profiles.has(taskId)) cache.delete(`${task} ${profiles.get(taskId)}`)
  }

  /**
   * The native tool created `taskId` with the stored profile `profile` (its name only). The first
   * binding of a task stands: a later call never moves it to another profile.
   */
  function bind(taskId, profile) {
    if (typeof taskId !== 'string' || !taskId || typeof profile !== 'string' || !profile || profiles.has(taskId)) return
    profiles.set(taskId, profile)
  }

  /** The profile `taskId` is bound to, if any. */
  function profileOf(taskId) {
    return profiles.get(taskId) ?? null
  }

  return { get, invalidate, bind, profileOf }
}

/**
 * Whether the CLI found no usable sign-in: its `auth` code (no credential, or a 401). A 403, such as
 * a sign-in without this route's permission or an IP allowlist refusal, is another failure even when
 * the CLI classifies it under `auth`.
 */
export function isAuthError(envelope) {
  if (!envelope || envelope.ok) return false
  if (envelope.error?.http_status === 403) return false
  return envelope.error?.code === 'auth' || envelope.error?.http_status === 401
}

/**
 * Whether a failed download's `auth` error can be fixed by signing in again: missing credential or
 * 401, a 1.2.0 `withheldFrom` error (no `http_status`), or a 403 whose recovery action is `login`
 * (an OAuth login lacking download permission). Other 403 `auth` refusals (IP allowlist, team
 * denial, restricted API key) keep the CLI's own message and hint.
 */
export function isReloginDownloadAuth(envelope) {
  const err = envelope?.error
  if (!err || envelope?.ok || err.code !== 'auth') return false
  return err.http_status !== 403 || err.recovery?.action === 'login'
}

/**
 * When a listed task's files stop being downloadable: its `expires_at`, else (text-to-3d tasks and
 * older records carry none) three days after it finished or was created. Null when unknown.
 */
export function expiryOf(view) {
  if (!view) return null
  if (typeof view.expiresAt === 'number') return view.expiresAt
  const ref = view.finishedAt ?? view.createdAt
  return typeof ref === 'number' && ref > 0 ? ref + RETENTION_MS : null
}

/** 0.8 resource names a library request may still use, by the v2 task type each one lists. */
const LIBRARY_ALIASES = {
  rigging: 'rig',
  animations: 'animate',
  'multi-color-print': 'print-multi-color',
  'analyze-printability': 'print-analyze',
  'repair-printability': 'print-repair',
  'auto-split': 'print-split',
}

/** Whether a task of v2 `type` answers a query for `wanted`: `text-to-3d` also takes its two stages. */
function typeMatches(type, wanted) {
  return wanted === 'text-to-3d' ? resourceOf(type) === 'text-to-3d' : type === wanted
}

/**
 * The recent account library: one page of `tasks list`, newest first, kept to the
 * `LIBRARY_RESOURCES` rows, or one task type asked for (by its v2 type or a 0.8 name such as
 * `rigging`), and cached for 60s per `account()`, the sign-in the CLI reads with (not while it is
 * null; see `createTaskStates`). Tasks past the API's asset retention are dropped: their
 * thumbnails and models no longer load. A list the CLI could not read throws (502), uncached; a
 * type the API does not know throws 400.
 */
export function createLibraryReader({ cli, now = Date.now, ttlMs = 60_000, account = () => '' }) {
  const cache = new Map()
  let turn

  async function list({ resource, limit = 24, refresh = false } = {}) {
    const clamped = Math.max(1, Math.min(30, Number.isInteger(limit) ? limit : Number.parseInt(String(limit ?? 24), 10) || 24))
    // Any task type the API lists (`remesh`), its 0.8 name (`rigging`, `repair-printability`) or
    // its command name (`print.repair`), with the two stages of Text to 3D asked for exactly; a type
    // the API does not know comes back as a 400. The query and the cache use the type; the rows
    // still show their row name.
    const name = String(resource ?? '')
    const wanted = resource ? LIBRARY_ALIASES[name] ?? (/^text-to-3d-(?:preview|refine)$/.test(name) ? name : resourceOf(name)) : null
    if (resource && !/^[a-z0-9][a-z0-9-]*$/.test(wanted)) {
      throw Object.assign(new Error(`unsupported library resource: ${resource}`), { statusCode: 400 })
    }
    const resources = wanted ? [wanted] : LIBRARY_RESOURCES
    const who = account()
    if (who !== turn) { cache.clear(); turn = who }
    const key = `${resources.join(',')}|${clamped}`
    const hit = cache.get(key)
    if (!refresh && hit && now() - hit.at < ttlMs) return hit.data
    const keep = (data) => {
      if (who !== null && account() === who) cache.set(key, { at: now(), data })
      return data
    }

    // The largest page leaves enough after the type and expiry filters; one row asks the API for
    // its type alone, so other tasks cannot push it off the page.
    const out = await cli(['tasks', 'list', '--page-size', '100', ...(wanted ? ['--type', wanted] : [])]).catch((err) => ({ ok: false, error: { message: String(err?.message ?? err) } }))
    // Not kept: with a sign-in the host still holds, a refused token is soon a renewed one.
    if (isAuthError(out)) return { authenticated: false, items: [], retentionDays: RETENTION_DAYS }
    if (out?.ok === false && out.error?.code === 'validation' && out.error?.http_status !== 403) {
      throw Object.assign(new Error(`unsupported library resource: ${resource}`), { statusCode: 400 })
    }
    if (!out?.ok || !Array.isArray(out.result?.data)) {
      throw Object.assign(new Error(out?.error?.message ?? 'the Meshy CLI could not list tasks'), { statusCode: 502 })
    }

    const at = now()
    const seen = new Set()
    const items = []
    const listItems = out.result.data
    for (const rawItem of listItems) {
      const v = viewOf(rawItem)
      const resName = resourceOf(v?.type)
      const kept = wanted ? typeMatches(v?.type, wanted) : resources.includes(resName)
      if (!v?.taskId || seen.has(v.taskId) || !kept) continue
      const expiresAt = expiryOf(v)
      if (expiresAt !== null && expiresAt <= at) continue
      const kind = outputKind(v) ?? kindOfResource(resName)
      // The library leaves out tasks with nothing to show; a query for one type keeps them, since
      // that is what it asked for (a printability report has only its report).
      if (kind === 'none' && !wanted) continue
      seen.add(v.taskId)
      items.push({
        resource: resName,
        kind,
        taskId: v.taskId,
        status: v.status,
        progress: v.progress,
        name: v.name,
        prompt: v.prompt,
        type: v.type,
        createdAt: v.createdAt,
        finishedAt: v.finishedAt,
        expiresAt,
        credits: v.credits,
        thumbnail: v.thumbnail,
        model: Boolean(v.glb || v.printFile),
        withheld: v.withheld,
        variants: v.variants,
        formats: v.formats,
        ...(v.motion ? { motion: v.motion } : {}),
      })
    }

    items.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0) || (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0))
    return keep({ authenticated: true, items: items.slice(0, clamped), retentionDays: RETENTION_DAYS })
  }

  function clear() {
    cache.clear()
  }

  return { list, clear }
}

/**
 * Bounded workspace walk of `.glb` files (max 200 files, max depth 6, skipping dependency/build
 * and hidden dirs except `.meshy/models`), never following symlinks, sorted newest first.
 */
export async function listModels(cwd) {
  if (typeof cwd !== 'string' || !cwd) return []
  let root
  try {
    root = await realpath(cwd)
  } catch {
    return []
  }
  const seen = new Set()
  const files = []
  let dirs = 0

  const visit = async (dir, rel, depth) => {
    if (++dirs > MAX_DIRS) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const path = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isFile() && GLB_RE.test(entry.name)) {
        if (!seen.has(path)) { seen.add(path); files.push(path) }
      } else if (entry.isDirectory() && depth < MAX_DEPTH && !entry.name.startsWith('.') && !SKIP_DIRS.has(entry.name)) {
        await visit(join(dir, entry.name), path, depth + 1)
      }
    }
  }

  await visit(root, '', 0)
  // Also include .meshy/models (the one hidden folder allowed by contract).
  try {
    const meshyModels = join(root, ...MESHY_MODELS_DIR)
    const entries = await readdir(meshyModels, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isSymbolicLink() && entry.isFile() && GLB_RE.test(entry.name)) {
        const path = `${MESHY_MODELS_DIR.join('/')}/${entry.name}`
        if (!seen.has(path)) { seen.add(path); files.push(path) }
      }
    }
  } catch {
    // No .meshy/models directory yet.
  }

  const models = (await Promise.all(files.map(async (file) => {
    const info = await stat(join(root, ...file.split('/'))).catch(() => null)
    if (!info?.isFile()) return null
    return { file, size: info.size, mtimeMs: Math.round(info.mtimeMs) }
  }))).filter(Boolean)

  models.sort((a, b) => b.mtimeMs - a.mtimeMs || a.file.localeCompare(b.file))
  return models.slice(0, MAX_MODELS)
}

function isInsideRoot(root, candidate) {
  return candidate === root || candidate.startsWith(root.endsWith(sep) ? root : root + sep)
}

/**
 * Resolve an existing file inside `workspace` with `realpath` containment checking.
 * Refuses path traversal, null bytes, symlinks escaping `workspace`, and disallowed extensions.
 */
export async function resolveWorkspaceFile(workspace, inputPath, { allowedExts } = {}) {
  if (typeof workspace !== 'string' || !workspace) throw Object.assign(new Error('workspace is unavailable'), { statusCode: 400 })
  if (typeof inputPath !== 'string' || !inputPath.trim() || inputPath.includes('\0')) {
    throw Object.assign(new Error('invalid file path'), { statusCode: 400 })
  }
  const root = await realpath(workspace)
  const candidate = isAbsolute(inputPath) ? resolve(inputPath) : resolve(root, inputPath)
  if (!isInsideRoot(root, candidate)) {
    throw Object.assign(new Error('file path escapes the session workspace'), { statusCode: 400 })
  }
  let real
  try {
    real = await realpath(candidate)
  } catch {
    throw Object.assign(new Error(`file not found: ${inputPath}`), { statusCode: 404 })
  }
  if (!isInsideRoot(root, real) || real === root) {
    throw Object.assign(new Error('file path escapes the session workspace'), { statusCode: 400 })
  }
  const info = await stat(real)
  if (!info.isFile()) throw Object.assign(new Error('path is not a regular file'), { statusCode: 400 })
  const ext = extname(real).toLowerCase()
  if (allowedExts && !allowedExts.has(ext)) {
    throw Object.assign(new Error(`unsupported file extension: ${ext || '(none)'}`), { statusCode: 400 })
  }
  const rel = relative(root, real).split(sep).join('/')
  return { root, abs: real, rel, size: info.size }
}

/**
 * Stream a local model file (GLB, 3MF, FBX, OBJ, STL) from the session workspace with strict
 * realpath + size checking.
 */
export async function serveWorkspaceModel(workspace, relFile, { max = MAX_GLB } = {}) {
  const { abs, size } = await resolveWorkspaceFile(workspace, relFile, { allowedExts: MODEL_EXTS })
  if (size > max) {
    throw Object.assign(new Error('the model is too large to preview'), { statusCode: 413, tooLarge: size })
  }
  const stream = Readable.toWeb(createReadStream(abs))
  return new Response(stream, {
    headers: { 'content-type': modelType(abs), 'cache-control': 'no-store' },
  })
}

const MODEL_TYPES = { '.3mf': 'model/3mf', '.fbx': 'application/octet-stream', '.obj': 'model/obj', '.stl': 'model/stl', '.mp4': 'video/mp4' }
const modelType = (name) => MODEL_TYPES[(/\.[^./\\?]+(?=$|\?)/.exec(name)?.[0] ?? '').toLowerCase()] ?? 'model/gltf-binary'

/**
 * Fetch a GLB (or 3MF) from Meshy's asset hosts as a byte stream, refusing anything over `max` bytes.
 * `signal` ends the download early. With `withSize`, the CDN's declared size goes along in `x-model-size`, so the page can show how far the
 * download is: dsh compresses what a plugin route answers and drops its content-length.
 * Resolves to a Response for the browser, or throws.
 */
export async function fetchModel(url, { max = MAX_GLB, fetchImpl = fetch, timeoutMs = 120_000, withSize = false, signal } = {}) {
  const target = assetUrl(url)
  if (!target) throw Object.assign(new Error('not a Meshy asset URL'), { statusCode: 400 })
  // `signal` is the page's request: when the page lets go (its layer closed), the CDN download stops too.
  const res = await fetchImpl(target, { signal: signal ? AbortSignal.any([AbortSignal.timeout(timeoutMs), signal]) : AbortSignal.timeout(timeoutMs) })
  if (!res.ok || !res.body) throw Object.assign(new Error(`the model download failed (HTTP ${res.status})`), { statusCode: 502 })
  const declared = Number(res.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > max) {
    throw Object.assign(new Error('the model is too large to preview'), { statusCode: 413, tooLarge: declared })
  }
  let seen = 0
  const capped = res.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      seen += chunk.byteLength
      if (seen > max) controller.error(new Error('the model is too large to preview'))
      else controller.enqueue(chunk)
    },
  }))
  const headers = { 'content-type': modelType(new URL(target).pathname), 'cache-control': 'no-store' }
  // Only when the bytes pass through as the host sent them (fetch unpacks a compressed body).
  if (withSize && declared > 0 && !res.headers.get('content-encoding')) headers['x-model-size'] = String(declared)
  return new Response(capped, { headers })
}

/** A Showcase work's folder on Meshy's CDN and its models there, by the id the page sends for one (`variant`). */
const showcaseWork = (dir, models = { full: 'model-full.glb' }) => ({ dir, models: new Map(Object.entries(models)) })

/**
 * The Showcase works that have a model, by the id the page sends, with their folder on Meshy's CDN and the models in
 * it; most have one, the old woman one per mood. The page names a work and a model, never an address, so this route
 * fetches nothing else. Fetched here because the CDN sends no CORS header for that folder. The models are the
 * originals, as delivered (82–221 MB); a folder's model.glb, a lighter copy under 10 MB, is not used.
 */
export const WORK_MODELS = new Map([
  ['mouseRanger', showcaseWork('mouse-ranger')],
  ['girlKnight', showcaseWork('girl-knight')],
  ['poetMerman', showcaseWork('poet-merman')],
  ['oldWoman', showcaseWork('old-woman', { xi: 'model-full.glb', nu: 'model-nu.glb', ai: 'model-ai.glb', le: 'model-le.glb' })],
  ['gildedOwl', showcaseWork('gilded-owl')],
  ['jadeDisc', showcaseWork('jade-disc')],
])
/**
 * One of a Showcase work's models on the CDN of `site` ('cn' or else global): the one named `variant`, or its first
 * when none is named. Null for a work or a model not listed.
 */
export function workModelUrl(work, site, variant) {
  const entry = WORK_MODELS.get(work)
  const file = !entry ? undefined : variant == null ? entry.models.values().next().value : entry.models.get(variant)
  if (!file) return null
  return `https://cdn.${site === 'cn' ? 'meshy.cn' : 'meshy.ai'}/meshy-connectors/dsh/works/${entry.dir}/${file}`
}

/**
 * The Showcase works without a model, whose preview plays the turntable in high quality, framed as the light one
 * (demo-hd.mp4, 2–17 MB; demo-full.mp4 beside it is the file as delivered, not used).
 * The page takes it whole through here before it plays it: a paused video only buffers its first seconds, and the
 * CDN sends no CORS header for the page to fetch it itself.
 */
export const WORK_FILMS = new Map([
  ['iceQueen', 'ice-queen'],
  ['ladyM', 'lady-m'],
  ['goblinKid', 'goblin-kid'],
  ['detectiveRoom', 'detective-room'],
  ['zenCorner', 'zen-corner'],
])

/** A Showcase work's film on the CDN of `site` ('cn' or else global), or null for a work without one. */
export function workFilmUrl(work, site) {
  const dir = WORK_FILMS.get(work)
  if (!dir) return null
  return `https://cdn.${site === 'cn' ? 'meshy.cn' : 'meshy.ai'}/meshy-connectors/dsh/works/${dir}/demo-hd.mp4`
}

// ---------------------------------------------------------------------------
// Asset index
// ---------------------------------------------------------------------------

/** Serialize index writes per workspace so concurrent jobs never lose each other's entries. */
const indexLocks = new Map()

function indexPath(root) {
  return join(root, ...ASSET_INDEX)
}

async function rootOf(workspace) {
  if (typeof workspace !== 'string' || !workspace) return null
  return realpath(workspace).catch(() => null)
}

const OPTIONAL_FACTS = ['prompt', 'stage', 'callId', 'jobId', 'input']

/** The optional string facts an index entry may carry (the submitting call, its job, the prompt, its input picture). */
function optionalFacts(entry) {
  const out = {}
  for (const key of OPTIONAL_FACTS) {
    const value = text(entry?.[key])
    if (value) out[key] = key === 'prompt' ? value.slice(0, 800) : value.slice(0, 200)
  }
  return out
}

/**
 * The asset index of a workspace: `{ [taskId]: { resource, kind, title, file, files, createdAt } }`,
 * plus `prompt`, `stage`, `callId`, `jobId` and `input` (the workspace picture it started from)
 * when the task was submitted here.
 */
export async function readAssetIndex(workspace) {
  const root = await rootOf(workspace)
  if (!root) return {}
  try {
    const raw = JSON.parse(await readFile(indexPath(root), 'utf8'))
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out = {}
    for (const [id, entry] of Object.entries(raw)) {
      if (!TASK_ID.test(id) || !entry || typeof entry !== 'object') continue
      out[id] = {
        resource: text(entry.resource),
        kind: ASSET_KINDS.has(entry.kind) ? entry.kind : null,
        title: text(entry.title),
        file: text(entry.file),
        files: Array.isArray(entry.files) ? entry.files.filter((f) => typeof f === 'string') : [],
        createdAt: num(entry.createdAt),
        ...optionalFacts(entry),
      }
    }
    return out
  } catch {
    return {}
  }
}

/**
 * Record (or update) the files a task saved, atomically (temp file + rename), keeping the newest
 * 500 entries. Never throws: the index is a convenience, the files are already on disk.
 */
export async function recordAsset(workspace, taskId, entry, { now = Date.now } = {}) {
  const root = await rootOf(workspace)
  if (!root || typeof taskId !== 'string' || !TASK_ID.test(taskId)) return null
  const previous = indexLocks.get(root) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(async () => {
    const index = await readAssetIndex(root)
    const prior = index[taskId] ?? {}
    // Every file any call saved for the task, the newest last.
    const added = Array.isArray(entry?.files) ? entry.files.filter((f) => typeof f === 'string' && f) : []
    const files = [...new Set([...(prior.files ?? []), ...added])].slice(-MAX_FILES)
    // A finished output is never downgraded to "nothing" by a later, emptier read, and the kind of
    // a saved file (`fileKind`) counts only while the task's own output has not said: without a
    // read of the task, the first saved file sets it (a thumbnail saved first makes it a picture).
    const kind = ASSET_KINDS.has(entry?.kind) && !(entry.kind === 'none' && prior.kind && prior.kind !== 'none')
      ? entry.kind
      : (prior.kind ?? (entry?.fileKind === 'model' || entry?.fileKind === 'image' ? entry.fileKind : null))
    const merged = {
      resource: text(entry?.resource) ?? prior.resource ?? null,
      kind,
      // A task keeps the name it was submitted with; a later wait or get never renames it.
      title: prior.title ?? text(entry?.title) ?? null,
      // The file the Studio opens: the most previewable one saved, the newest on a tie.
      file: [text(entry?.file), prior.file, ...[...files].reverse()].reduce(
        (best, f) => (f && (best === null || fileRank(f) < fileRank(best)) ? f : best),
        null,
      ),
      files,
      createdAt: num(prior.createdAt) ?? num(entry?.createdAt) ?? now(),
      ...optionalFacts(prior),
      ...optionalFacts(entry),
    }
    index[taskId] = merged
    const kept = Object.entries(index)
      .sort((a, b) => (b[1].createdAt ?? 0) - (a[1].createdAt ?? 0))
      .slice(0, MAX_ASSETS)
    const path = indexPath(root)
    await mkdir(dirname(path), { recursive: true })
    const tmp = `${path}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
    await writeFile(tmp, `${JSON.stringify(Object.fromEntries(kept), null, 1)}\n`, { mode: 0o600 })
    await rename(tmp, path)
    return merged
  })
  const settled = next.catch(() => null)
  indexLocks.set(root, settled)
  settled.finally(() => { if (indexLocks.get(root) === settled) indexLocks.delete(root) })
  return settled
}
