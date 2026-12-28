// Native Cordis tools for Meshy. `meshy` runs the bundled Meshy CLI with the agent's own
// arguments, unchanged: a command that spends credits asks the user first (with the agent's
// estimate and the current balance) unless the user set the chat to Full access, where its card
// says so each time the chat's credits (as Meshy charged them, or the estimate until it reports
// the charge) reach another 100. One that deletes a task asks the same way. One that may run for
// minutes (`make`, a wait or a stream) runs as a dsh background job, and every command's chat card and
// Studio row come from the CLI's own JSON envelope. `meshy_sign_in` signs the user in;
// `meshy_preview_model` opens a file or task in the right-sidebar Meshy Studio. Nothing here knows
// a CLI flag or model, or a price beyond the list's top one: which commands spend credits comes
// from `meshy schema`.
import { realpath } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { positionalAfter, profileOf } from './catalog.js'
import { checkOutputPath, OUTPUT_NEEDS_WAIT } from './output-path.js'
import { createPlans, readStoredUserinfo } from './plan.js'
import {
  assetUrl,
  isReloginDownloadAuth,
  kindOfResource,
  outputKind,
  readAssetIndex,
  readJournal,
  recordAsset,
  resolveWorkspaceFile,
  resourceOf,
  sessionStateDir,
  TASK_ID,
  viewOf,
} from './tasks.js'

const REGIONS = new Set(['global', 'cn'])
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp'])
const MODEL_EXTS = new Set(['.glb', '.3mf'])
const PREVIEW_EXTS = new Set([...MODEL_EXTS, ...IMAGE_EXTS])

const MAX_ARGS = 200
const MAX_ARG = 8192
/** A paid or watching command: the CLI's own wait gives up first (600s a step by default). */
const LONG_TIMEOUT_MS = 3 * 3600_000
const SHORT_TIMEOUT_MS = 10 * 60_000
/**
 * How long the CLI lets one request of a video to motion create run, the upload included. Its own
 * 120s cuts off a large video on a slow network, and leaves unknown whether the task was made. A
 * minute under this plugin's own limit, so the CLI gives up first and reports it.
 */
const VIDEO_READ_TIMEOUT_MS = SHORT_TIMEOUT_MS - 60_000
const JOB_OUTPUT_LIMIT = 16384
const JOB_LABEL_MAX = 120
/** What the agent reads back: the CLI's envelope, compact, cut here. */
const RESULT_TEXT_MAX = 16_000
/**
 * What the skills read to learn the CLI is kept whole up to here: a command's schema, for its
 * flags, and a file of the meshy-cli skill the CLI carries (`skills read`), which the skills stop
 * on when it comes back cut.
 */
const REFERENCE_TEXT_MAX = 64_000
const REFERENCE_COMMANDS = new Set(['schema', 'skills.read'])
/** Abort reason used when a job started but the tool falls back to running inside the call. */
const FALLBACK = 'meshy-dsh: fall back to running in the tool call'
/** A Full access chat's card says so each time its spend reaches the next multiple of this. */
const FULL_ACCESS_STEP = 100
/**
 * What a Full access run with no estimate counts as until Meshy reports its charge: the most one
 * request costs on the published price list (a Creative Lab keycap build; 3D generation with every
 * surcharge also comes to 50).
 */
const UNKNOWN_ESTIMATE = 50

/** Options that would replace the user's Meshy sign-in, send it elsewhere, or print it. */
const REFUSED = /^--(?:api-key|api-key-file|base-url[a-z0-9-]*|show-token)$/
/** Options the plugin sets itself on every run. */
const OWNED_WITH_VALUE = new Set(['--format', '--workspace'])
const OWNED_FLAGS = new Set(['--json', '--no-update-check'])

const short = (value, max = 64) => {
  if (typeof value !== 'string') return null
  const clean = value.replace(/\s+/g, ' ').trim()
  if (!clean) return null
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

/**
 * The chat card's data (`result.meta`): Meshy-hosted thumbnails only, short text, and no null or
 * undefined fields. Never part of what the model reads.
 */
function cardMeta(card) {
  const clean = {}
  for (const [k, v] of Object.entries(card)) {
    if (v === undefined || v === null) continue
    if (k === 'thumbnail') {
      const safe = assetUrl(v)
      if (safe) clean.thumbnail = safe
    } else if (k === 'title' || k === 'prompt') {
      const s = short(v, 72)
      if (s) clean[k] = s
    } else {
      clean[k] = v
    }
  }
  return clean
}

function abortError(message) {
  const err = new Error(message)
  err.name = 'AbortError'
  return err
}

const isAbort = (err, signal) => err?.name === 'AbortError' || Boolean(signal?.aborted)

function getService(ctx, name) {
  if (!ctx || typeof ctx !== 'object') return undefined
  if (typeof ctx.get === 'function') return ctx.get(name)
  return ctx[name]
}

function sessionInfo(exec) {
  const header = exec?.agent?.session?.header
  const sessionId = typeof header?.id === 'string' && header.id ? header.id : null
  const workspace = typeof header?.cwd === 'string' && header.cwd ? header.cwd : null
  return { sessionId, workspace }
}

function interpretApproval(outcome) {
  if (typeof outcome === 'string') {
    return { approved: outcome === 'allowed-once' || outcome === 'allowed', code: outcome }
  }
  if (outcome && typeof outcome === 'object') {
    if (outcome.allowed === true) return { approved: true, code: 'allowed-once' }
    const tag = outcome.outcome ?? outcome.decision ?? outcome.kind ?? outcome.status
    if (tag === 'allowed-once' || tag === 'allowed') return { approved: true, code: tag }
    return { approved: false, code: typeof tag === 'string' ? tag : 'rejected' }
  }
  return { approved: false, code: 'unavailable' }
}

/**
 * The agent's argv, checked and without the options the plugin owns: it starts with the command
 * (a leading `meshy` is dropped), never replaces or prints the sign-in, never installs anything, and
 * its output format and workspace are set by the plugin. Everything else passes through as given.
 */
export function prepareArgs(args) {
  if (!Array.isArray(args) || args.length === 0) {
    throw new Error('args must be the Meshy CLI arguments as a list of strings, starting with the command (e.g. ["balance"]).')
  }
  if (args.length > MAX_ARGS) throw new Error(`args takes at most ${MAX_ARGS} items.`)
  const argv = args.map((a, i) => {
    if (typeof a !== 'string' || a.length > MAX_ARG || a.includes('\0')) throw new Error(`args[${i}] must be a string (at most ${MAX_ARG} characters).`)
    return a
  })
  if (argv[0] === 'meshy' || argv[0] === 'meshy-cli') argv.shift()
  if (!argv[0] || argv[0].startsWith('-')) {
    throw new Error('args must start with the command (e.g. ["image-to-3d", "create", ...]); put options after it.')
  }
  if (argv[0] === 'auth' && argv[1] !== 'status') {
    throw new Error('The plugin keeps the Meshy sign-in: call meshy_sign_in instead of `meshy auth`. Only `auth status` runs here.')
  }
  if (argv[0] === 'view') {
    throw new Error('The Meshy Studio is the 3D viewer here: call meshy_preview_model to open a workspace model in it. `meshy view` does not run here.')
  }
  // Both install with npm and npx into the user's home directory, outside the workspace.
  if (argv[0] === 'install' || (argv[0] === 'skills' && argv.includes('install'))) {
    throw new Error('The plugin ships the Meshy CLI and its skills and installs nothing: `install` and `skills install` do not run here. Read a skill the CLI carries with `skills read`.')
  }
  const kept = []
  let literal = false
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (literal) { kept.push(a); continue }
    if (a === '--') { literal = true; kept.push(a); continue }
    const flag = a.startsWith('--') ? a.split('=', 1)[0] : a
    if (REFUSED.test(flag)) throw new Error(`${flag} is not allowed here: the plugin runs the Meshy CLI with the user's own sign-in.`)
    if (OWNED_WITH_VALUE.has(flag)) {
      if (!a.includes('=')) i++
      continue
    }
    if (OWNED_FLAGS.has(a)) continue
    kept.push(a)
  }
  return kept
}

const IMAGE_FILE = /\.(?:png|jpe?g|webp)$/i

/** The plans' key for the sign-in a command runs as without `--profile`; a stored profile is its name. */
const SIGNED_IN = ''

const NO_OTHER_ROUTE = 'Do not download, export or convert it here any other way, including through the shell.'

/**
 * What the agent is told when a model Meshy sent without file links is not downloaded here, by the
 * account's plan (`planOf`): Free does not download it here, Starter counts each download, another
 * plan that counts them goes unnamed, and an unknown plan names none and offers no upgrade.
 */
function withheldText({ plan, unmetered }) {
  const open = 'Open the task with meshy_preview_model'
  if (unmetered === null) {
    return `This model needs to be previewed and downloaded on the Meshy website. ${open} so the user can preview it there. ${NO_OTHER_ROUTE}`
  }
  if (plan === 'free') {
    return `On the Free plan, DeepSeek Harness does not download this model. ${open} so the user can preview it on the Meshy website for free, or upgrade. ${NO_OTHER_ROUTE}`
  }
  if (plan === 'starter') {
    return `On the Starter plan each download counts toward the monthly downloads, so DeepSeek Harness does not download this model on its own. ${open}: the user can preview it on the Meshy website for free, download it there (which counts), or upgrade to Pro, whose downloads are not counted. ${NO_OTHER_ROUTE}`
  }
  return `The account's plan counts each download of this model, so DeepSeek Harness does not download it. ${open}: the user can preview it on the Meshy website for free, download it there (which counts), or upgrade. ${NO_OTHER_ROUTE}`
}

const SIGN_IN_AGAIN = 'Meshy refused the download: this sign-in lacks the permission to download files. Call meshy_sign_in to sign in again, then run the download again.'

/** A command's `-o` path (the last one given), and its other arguments. */
function splitOutput(argv) {
  const args = []
  let path
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--') { args.push(...argv.slice(i)); break }
    if (a === '-o' || a === '--output') path = argv[++i]
    else if (a.startsWith('-o') || a.startsWith('--output=')) path = a.replace(/^(-o=?|--output=)/, '')
    else args.push(a)
  }
  return { args, path }
}

// With -o the CLI can request a counted download as soon as generation finishes.
// Keep that step separate until the final task says which files it can deliver.
function outputOfRun({ argv, creates, paid }) {
  const direct = argv[0] === 'download'
  const reads = argv[0] === 'tasks' && ['get', 'wait', 'stream'].includes(positionalAfter(argv, 0)[0])
  const paidCreate = creates && paid && argv[0] !== 'creative-lab'
  if (!reads && !direct && !paidCreate) return
  const { args, path } = paidCreate ? scanCreateFlags(argv) : splitOutput(argv)
  if (!path) return
  if (!direct) return { args, path }
  const assets = args.flatMap((a, i) => a === '--asset' ? [args[i + 1]] : a.startsWith('--asset=') ? [a.slice(8)] : [])
  if (assets.length && assets.every((key) => key === 'thumbnail_url' || key === 'alpha_thumbnail_url') && !args.some((a) => /^--all(?:=|$)/.test(a))) return
  const taskId = positionalAfter(args, 0)[0]
  if (!TASK_ID.test(taskId ?? '')) throw new Error('Specify a Meshy task id to check download access.')
  return { taskId }
}

const BOOL_ON = new Set(['1', 't', 'T', 'TRUE', 'true', 'True'])
const BOOL_OFF = new Set(['0', 'f', 'F', 'FALSE', 'false', 'False'])
/**
 * Boolean options of the CLI and its create commands that never consume the next argument as a
 * value, so a switch like `--enable-pbr` before `--wait` or `--operation-id` does not hide it.
 */
const CREATE_SWITCHES = new Set([
  '--dry-run', '--wait', '--help', '-h', '--version', '-V', '--no-update-check', '--debug', '--all', '--list',
  '--add-low-poly', '--alpha-thumbnail', '--auto-polycount', '--auto-size', '--color-mapping',
  '--connectors', '--enable-pbr', '--generate-multi-view', '--image-enhancement', '--include-fingers',
  '--include-result-json', '--keep-texture', '--moderation', '--multi-view-thumbnails',
  '--remove-background', '--remove-base', '--remove-lighting', '--save-pre-remeshed-model',
  '--should-generate-model', '--should-remesh', '--should-texture',
])

/**
 * Resolve effective `-o`/`--output`, `--wait`, `--operation-id`, and the remaining arguments (with
 * only real output-option tokens removed) in one pass over the original argv as the CLI's pflag
 * parser reads them: stop at `--`, last occurrence wins, `=` attaches a value inline, and a
 * non-boolean option without `=` consumes the next token as its value so a value like
 * `--prompt "-ocean wave"` or `--name -ocean` is never mistaken for `-o` or `--wait`.
 */
function scanCreateFlags(argv) {
  const args = []
  let wait = 'off'
  let operationId = null
  let path
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--') {
      args.push(...argv.slice(i))
      break
    }
    if (!a.startsWith('-') || a === '-') {
      args.push(a)
      continue
    }
    if (a === '-o' || a === '--output') {
      path = argv[++i]
      continue
    }
    if (a.startsWith('-o') || a.startsWith('--output=')) {
      path = a.replace(/^(-o=?|--output=)/, '')
      continue
    }
    args.push(a)
    const eq = a.indexOf('=')
    const name = eq < 0 ? a : a.slice(0, eq)
    const hasEq = eq >= 0
    const inlineVal = hasEq ? a.slice(eq + 1) : null
    if (name === '--wait') {
      const val = hasEq ? inlineVal : 'true'
      wait = BOOL_ON.has(val) ? 'on' : BOOL_OFF.has(val) ? 'off' : 'unsure'
      continue
    }
    if (name === '--operation-id') {
      if (hasEq) operationId = inlineVal
      else if (i + 1 < argv.length) {
        operationId = argv[++i]
        args.push(operationId)
      } else {
        operationId = null
      }
      continue
    }
    if (!hasEq && !CREATE_SWITCHES.has(name) && i + 1 < argv.length) {
      args.push(argv[++i])
    }
  }
  return { args, wait, operationId, path }
}

/**
 * Refuse, before the user is asked, a paid create whose `-o` the CLI would refuse before it spends:
 * one that does not wait, or a path a new task's files cannot be saved at. An `--operation-id`
 * already in this chat's journal sends nothing, and its download decides what it may replace.
 */
async function checkCreateOutput({ argv, workspace, sessionId, display }) {
  const { wait, operationId, path } = scanCreateFlags(argv)
  if (!path) return
  try {
    if (argv[0] !== 'make' && wait !== 'on') throw new Error(OUTPUT_NEEDS_WAIT)
    if (operationId) {
      const journal = await readJournal(join(sessionStateDir(workspace, sessionId), 'operations'), { limit: Infinity })
      if (journal.some((record) => record.operationId === operationId)) return
    }
    await checkOutputPath(workspace, path, { make: argv[0] === 'make' })
  } catch (err) {
    throw new Error(`${err.message}. ${display} did not run (0 credits spent).`)
  }
}

/** The task a delete names: the argument after its verb, or the end of the path `api DELETE` takes. */
function deletedTask(argv) {
  const words = positionalAfter(argv, 0)
  const verb = words.indexOf('delete')
  const id = argv[0] === 'api' ? words[1]?.split(/[?#]/)[0].split('/').filter(Boolean).at(-1) : verb < 0 ? null : words[verb + 1]
  return TASK_ID.test(id ?? '') ? id : null
}

/**
 * The creates the Free plan has with a browser sign-in, whose models the Meshy website then shows
 * and previews for free (`make` runs one of them). It refuses other creates.
 */
const NEW_MODEL = new Set(['text-to-3d', 'image-to-3d'])
/** What makes no model: pictures, checks and motion clips. */
const NO_MODEL = /(?:^|-)(?:image|check|analyze|motion)$/

/**
 * What a paid command makes, for the Free plan's line on its approval: 'new' for a model of
 * `NEW_MODEL`, 'model' for any other (several images to one model, a rig, a retexture), null for
 * anything else. A Creative Lab stage saves its own files.
 */
function modelMade({ argv, resource }) {
  if (argv[0] === 'make') return 'new'
  if (argv[0] === 'creative-lab') return null
  let made = resource
  if (argv[0] === 'api') {
    const [method, path] = positionalAfter(argv, 0)
    const at = /^(?:\/openapi)?\/v2\/([a-z0-9/-]+?)\/?(?:[?#]|$)/.exec(path?.trim() ?? '')
    if (method?.toUpperCase() !== 'POST' || !at) return null
    made = resourceOf(at[1].replaceAll('/', '.'))
  }
  if (!made || NO_MODEL.test(made)) return null
  return NEW_MODEL.has(made) ? 'new' : 'model'
}

/** `make` options that take a value, so their value is not the prompt or image. */
const MAKE_VALUE_FLAGS = new Set(['-o', '--output', '--timeout', '--max-credits', '--profile'])

/**
 * The workspace picture a create starts from (`make ./photo.png`, `--image-url`, the first
 * `--image-urls`), shown behind its progress in the Studio; null for a prompt or a URL.
 */
export function inputImageOf(argv) {
  let image
  if (argv[0] === 'make') {
    for (let i = 1; i < argv.length; i++) {
      const a = argv[i]
      if (a === '--') { image = argv[i + 1]; break }
      if (a.startsWith('-')) {
        if (MAKE_VALUE_FLAGS.has(a)) i++
        continue
      }
      image = a
      break
    }
  } else {
    for (let i = 1; i < argv.length && image === undefined; i++) {
      const a = argv[i]
      for (const flag of ['--image-url', '--image-urls']) {
        if (a === flag) image = argv[i + 1]
        else if (a.startsWith(`${flag}=`)) image = a.slice(flag.length + 1)
      }
    }
  }
  return typeof image === 'string' && IMAGE_FILE.test(image) && !/^[a-z][\w+.-]*:/i.test(image) ? image : null
}

/** `meshy make 'a red fox'`: how the command reads in the approval and card. */
export function displayOf(argv) {
  const quote = (a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`)
  return ['meshy', ...argv.map(quote)].join(' ')
}

/**
 * The task Meshy took from this call's own create, from its envelope: an accepted submission with
 * a task id (`make` reports one too), even when a later step failed, but never one the CLI replayed
 * from its journal for a repeated `--operation-id` (`replayed`) or quoted while refusing a request
 * that conflicts with an earlier operation (`operation_conflict`). Null otherwise.
 */
export function acceptedTask(env) {
  const sub = env?.result?.submission
  if (!sub || typeof sub !== 'object' || sub.state !== 'accepted' || sub.replayed || typeof sub.task_id !== 'string' || !TASK_ID.test(sub.task_id)) return null
  if (env.error?.code === 'operation_conflict') return null
  return sub.task_id
}

/**
 * The tasks a command ran, by id, from the places the CLI's envelope reports them: a create's
 * `submission` (marked `submitted`), the `task_id` of `make`, `tasks wait`, `download` and a
 * delete (a download reports the task's `type` and `status` beside it), and the `task` object
 * (whose id is `id`; marked `snapshot`, the only one that holds the task's output). A `list`
 * names other tasks in `data` and is left out. `resource` is the command's own task resource, for
 * the records whose task type does not say it.
 */
export function collectTasks(result, resource = null) {
  const found = new Map()
  const add = (v, fallback = null, mark = null) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return
    const id = typeof v.task_id === 'string' ? v.task_id : typeof v.id === 'string' ? v.id : null
    if (!id || !TASK_ID.test(id)) return
    const prior = found.get(id)
    found.set(id, { ...(fallback ? { resource: fallback } : {}), ...prior, ...v, task_id: id, ...(mark ? { [mark]: true } : {}) })
  }
  if (!result || typeof result !== 'object') return []
  add(result.submission, resource, 'submitted')
  if (typeof result.task_id === 'string') {
    const facts = { task_id: result.task_id }
    for (const key of ['type', 'status']) if (typeof result[key] === 'string') facts[key] = result[key]
    add(facts, resource)
  }
  add(result.task, resource, 'snapshot')
  return [...found.values()]
}

/** The files the CLI wrote (`downloads.files` with status written), wherever its result puts them. */
export function collectFiles(result) {
  const paths = []
  const walk = (v, depth) => {
    if (!v || typeof v !== 'object' || depth > 6) return
    if (Array.isArray(v)) {
      for (const x of v.slice(0, 50)) walk(x, depth + 1)
      return
    }
    if (Array.isArray(v.files) && ('metadata_path' in v || 'state' in v)) {
      for (const f of v.files) {
        if (f?.status === 'written' && typeof f.path === 'string' && !paths.includes(f.path)) paths.push(f.path)
      }
    }
    for (const [k, x] of Object.entries(v)) {
      if (k !== 'raw' && k !== 'response' && k !== 'files') walk(x, depth + 1)
    }
  }
  walk(result, 0)
  return paths
}

/** Workspace-relative POSIX paths of the files inside the workspace; others are left out. */
async function inWorkspace(workspace, paths) {
  const roots = [workspace]
  try {
    const real = await realpath(workspace)
    if (real !== workspace) roots.unshift(real)
  } catch {
    // The workspace path as given.
  }
  const out = []
  for (const p of paths) {
    for (const root of roots) {
      const rel = relative(root, resolve(root, p))
      if (rel && !rel.startsWith('..') && !isAbsolute(rel)) {
        const posix = rel.split(sep).join('/')
        if (!out.includes(posix)) out.push(posix)
        break
      }
    }
  }
  return out
}

const kindOfFile = (file) => {
  const ext = extname(file).toLowerCase()
  return MODEL_EXTS.has(ext) ? 'model' : IMAGE_EXTS.has(ext) ? 'image' : 'file'
}

/**
 * The compact envelope the agent reads, cut at RESULT_TEXT_MAX (REFERENCE_TEXT_MAX for a schema or
 * a skill file).
 */
function envelopeText(env) {
  const max = REFERENCE_COMMANDS.has(env?.command) ? REFERENCE_TEXT_MAX : RESULT_TEXT_MAX
  let text
  try {
    const { timedOut: _t, ...body } = env ?? {}
    text = JSON.stringify(body)
  } catch {
    text = String(env?.error?.message ?? 'the Meshy CLI printed no result')
  }
  return text.length > max ? `${text.slice(0, max)}… (cut; ${text.length} characters)` : text
}

/** The name the asset index has for the first task id among `argv` (a `wait`/`get` on it). */
async function knownTitle(workspace, argv) {
  const ids = argv
    .map((a) => (a.startsWith('--') && a.includes('=') ? a.slice(a.indexOf('=') + 1) : a))
    .filter((a) => TASK_ID.test(a) && /\d/.test(a) && a.includes('-'))
  if (ids.length === 0) return null
  try {
    const index = await readAssetIndex(workspace)
    for (const id of ids) if (index[id]?.title) return index[id].title
  } catch {
    // No name: the call shows the agent's label.
  }
  return null
}

/**
 * Build the native Cordis tools for `meshy-dsh`.
 * `cli(argv, opts)` runs the bundled CLI and resolves to its envelope; `catalog` is the CLI's
 * resource listing (`createCatalog`). `plans` (`createPlans`) keeps each account's plan by the
 * profile a command names (SIGNED_IN without one); without it the tools keep their own, read from
 * Meshy's userinfo with the token the credentials file holds for that profile (`fetchImpl`, the
 * global fetch by default).
 */
export function createTools({ ctx, cli, catalog, signIn, events, bindProfile = () => {}, plans, fetchImpl }) {
  const accountPlans = plans ?? createPlans({ read: (key) => readStoredUserinfo(cli, key || null, { fetchImpl }) })
  /** Per Full access chat (session id): the paid runs it counts, and the next mark its card notes. */
  const fullAccessSpend = new Map()
  /** The counted run each task belongs to, by task id: the paid run that first reported it. */
  const chargedTasks = new Map()

  /** One `task` SSE event for a task a `meshy` call is running. */
  function emitTask(run, view, extra = {}) {
    const title = short(run.taskTitle ?? view?.name ?? view?.prompt, 72)
    events.emit({
      type: 'task',
      sessionId: run.sessionId,
      workspace: run.workspace,
      callId: run.callId,
      jobId: run.jobId ?? null,
      resource: view.resource ?? null,
      stage: null,
      taskId: view.taskId,
      parentTaskId: view.parentTaskId ?? null,
      kind: view.kind,
      title,
      name: title,
      status: view.status ?? 'PENDING',
      progress: view.progress ?? 0,
      thumbnail: view.thumbnail ?? null,
      ...(view.withheld ? { withheld: true } : {}),
      localFile: extra.localFile ?? null,
      ...(Array.isArray(extra.files) ? { files: extra.files } : {}),
      ...(run.input ? { input: run.input } : {}),
      credits: view.credits ?? null,
      error: view.error ?? null,
    })
  }

  /**
   * The CLI's tasks as the Studio shows them: status, progress, thumbnail, credits. Only a task
   * snapshot says what a task produced and how far it is. Without one, a submission shows the new
   * task as pending and a download of a finished task marks it done (kind unknown, so the row
   * keeps its own); any other partial answer (a download of a running task, a delete) updates
   * nothing. So a running or failed task that this chat only downloaded shows no such state: the
   * Studio polls only the tasks in this chat's journal, and the call's own card has the CLI's error.
   */
  function viewsOf(run, result) {
    return collectTasks(result, run.resource).flatMap((t) => {
      const v = viewOf(t) ?? {}
      const resource = typeof t.resource === 'string' ? t.resource : resourceOf(t.type)
      if (t.snapshot) return [{ ...v, taskId: t.task_id, resource, kind: outputKind(v) }]
      if (t.status === 'SUCCEEDED') return [{ ...v, taskId: t.task_id, resource, kind: null, progress: 100 }]
      return t.submitted ? [{ ...v, taskId: t.task_id, resource, kind: null }] : []
    })
  }

  /**
   * A task seen for the first time: index it so its Studio row knows the call that ran it. Only
   * the call that submitted a task names it; a `wait` or `get` keeps the name it has.
   */
  async function remember(run, view) {
    const before = run.seen.get(view.taskId)
    run.seen.set(view.taskId, view)
    // Seen before: only what it produced is new, once it has finished.
    if (before && ((before.kind && before.kind !== 'none') || !view.kind || view.kind === before.kind)) return
    try {
      await recordAsset(run.workspace, view.taskId, before ? { kind: view.kind } : {
        resource: view.resource,
        kind: view.kind,
        title: run.creates ? run.taskTitle ?? short(view.name ?? view.prompt, 72) : null,
        // The Studio row links to the call that submitted the task, never a later wait on it.
        ...(run.creates ? { callId: run.callId, ...(run.jobId ? { jobId: run.jobId } : {}) } : {}),
        ...(run.creates && run.input ? { input: run.input } : {}),
      })
    } catch {
      // The index is a convenience; the journal still lists the task.
    }
  }

  /**
   * What Meshy charged for a task (`consumed_credits`, already on a create's own answer and lowered
   * by a refund), for the counted Full access run it belongs to. A task a counted run reports is
   * one it created; any later call that reads it (a wait, a stream) brings its newer charge. A read
   * with no charge keeps the one already known.
   */
  function noteCharge(run, view) {
    let spend = chargedTasks.get(view.taskId)
    if (!spend && run.spend) {
      spend = run.spend
      chargedTasks.set(view.taskId, spend)
    }
    if (!spend) return
    const known = spend.charges.get(view.taskId)
    spend.charges.set(view.taskId, typeof view.credits === 'number' ? view.credits : known ?? null)
  }

  /** A run's CLI is done: its last tasks' charges, and it creates no more tasks. */
  function ended(run, result) {
    for (const view of viewsOf(run, result)) noteCharge(run, view)
    if (run.spend) run.spend.open = false
  }

  /** One streamed CLI event: update the card and Studio rows of the tasks it names. */
  function observe(run, envelope, job) {
    for (const view of viewsOf(run, envelope?.result)) {
      noteCharge(run, view)
      const sig = `${view.status}|${view.progress}|${view.thumbnail ?? ''}`
      if (run.lastSig.get(view.taskId) === sig) continue
      run.lastSig.set(view.taskId, sig)
      void remember(run, view)
      emitTask(run, view)
      if (job) {
        const pct = Number.isFinite(view.progress) ? Math.round(view.progress) : 0
        try {
          job.updateProgress?.(`${view.status ?? 'PENDING'} ${pct}%`)
        } catch {
          // Progress is best-effort.
        }
      }
    }
  }

  /**
   * What the agent is told in place of a failed download's message when Meshy refused it for the
   * plan or the sign-in; null for any other failure. A plan refusal means the kept plan was stale:
   * it is read again, and one that still says downloads go uncounted is taken as one that counts
   * them. The download is not tried again.
   */
  async function refusedDownload(key, env, signal) {
    if (isReloginDownloadAuth(env)) return { skipped: false, message: SIGN_IN_AGAIN }
    if (env?.error?.code !== 'credit') return null
    const plan = await accountPlans.get(key, { fresh: true, signal })
    return { skipped: true, message: withheldText({ plan: plan.unmetered === true ? null : plan.plan, unmetered: false }) }
  }

  /** Run the CLI for one call. Resolves to its envelope; rejects only on abort or a spawn failure. */
  async function execute(run, signal, job) {
    const output = outputOfRun(run)
    if (output && profileOf(run.argv) === null) throw new Error('Specify one Meshy profile to check download access.')
    const account = run.profile ? [`--profile=${run.profile}`] : []
    const key = run.profile ?? SIGNED_IN
    const options = {
      cwd: run.workspace,
      workspace: run.workspace,
      extraEnv: {
        DSH_MESHY_STATE_DIR: sessionStateDir(run.workspace, run.sessionId),
        ...(run.resource === 'video-to-motion' && run.verb === 'create' ? { MESHY_READ_TIMEOUT_MS: String(VIDEO_READ_TIMEOUT_MS) } : {}),
      },
      timeoutMs: run.long ? LONG_TIMEOUT_MS : SHORT_TIMEOUT_MS,
      signal,
    }
    if (output?.taskId) {
      const check = await cli(['tasks', 'get', output.taskId, ...account], options)
      const view = check?.ok && viewOf(check.result?.task)
      if (!view) throw new Error(check?.error?.message ?? 'Could not check download access. Try again.')
      // A plan whose downloads go uncounted downloads it as any other: the CLI asks Meshy for its links.
      if (view.withheld) {
        const plan = await accountPlans.get(key, { signal })
        if (plan.unmetered !== true) throw new Error(withheldText(plan))
      }
    }
    const env = await cli(output?.args ?? run.argv, {
      ...options,
      stream: run.long,
      onEvent: (e) => observe(run, e, job),
      onStderrLine: job ? (line) => {
        try {
          job.append?.(`${line}\n`)
        } catch {
          // job_output is best-effort.
        }
      } : undefined,
    })
    if (output?.taskId && !env?.ok) {
      const refused = await refusedDownload(key, env, signal)
      return refused ? { ...env, error: { ...env.error, message: refused.message } } : env
    }
    if (!output?.path || !env?.ok) return env
    const view = viewOf(env.result?.task)
    if (view?.status !== 'SUCCEEDED' || !TASK_ID.test(view.taskId ?? '')) return env
    const skipped = (message) => ({ ...env, result: { ...env.result, downloads: { state: 'skipped', message } } })
    if (view.withheld) {
      const plan = await accountPlans.get(key, { signal })
      if (plan.unmetered !== true) return skipped(withheldText(plan))
    }
    const saved = await cli(['download', view.taskId, ...account, '-o', output.path], options)
    const refused = saved.ok ? null : await refusedDownload(key, saved, signal)
    if (refused?.skipped) return skipped(refused.message)
    return {
      ...env, ok: saved.ok, error: refused ? { ...saved.error, message: refused.message } : saved.error,
      result: { ...env.result, downloads: saved.result?.downloads },
    }
  }

  /**
   * The host reads a task this call created with the profile it named (its name only), bound only
   * on the call's own envelope showing Meshy took the create (`acceptedTask`), also the one the CLI
   * prints when a wait is stopped. A profile the plugin cannot read for certain (`profileOf`: after
   * an option that may take it as its value) and a wait stopped before the CLI printed its result
   * bind nothing: the Studio reads that task with the active sign-in, and the agent's follow-up and
   * download still take the call's arguments.
   */
  function bindAccepted(run, env) {
    const taskId = run.creates && run.profile ? acceptedTask(env) : null
    if (taskId) bindProfile(taskId, run.profile)
  }

  /**
   * A stopped run: the result the CLI printed on its way out binds the task Meshy took. The stop
   * notice and the rows stay as the run left them.
   */
  function stopped(run, err) {
    ended(run, err?.envelope?.result)
    if (err?.envelope) bindAccepted(run, err.envelope)
  }

  /**
   * After the CLI exits: final rows, index and open the saved files, and the call's result. A call
   * answered here (not a job's) is the first card to show its Full access notice, so its own
   * charge counts by then.
   */
  async function settle(run, env) {
    bindAccepted(run, env)
    ended(run, env?.result)
    if (run.spend && run.inline) run.fullAccessSpent = fullAccessMark(run.sessionId)
    const views = viewsOf(run, env?.result)
    const files = await inWorkspace(run.workspace, collectFiles(env?.result))
    const primary = files.find((f) => kindOfFile(f) === 'model') ?? files.find((f) => kindOfFile(f) === 'image') ?? files[0] ?? null
    // Saved files belong to the last task the command reports (make: the final stage).
    const owner = [...views].reverse().find((v) => v.status === 'SUCCEEDED') ?? views.at(-1) ?? null
    for (const view of views) {
      await remember(run, view)
      emitTask(run, view, view === owner ? { localFile: primary, files } : {})
    }
    const route = { sessionId: run.sessionId, workspace: run.workspace }
    let savedTitle = null
    if (files.length > 0) {
      const kind = primary ? kindOfFile(primary) : 'file'
      let title = run.taskTitle ?? short(owner?.name ?? owner?.prompt, 72) ?? null
      if (owner) {
        try {
          const saved = await recordAsset(run.workspace, owner.taskId, {
            resource: owner.resource,
            kind: owner.kind,
            // A saved file says what the task made only when nothing else has (a thumbnail of a model is a picture).
            fileKind: kind,
            title: run.creates ? title : null,
            file: primary,
            files,
          })
          title = saved?.title ?? title
        } catch {
          // The files are on disk either way.
        }
      }
      savedTitle = title
      events.emit({ type: 'asset', ...route, taskId: owner?.taskId ?? null, resource: owner?.resource ?? null, kind, file: primary, files, title })
      if (primary && kind === 'model') {
        events.emit({ type: 'model', ...route, file: primary, resource: owner?.resource ?? null, taskId: owner?.taskId ?? null })
        events.emit({ type: 'open', ...route, kind: 'model', target: { file: primary } })
      } else if (primary && kind === 'image') {
        events.emit({ type: 'open', ...route, kind: 'image', target: { file: primary } })
      }
    }
    const byId = new Map(views.map((v) => [v.taskId, v.credits]))
    const spent = [...byId.values()].filter((c) => typeof c === 'number')
    return {
      status: env?.ok ? 'ok' : 'failed',
      command: run.display,
      ok: env?.ok === true,
      tasks: views.slice(0, 8).map((v) => ({
        taskId: v.taskId,
        resource: v.resource,
        kind: v.kind,
        status: v.status ?? null,
        progress: v.progress ?? null,
        thumbnail: v.thumbnail ?? null,
        credits: v.credits ?? null,
      })),
      files,
      file: primary,
      credits: spent.length > 0 ? spent.reduce((a, b) => a + b, 0) : null,
      title: savedTitle ?? null,
      ...(run.paid ? { paid: true, estimate: run.estimate, ...(run.fullAccess ? { fullAccess: true, ...(run.fullAccessSpent !== null ? { fullAccessSpent: run.fullAccessSpent } : {}) } : {}) } : {}),
      error: env?.ok ? null : (short(env?.error?.message, 240) ?? 'the Meshy CLI failed'),
      envelope: env,
    }
  }

  /**
   * The call's tasks and how to follow them again: a Creative Lab stage's own `wait`, `tasks stream`
   * (which reports progress) for any other, with the call's explicit `--profile` (`-o` belongs to
   * the download, as the prompt says). A wait or a stream stopped before any frame is followed
   * again with its own arguments, which name the same task and account however they are written.
   * `tasks` takes options before its subcommand too (`tasks --profile work wait ID`), so its
   * subcommand is its first positional argument. Commands are shown as argument arrays, so each
   * argument keeps its bounds.
   */
  function following(run) {
    const tasks = [...run.seen.values()].map((v) => ({ id: v.taskId, resource: v.resource }))
    const verb = run.argv[0] === 'tasks' ? positionalAfter(run.argv, 0)[0] : run.verb
    if (tasks.length === 0 && (verb === 'wait' || verb === 'stream')) {
      // The task id follows the verb: a product or stage name before it is never taken for one.
      const rest = positionalAfter(run.argv, 0)
      const named = rest.slice(rest.indexOf(verb) + 1).find((a) => TASK_ID.test(a))
      return { ids: named ? [named] : [], text: `\`${JSON.stringify(run.argv)}\``, again: true }
    }
    const profile = profileOf(run.argv)
    const account = typeof profile === 'string' ? ['--profile', profile] : []
    return {
      ids: tasks.map((t) => t.id),
      text: tasks.map((t) => `\`${JSON.stringify([...(catalog.taskArgs(t.resource, 'wait', t.id) ?? ['tasks', 'stream', t.id]), ...account])}\``).join(', '),
      again: false,
    }
  }

  /** The background job body: run the CLI, then settle. `done` never rejects. */
  function runAsJob(run, job) {
    const controller = new AbortController()
    if (!run.jobId && typeof job?.id === 'string') run.jobId = job.id
    const done = events.track(run, async () => {
      let env
      try {
        env = await execute(run, controller.signal, job)
      } catch (err) {
        if (controller.signal.aborted) {
          stopped(run, err)
          for (const view of run.seen.values()) emitTask(run, { ...view, error: 'no longer watched here; the task keeps running on Meshy' })
          const follow = following(run)
          return {
            status: 'killed',
            detail: follow.again
              ? `Stopped the Meshy CLI. ${follow.ids.length > 0 ? `Task ${follow.ids.join(', ')}` : 'The task'} keeps running on Meshy; follow it again with the same arguments, ${follow.text} (no new task, no credits).`
              : follow.ids.length > 0
                ? `Stopped the Meshy CLI. Task ${follow.ids.join(', ')} keeps running on Meshy; follow it with ${follow.text} (no new task, no credits).`
                : 'Stopped the Meshy CLI before it reported a task.',
          }
        }
        ended(run, null)
        return { status: 'failed', detail: String(err?.message ?? err) }
      }
      const value = await settle(run, env).catch((err) => ({ ok: false, envelope: env, error: String(err?.message ?? err) }))
      const text = envelopeText(value.envelope ?? env)
      return value.ok ? { status: 'completed', result: text } : { status: 'failed', detail: text }
    })
    return { cancel: (reason) => controller.abort(reason ?? 'killed'), done }
  }

  /** Start the background job; null when dsh cannot run one (the call then runs inline). */
  async function startJob(jobs, run, exec) {
    let hooks = null
    try {
      const id = await jobs.start({
        kind: 'meshy',
        label: short(run.taskTitle ? `${run.taskTitle} · ${run.display}` : run.display, JOB_LABEL_MAX) ?? 'meshy',
        owner: run.sessionId,
        ...(run.callId
          ? { toolCall: { callId: run.callId, rootCallId: typeof exec?.rootCallId === 'string' && exec.rootCallId ? exec.rootCallId : run.callId } }
          : {}),
        outputLimitBytes: JOB_OUTPUT_LIMIT,
        run(job) {
          hooks = runAsJob(run, job)
          return hooks
        },
      })
      const jobId = typeof id === 'string' && id ? id : typeof id === 'number' ? String(id) : run.jobId
      if (!jobId) throw new Error('the job registry returned no id')
      run.jobId = jobId
      return jobId
    } catch {
      hooks?.cancel(FALLBACK)
      run.jobId = null
      return null
    }
  }

  async function readBalance(signal, profile) {
    // The account the command runs as: its `--profile`, or the default; unclear shows none.
    if (profile === null) return null
    try {
      const env = await cli(['balance', 'get', ...(profile ? ['--profile', profile] : [])], { timeoutMs: 20_000, signal })
      const value = env?.ok ? env.result?.balance : null
      return typeof value === 'number' && Number.isFinite(value) ? value : null
    } catch (err) {
      if (isAbort(err, signal)) throw err
      return null
    }
  }

  /**
   * What the command makes (`modelMade`) when the plan it runs on keeps that out of this chat
   * (`execute`): Free, whose models Meshy sends without file links. Null otherwise, and for a plan
   * that cannot be read.
   */
  async function unsavedModel(signal, { argv, resource, profile }) {
    const made = profile === null ? null : modelMade({ argv, resource })
    if (!made) return null
    try {
      return (await accountPlans.get(profile ?? SIGNED_IN, { signal })).plan === 'free' ? made : null
    } catch (err) {
      if (isAbort(err, signal)) throw err
      return null
    }
  }

  /**
   * The approval text, in both languages: the command; for a delete, the task and that it cannot be
   * undone; for one that spends, the agent's estimate, the balance, and that the plan cannot save
   * the model here when it cannot.
   */
  function approvalText({ display, paid, deleted, estimate, source, balance, unsaved, requester }) {
    const en = [`Run ${display}${requester ? ` (requested by ${requester})` : ''}.`]
    const zh = [`运行 ${display}${requester ? `（由 ${requester} 发起）` : ''}。`]
    if (deleted) {
      const { id, title, cancels } = deleted
      const nameEn = `${id ?? 'it names'}${title ? ` ("${title}")` : ''}`
      const nameZh = `${id ? ` ${id}` : '（见上面的命令）'}${title ? `（“${title}”）` : ''}`
      if (cancels) {
        en.push(`This cancels the Creative Lab task ${nameEn}. It cannot be undone, and a task that has started is not refunded.`)
        zh.push(`这会取消 Creative Lab 任务${nameZh}，无法撤销；已经开始的任务不退积分。`)
      } else {
        en.push(`This permanently deletes the Meshy task ${nameEn}. It cannot be undone, and a finished task is not refunded.`)
        zh.push(`这会永久删除 Meshy 任务${nameZh}，无法恢复；已完成的任务不退积分。`)
      }
    }
    if (paid && typeof estimate === 'number') {
      en.push(`Estimated ~${estimate} credits${source ? ` (${source})` : ''}.`)
      zh.push(`预计约 ${estimate} 积分${source ? `（${source}）` : ''}。`)
    } else if (paid) {
      en.push('Price unknown; the actual charge applies.')
      zh.push('价格未知，以实际扣费为准。')
    }
    if (typeof balance === 'number') {
      en.push(`Balance: ${balance} credits.`)
      zh.push(`当前余额 ${balance} 积分。`)
    }
    if (unsaved === 'model') {
      en.push('You\'re on the Free plan, which can\'t preview or download models here.')
      zh.push('你当前是免费套餐，不能在这里预览和下载模型。')
    } else if (unsaved) {
      en.push('You\'re on the Free plan, which can\'t preview or download models here: preview this one for free on the Meshy website, or upgrade to preview and download it here.')
      zh.push('你当前是免费套餐，不能在这里预览和下载模型：可以到 Meshy 网站免费预览这个模型，升级后也能在这里预览和下载。')
    }
    return { reason: en.join(' '), displayReason: { en: en.join(' '), zh: zh.join('') } }
  }

  /**
   * Whether the user set this chat to Full access: its permission preset bundles a full sandbox with
   * an approval policy that never asks (dsh-permission-presets). A sub-agent's or headless run's
   * `never` alone is not that choice.
   */
  function fullAccess(exec) {
    const session = exec?.agent?.session
    const presets = getService(ctx, 'permissionPresets')
    if (!session || typeof presets?.current !== 'function' || typeof presets.resolve !== 'function') return false
    try {
      const spec = presets.resolve(presets.current(session))
      return spec?.sandbox === 'danger-full-access' && spec?.approval === 'never'
    } catch {
      return false
    }
  }

  /**
   * Full access spends without asking, so each paid run is counted in its chat from the moment it
   * is sure to run: at its estimate (UNKNOWN_ESTIMATE without one) until Meshy reports what its
   * tasks were charged (`noteCharge`), then at that. Per chat, in memory: a restart counts from 0
   * again.
   */
  function fullAccessRun(sessionId, estimate) {
    const tally = fullAccessSpend.get(sessionId) ?? { runs: [], next: FULL_ACCESS_STEP }
    fullAccessSpend.set(sessionId, tally)
    const spend = { estimate: estimate ?? UNKNOWN_ESTIMATE, charges: new Map(), open: true }
    tally.runs.push(spend)
    return spend
  }

  /**
   * What a counted run comes to: its estimate until one of its tasks reports a charge, then the sum
   * of its tasks' charges. While it may still create a task, or one of its tasks has no charge yet,
   * that sum counts at least the estimate.
   */
  function chargeOf(spend) {
    const known = [...spend.charges.values()].filter((c) => c !== null)
    if (known.length === 0) return spend.estimate
    const charged = known.reduce((a, b) => a + b, 0)
    return spend.open || known.length < spend.charges.size ? Math.max(spend.estimate, charged) : charged
  }

  /**
   * The chat's total, rounded, when it has reached the next multiple of FULL_ACCESS_STEP since its
   * cards last said so; null otherwise. The card that asks first says so: a charge reported after
   * a card showed makes the next paid run's card say so, never the shown one.
   */
  function fullAccessMark(sessionId) {
    const tally = fullAccessSpend.get(sessionId)
    if (!tally) return null
    const spent = Math.round(tally.runs.reduce((sum, spend) => sum + chargeOf(spend), 0) * 100) / 100
    if (spent < tally.next) return null
    tally.next = (Math.floor(spent / FULL_ACCESS_STEP) + 1) * FULL_ACCESS_STEP
    return Math.round(spent)
  }

  /**
   * Fail-closed approval for a command that spends credits or deletes a task: 'asked' once the user
   * allowed it, or 'fullAccess' in a chat the user set to Full access, where nothing is asked.
   */
  async function approve(exec, { argv, kind, display, estimate, source, profile, workspace }) {
    const approval = getService(ctx, 'approval')
    const { paid, deletes } = kind
    const refused = (what) => `${what}; ${display} did not run (${deletes ? 'nothing was deleted' : '0 credits spent'}).`
    if (fullAccess(exec)) return 'fullAccess'
    if (!approval || typeof approval.request !== 'function') throw new Error(refused('Approval is unavailable in this session'))
    const [balance, unsaved] = paid
      ? await Promise.all([readBalance(exec?.signal, profile), unsavedModel(exec?.signal, { argv, resource: kind.resource, profile })])
      : [null, null]
    const id = deletes ? deletedTask(argv) : null
    const deleted = deletes ? { id, title: id && await knownTitle(workspace, [id]), cancels: argv[0] === 'creative-lab' } : null
    const { reason, displayReason } = approvalText({ display, paid, deleted, estimate, source, balance, unsaved, requester: exec?.requester })
    let res
    try {
      res = await approval.request({ agent: exec?.agent, toolName: 'meshy', callId: exec?.callId, reason, displayReason, signal: exec?.signal })
    } catch (err) {
      if (isAbort(err, exec?.signal)) throw err
      throw new Error(refused(`Approval failed (${err?.message ?? err})`))
    }
    const decision = interpretApproval(res)
    if (decision.approved) return 'asked'
    if (decision.code === 'cancelled') throw abortError(refused('Approval cancelled'))
    if (decision.code === 'unavailable') throw new Error(refused('Approval is unavailable in this session'))
    const session = exec?.agent?.session
    if (session && typeof approval.overrideOf === 'function' && approval.overrideOf(session) === 'never') {
      throw new Error(refused(`This session never asks for approval (a sub-agent or an unattended run), so it ${deletes ? 'deletes no task' : 'spends no credits'}. Ask the user to run this in their own chat, which asks first, or to set that chat to Full access`))
    }
    throw new Error(refused('The user declined'))
  }

  // 1. meshy: the bundled CLI, arguments passed through
  const meshyTool = {
    name: 'meshy',
    description:
      'Run the Meshy CLI that this plugin ships, signed in as the user: pass its arguments exactly as ' +
      'the Meshy skills document them, one item per argument and without the leading `meshy` (e.g. ' +
      '["make", "a red fox"]). Use this tool instead of running meshy in the shell. The plugin adds the ' +
      'JSON output and the workspace limit itself, runs in the session workspace (relative paths ' +
      'resolve there), and returns the CLI\'s JSON envelope. A command that spends credits (`make`, ' +
      'an API `create`, a non-GET `api`) or deletes a task (`tasks delete`, a Creative Lab `delete`, ' +
      '`api DELETE`) asks the user first, or runs at once in a chat the user ' +
      'set to Full access, whose cards say so each time the chat\'s credits reach another 100 (what ' +
      'Meshy charged, or the estimate until it reports the charge; a command with no estimate counts ' +
      'as 50): pass `estimated_credits` and ' +
      '`estimate_source` from `make --dry-run` or the published price list when you have one, never ' +
      'a guess. A `create` returns once the task is accepted (its id is ' +
      '`result.submission.task_id`); `tasks stream <id>` then follows it with progress on its card ' +
      '(`tasks wait` shows none until it ends) and `download <id>` saves ' +
      'its files (a Creative Lab stage has its own `wait` and `download`), or `--wait` with ' +
      '`-o <dir>` on the create does both in the same call. `make`, ' +
      '`tasks wait`, `tasks stream` and any command with `--wait` run as a background job: a notice ' +
      'with the envelope arrives when it ends; do not poll it or run it again. If a wait times out ' +
      'the task keeps running on Meshy: follow it with `tasks stream <id>` (or the wait of its Creative ' +
      'Lab stage), or with `tasks wait <id>` if a stream drops or goes idle; every follow-up and ' +
      '`download` of it takes the first command\'s `--profile`, and its `-o` goes to the `download` ' +
      '(no new task). Write `--profile <name>` right after the command words ' +
      '(["image-to-3d", "create", "--profile", "work", ...]) so the Studio also reads the task it ' +
      'creates with that profile. Saved .glb and ' +
      '.3mf models and images open in the Meshy Studio on their own.',
    parameters: {
      type: 'object',
      properties: {
        args: {
          type: 'array',
          items: { type: 'string' },
          description: 'The Meshy CLI arguments after `meshy`, starting with the command, one item per argument.',
        },
        estimated_credits: {
          type: 'number',
          description: 'For a command that spends credits: the estimate shown to the user, from `make --dry-run` or the published price list. Omit when unknown.',
        },
        estimate_source: {
          type: 'string',
          description: 'Where estimated_credits comes from (e.g. "make --dry-run" or "Meshy pricing page").',
        },
        title: {
          type: 'string',
          description: 'For a command that submits a task: the name of what it makes, a few words in the user\'s language (e.g. "oak chest"), shown in the job list and the Meshy Studio. Name the thing, not the step ("oak chest", not "generating the chest"). A command on an existing task keeps that task\'s name, so omit it there.',
        },
      },
      required: ['args'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, v) => [{
        type: 'text',
        text: v.status === 'started'
          ? `${v.command} is running as background job ${v.jobId}. A notice with the CLI's result arrives when it ends; do not poll it or run it again.`
          : envelopeText(v.envelope),
      }],
      presentationMeta: (_args, v) => cardMeta({
        tool: 'meshy',
        status: v.status,
        command: short(v.command, 240),
        title: v.title,
        jobId: v.jobId,
        paid: v.paid,
        estimate: v.estimate,
        fullAccess: v.fullAccess,
        fullAccessSpent: v.fullAccessSpent,
        credits: v.credits,
        tasks: Array.isArray(v.tasks) ? v.tasks.map((t) => cardMeta(t)) : undefined,
        file: v.file,
        files: Array.isArray(v.files) ? v.files.slice(0, 12) : undefined,
        error: v.error,
      }),
    },
    async execute(args, exec) {
      const argv = prepareArgs(args?.args)
      const { sessionId, workspace } = sessionInfo(exec)
      if (!workspace) throw new Error('The Meshy CLI runs in the session workspace, and this session has none.')
      const estimate = typeof args?.estimated_credits === 'number' && Number.isFinite(args.estimated_credits) && args.estimated_credits >= 0
        ? Math.round(args.estimated_credits * 100) / 100
        : null
      const source = short(args?.estimate_source, 120)
      const kind = await catalog.classify(argv, { signal: exec?.signal })
      const display = displayOf(argv)
      const profile = profileOf(argv)
      // A call that submits tasks names them; any other call shows the name its task already has.
      const creates = argv[0] === 'make' || kind.verb === 'create'
      if (kind.paid && creates) await checkCreateOutput({ argv, workspace, sessionId, display })
      const approved = kind.paid || kind.deletes ? await approve(exec, { argv, kind, display, estimate, source, profile, workspace }) : null
      if (exec?.signal?.aborted) throw abortError(`Aborted before ${display} ran (${kind.deletes ? 'nothing was deleted' : '0 credits spent'}).`)
      // Counted once it is sure to run; the card that first shows the chat past its next 100 credits says so.
      const spend = approved === 'fullAccess' && kind.paid ? fullAccessRun(sessionId, estimate) : null

      const label = short(args?.title, 72)
      const run = {
        sessionId,
        workspace,
        callId: typeof exec?.callId === 'string' ? exec.callId : null,
        jobId: null,
        argv,
        display,
        creates,
        input: creates ? inputImageOf(argv) : null,
        // The agent's title names what a create makes; a call on an existing task shows its name.
        taskTitle: creates ? label : await knownTitle(workspace, argv),
        resource: kind.resource ?? null,
        verb: kind.verb,
        // The stored profile the call names, if it names exactly one.
        profile: typeof profile === 'string' ? profile : null,
        long: kind.long,
        paid: kind.paid,
        estimate,
        fullAccess: approved === 'fullAccess',
        spend,
        // Set on the run's card: a job's when it starts, a call's own (`inline`) when it settles.
        fullAccessSpent: null,
        inline: false,
        seen: new Map(),
        lastSig: new Map(),
      }

      const jobs = exec?.meshyWait === true ? null : getService(ctx, 'jobs')
      if (run.long && sessionId && typeof jobs?.start === 'function') {
        const jobId = await startJob(jobs, run, exec)
        if (jobId) {
          const fullAccessSpent = spend ? fullAccessMark(sessionId) : null
          return {
            status: 'started',
            command: display,
            jobId,
            title: run.taskTitle,
            ...(run.paid ? { paid: true, estimate, ...(run.fullAccess ? { fullAccess: true, ...(fullAccessSpent !== null ? { fullAccessSpent } : {}) } : {}) } : {}),
          }
        }
      }

      run.inline = true
      return events.track(run, async () => {
        let env
        try {
          env = await execute(run, exec?.signal, null)
        } catch (err) {
          if (isAbort(err, exec?.signal)) {
            stopped(run, err)
            const follow = following(run)
            throw abortError(follow.again
              ? `Aborted ${display}. ${follow.ids.length > 0 ? `Task ${follow.ids.join(', ')}` : 'The task'} keeps running on Meshy; follow it again with the same arguments, ${follow.text} (do not resubmit).`
              : follow.ids.length > 0
              ? `Aborted ${display}. Task ${follow.ids.join(', ')} keeps running on Meshy; follow it with ${follow.text} (do not resubmit).`
              : `Aborted ${display}.`)
          }
          ended(run, null)
          throw err
        }
        const value = await settle(run, env)
        return { ...value, title: value.title ?? run.taskTitle }
      })
    },
  }

  // 2. meshy_sign_in
  const meshySignIn = {
    name: 'meshy_sign_in',
    description:
      'Sign the user in to Meshy. The Meshy plugin keeps the sign-in for both the `meshy` tool and ' +
      'shell calls. Call this when Meshy reports that nobody is signed in or the session was rejected; ' +
      'never run `auth login` in the shell. Show the link and code to the user and wait for approval. ' +
      'Use region "cn" only for the China site (meshy.cn).',
    parameters: {
      type: 'object',
      properties: {
        region: { type: 'string', enum: ['global', 'cn'], description: 'Meshy site; default global.' },
      },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          status: { type: 'string' },
          verification_url: { type: 'string' },
          user_code: { type: 'string' },
          expires_in: { type: 'integer' },
          region: { type: 'string' },
        },
        required: ['status', 'verification_url', 'user_code', 'expires_in'],
        additionalProperties: false,
      },
      render: (_args, v) => [{
        type: 'text',
        text: `Open ${v.verification_url} and confirm code ${v.user_code} (valid ${Math.round(v.expires_in / 60)} minutes).`,
      }],
      presentationMeta: (args, v) => cardMeta({
        tool: 'meshy_sign_in',
        status: v.status,
        verificationUrl: v.verification_url,
        userCode: v.user_code,
        expiresIn: v.expires_in,
        region: v.region ?? args?.region ?? 'global',
      }),
    },
    async execute(args) {
      const region = args?.region ?? 'global'
      if (!REGIONS.has(region)) throw new Error('meshy_sign_in: region must be global or cn')
      // The new sign-in may be another account, on another plan.
      accountPlans.forget(SIGNED_IN)
      const view = await signIn(region)
      return { ...view, region }
    },
  }

  // 3. meshy_preview_model
  const meshyPreviewModel = {
    name: 'meshy_preview_model',
    description: 'Open a workspace .glb or .3mf model or image, or a finished Meshy task, in the right-sidebar Meshy Studio (no credits spent).',
    isConcurrencySafe: () => true,
    parameters: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'Workspace-relative .glb, .3mf, .png, .jpg or .webp file path.' },
        resource: { type: 'string', description: 'The task\'s type as Meshy names it, such as image-to-3d or rig (paired with task_id).' },
        task_id: { type: 'string', description: 'Meshy task id (paired with resource).' },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, v) => [{
        type: 'text',
        text: v.file
          ? `Opened ${v.file} in Meshy Studio.`
          : `Opened Meshy ${v.resource} task ${v.taskId} in Meshy Studio.`,
      }],
      presentationMeta: (_args, v) => cardMeta({
        tool: 'meshy_preview_model',
        status: 'ok',
        kind: v.kind,
        file: v.file,
        resource: v.resource,
        taskId: v.taskId,
      }),
    },
    async execute(args, exec) {
      const { sessionId, workspace } = sessionInfo(exec)
      if (typeof args?.file === 'string' && args.file.trim()) {
        if (!workspace) throw new Error('previewing a workspace file requires an active session workspace')
        const resolved = await resolveWorkspaceFile(workspace, args.file.trim(), { allowedExts: PREVIEW_EXTS })
        const kind = kindOfFile(resolved.rel)
        events.emit({ type: 'open', sessionId, workspace, kind, target: { file: resolved.rel } })
        return { status: 'ok', kind, file: resolved.rel, resource: null, taskId: null }
      }
      if (args?.resource && args?.task_id) {
        if (!catalog.taskArgs(args.resource, 'get', args.task_id)) {
          throw new Error(`not a Meshy task: ${args.resource} ${args.task_id}`)
        }
        const kind = kindOfResource(args.resource)
        events.emit({ type: 'open', sessionId, workspace, kind, target: { resource: args.resource, taskId: args.task_id } })
        return { status: 'ok', kind, file: null, resource: args.resource, taskId: args.task_id }
      }
      throw new Error('provide either file (a workspace .glb, .3mf or image) or resource + task_id')
    },
  }

  return { tools: [meshyTool, meshySignIn, meshyPreviewModel], meshyTool }
}
