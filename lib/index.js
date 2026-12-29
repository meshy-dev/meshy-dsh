// Host half of the plugin. It owns the Meshy sign-in, shell environment injection
// (DSH_MESHY_*), three native Cordis tools (`meshy`, which passes the agent's CLI arguments
// through, `meshy_sign_in` and `meshy_preview_model`), live SSE events, `/api/meshy.*` routes for
// Web and Desktop, the adaptive `meshy:compose` prompt section, and the public `meshy` Cordis
// service. The host's own CLI calls run with fixed, validated arguments.
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, readFileSync, watch } from 'node:fs'
import { mkdir, mkdtemp, readdir, realpath, rename, rm, stat, utimes } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { createCatalog } from './catalog.js'
import { registerCompose } from './compose.js'
import { createEventBus } from './events.js'
import { createPlans, PLAN_TTL_MS, readStoredUserinfo, readUserinfo } from './plan.js'
import { createMeshyService } from './service.js'
import {
  createLibraryReader,
  createTaskStates,
  fetchModel,
  isAuthError,
  isReloginDownloadAuth,
  JOURNAL,
  kindOfResource,
  outputKind,
  listModels,
  readAssetIndex,
  readJournal,
  resolveWorkspaceFile,
  MODEL_EXTS,
  serveWorkspaceModel,
  sessionStateDir,
  SESSIONS_DIR,
  TERMINAL,
  workFilmUrl,
  workModelUrl,
} from './tasks.js'
import { createTools } from './tools.js'
import { createInputRoute } from './uploads.js'

export const name = 'meshy-dsh'

// The CLI this package depends on, run with the host's own Node. meshy-cli 1.x is a native binary:
// its `meshy` bin is a Node launcher that runs the binary of the matching
// @meshy-ai/cli-<os>-<arch> package, which npm and pnpm install as an optional dependency. Desktop
// runs the host inside the Electron app binary, which ELECTRON_RUN_AS_NODE turns into a plain Node
// (as dsh's own `node` shim does); a shell call cannot set that variable, so there it gets `node`
// from PATH. MESHY_DSH_CLI is a test hook.
let launcher = null
function cli() {
  if (process.env.MESHY_DSH_CLI) return process.env.MESHY_DSH_CLI
  if (!launcher) {
    const manifest = createRequire(import.meta.url).resolve('meshy-cli/package.json')
    launcher = join(dirname(manifest), JSON.parse(readFileSync(manifest, 'utf8')).bin.meshy)
  }
  return launcher
}

/**
 * The native binary the launcher would run on this platform (from the installed
 * @meshy-ai/cli-<os>-<arch> package, resolved from meshy-cli as the launcher does), or null.
 */
export function nativeBinary(platform = process.platform, arch = process.arch) {
  try {
    const require = createRequire(import.meta.url)
    const from = dirname(require.resolve('meshy-cli/package.json'))
    const dir = dirname(require.resolve(`@meshy-ai/cli-${platform}-${arch}/package.json`, { paths: [from] }))
    return join(dir, 'bin', platform === 'win32' ? 'meshy.exe' : 'meshy')
  } catch {
    return null
  }
}

// The name the CLI adds to its User-Agent for the app that runs it (MESHY_CLI_CLIENT). A shell call
// gets the same one from the CLI itself, which reads the DSH_SHELL=1 that DeepSeek Harness sets
// there; the host's own calls have no such variable, so the plugin names the app.
const CLI_CLIENT = 'dsh'

/**
 * How the host runs the CLI: through the launcher with its own Node, except on Windows. There the
 * launcher runs the binary as a child of its own, which a stop or a timeout of the launcher does
 * not reach (on POSIX it replaces itself with the binary), so the host runs the binary itself.
 * Shell calls keep the launcher. Either way the CLI is told it runs inside DeepSeek Harness, so
 * Meshy's sign-in page can send the user back here by name.
 */
export function hostCommand(argv, { platform = process.platform, binary = nativeBinary(platform) } = {}) {
  return platform === 'win32' && !process.env.MESHY_DSH_CLI && binary
    ? { cmd: binary, args: argv, env: { MESHY_CLI_NPM_PACKAGE: 'meshy-cli', MESHY_CLI_CLIENT: CLI_CLIENT } }
    : { cmd: process.execPath, args: [cli(), ...argv], env: { MESHY_CLI_CLIENT: CLI_CLIENT } }
}
const ELECTRON = Boolean(process.versions.electron)
const NODE = ELECTRON ? 'node' : process.execPath
const JSON_FLAGS = ['--format', 'json', '--no-update-check']
// Picks up a sign-in or sign-out made elsewhere when the credentials file cannot be watched.
const SESSION_REFRESH_MS = 5 * 60_000
// The CLI refreshes a stored login on a call made close to its expiry (with less than 30 minutes,
// or two thirds of a shorter lifetime, left), and `auth status` never does. The host makes that call
// with the free `balance get` this long before expiry, again this long after expiry if the token
// did not change (a token too short-lived for the first), and at most this often while that fails.
// A shell call that still holds the old token is retried by its CLI once with the renewed one.
const RENEW_BEFORE_MS = 5 * 60_000
const RENEW_AFTER_MS = 2_000
const RENEW_RETRY_MS = 60_000
// A device code is valid for about 10 minutes; `auth login` waits that long for the approval.
const LOGIN_TIMEOUT_MS = 15 * 60_000
const LOGIN_KEPT_MS = 2 * 60_000
const LOGIN_POLL_MS = 50_000
const SIGN_IN_LINE = /To sign in, open (https:\/\/\S+) and enter the code (\S+)/
const SIGN_IN_LINK = /^\s*\(or open (https:\/\/\S+?)\)\s*$/
const SIGN_IN_EXPIRY = /expires in (?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/
const MAX_OUTPUT = 1 << 20
const FLOW_ID = /^[A-Za-z0-9_-]{16,64}$/
const REGIONS = new Set(['global', 'cn'])
const SSE_PING_MS = 25_000

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
const ENV_HDR_PATH = fileURLToPath(new URL('../assets/viewer-env.hdr', import.meta.url))
const REGISTRIES = ['https://registry.npmjs.org/meshy-dsh', 'https://registry.npmmirror.com/meshy-dsh']
const RELEASE_AGE_MS = 24 * 3600_000
const UPDATE_CHECK_MS = 6 * 3600_000
const RELEASE = /^(\d+)\.(\d+)\.(\d+)$/

/**
 * Run one command with fixed argv (no shell), capped output, a deadline, and optional
 * AbortSignal cancellation. `onStdoutLine` / `onStderrLine` receive each output line as it comes.
 * With `cwd`, the host's own PWD is not passed on: a program that trusts it may take a symbolic link
 * for the directory it runs in, and the CLI writes through none.
 * @returns {Promise<{ code: number | null, stdout: string, timedOut: boolean }>}
 */
export function run(cmd, args, timeoutMs, env = process.env, signal, { cwd, onStdoutLine, onStderrLine } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('Operation aborted')
      err.name = 'AbortError'
      return reject(err)
    }
    const child = spawn(cmd, args, {
      env: cwd ? { ...env, PWD: undefined } : env,
      ...(cwd ? { cwd } : {}),
      stdio: ['ignore', 'pipe', onStderrLine ? 'pipe' : 'ignore'],
      windowsHide: true,
    })
    let stdout = ''
    let timedOut = false
    let aborted = false
    const timer = setTimeout(() => { timedOut = true; child.kill() }, timeoutMs)
    const onAbort = () => { aborted = true; child.kill() }
    signal?.addEventListener('abort', onAbort, { once: true })
    const cleanup = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    const lines = (stream, each) => {
      let rest = ''
      stream.setEncoding('utf8').on('data', (chunk) => {
        if (stream === child.stdout && stdout.length < MAX_OUTPUT) stdout += chunk
        if (!each) return
        rest += chunk
        let nl
        while ((nl = rest.indexOf('\n')) >= 0) {
          const line = rest.slice(0, nl).replace(/\r$/, '')
          rest = rest.slice(nl + 1)
          try { each(line) } catch { /* a line handler never stops the run */ }
        }
        if (rest.length > MAX_OUTPUT) rest = ''
      }).on('end', () => {
        if (each && rest) {
          try { each(rest) } catch { /* as above */ }
        }
      })
    }
    lines(child.stdout, onStdoutLine)
    if (child.stderr) lines(child.stderr, onStderrLine)
    child.once('error', (err) => { cleanup(); reject(err) })
    child.once('close', (code) => {
      cleanup()
      if (aborted) {
        const err = new Error('Operation aborted')
        err.name = 'AbortError'
        return reject(err)
      }
      resolve({ code, stdout, timedOut })
    })
  })
}

/**
 * The host's environment without what would stand in for the stored login: dsh keeps an
 * exported MESHY_API_KEY out of shell calls on purpose, so the host does not pass one on either,
 * and a dsh started from a dsh shell must not read back the credential it was handed.
 */
function hostEnv(extraEnv) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => {
    const key = k.toUpperCase()
    return key !== 'MESHY_API_KEY' && !key.startsWith('DSH_MESHY_')
  }))
  if (extraEnv && typeof extraEnv === 'object') {
    for (const [k, v] of Object.entries(extraEnv)) {
      if (typeof v === 'string') env[k] = v
    }
  }
  if (ELECTRON) env.ELECTRON_RUN_AS_NODE = '1'
  return env
}

/**
 * Run the bundled CLI and resolve to its envelope (`meshy.cli/v2`). The plugin owns the output format (`json`,
 * or `ndjson` with `stream`, whose `task` events go to `onEvent` as they arrive) and, with
 * `workspace`, the CLI's write limit; both go before a `--` so they never read as arguments.
 */
async function meshy(args, optsOrTimeout = 60_000) {
  const opts = typeof optsOrTimeout === 'number' ? { timeoutMs: optsOrTimeout } : (optsOrTimeout ?? {})
  const timeoutMs = opts.timeoutMs ?? 60_000
  const owned = [
    ...(opts.stream ? ['--format', 'ndjson', '--no-update-check'] : JSON_FLAGS),
    ...(opts.workspace ? ['--workspace', opts.workspace] : []),
  ]
  const cut = args.indexOf('--')
  const argv = cut >= 0 ? [...args.slice(0, cut), ...owned, ...args.slice(cut)] : [...args, ...owned]
  let last = null
  const onStdoutLine = opts.stream
    ? (line) => {
        if (!line.trim()) return
        let event
        try {
          event = JSON.parse(line)
        } catch {
          return
        }
        last = event
        if (event?.event === 'task') opts.onEvent?.(event)
      }
    : undefined
  const command = hostCommand(argv)
  const out = await run(command.cmd, command.args, timeoutMs, hostEnv({ ...command.env, ...opts.extraEnv }), opts.signal, {
    cwd: opts.cwd,
    onStdoutLine,
    onStderrLine: opts.onStderrLine,
  }).catch((err) => {
    // A stopped wait still hands on the last thing the CLI printed (CLI 1.1.1 prints a create's
    // submission on its way out when its wait is stopped), so the caller can tell whether Meshy
    // took the create.
    if (err?.name === 'AbortError' && opts.stream && last) {
      const { event: _e, sequence: _s, ...body } = last
      err.envelope = body
    }
    throw err
  })
  const failed = (message) => ({ ok: false, error: { message } })
  let envelope
  if (opts.stream) {
    if (last && last.event !== 'task') {
      const { event: _e, sequence: _s, ...body } = last
      envelope = body
    } else {
      envelope = failed(out.timedOut ? 'timed out' : `the Meshy CLI ended without a result (exit ${out.code})`)
      if (last?.result) envelope.result = last.result
    }
  } else {
    try {
      envelope = JSON.parse(out.stdout)
    } catch {
      envelope = failed(out.timedOut ? 'timed out' : 'the Meshy CLI printed no result')
    }
  }
  return { ...envelope, timedOut: out.timedOut }
}

const regionOf = (baseUrl) => typeof baseUrl === 'string' && baseUrl.includes('meshy.cn') ? 'cn' : 'global'

function originOf(baseUrl) {
  try {
    return typeof baseUrl === 'string' && baseUrl ? new URL(baseUrl).origin : null
  } catch {
    return null
  }
}

/** The signed-in session handed to shells, or null while signed out. Never sent to a page. */
let session = null
/** The API origin the CLI uses now (signed in or not), from the last session read. */
let apiOrigin = null
let reading = null
let watcher = null
let watchedFile = null
/**
 * The loaded plugin's lifetime, aborted when Cordis unloads it: its sign-in, session reads and
 * renewals stop, and a read that ends afterwards starts no watcher or timer. Null outside a plugin
 * (the host runtime alone, as in tests): always live.
 */
let lifetime = null
const unloaded = (signal) => signal?.aborted === true
/** The sign-in (site and account) of the last session read, or null: signed out, or that read failed. */
let accountSeen = null
/** How many times `accountSeen` has changed, so a sign-in that comes back is told from its earlier turn. */
let accountTurn = 0

function seeAccount(seen) {
  if (seen === accountSeen) return
  accountSeen = seen
  accountTurn++
}

function watchStore(file) {
  if (typeof file !== 'string' || !file || file === watchedFile) return
  stopWatching()
  try {
    watcher = watch(dirname(file), { persistent: false }, (_event, name) => {
      if (unloaded(lifetime?.signal)) return
      if (name === null || String(name) === basename(file)) void refreshSession()
    })
    watcher.on('error', stopWatching)
    watchedFile = file
  } catch {
    // The directory does not exist yet (never signed in); the next read tries again.
  }
}

function stopWatching() {
  watcher?.close()
  watcher = null
  watchedFile = null
}

/** Re-read the session from the credentials file (`auth status` makes no network call). */
export function refreshSession() {
  // After unload the aborted signal refuses to start the CLI.
  const signal = lifetime?.signal
  reading ??= meshy(['auth', 'status', '--show-token'], { signal })
    .then((out) => {
      if (unloaded(signal)) return
      const r = out.result ?? {}
      watchStore(r.credentials_file)
      apiOrigin = originOf(r.base_url) ?? apiOrigin
      session = out.ok && r.authenticated === true && typeof r.token === 'string' && r.token
        ? {
            token: r.token,
            subject: typeof r.subject === 'string' ? r.subject : '',
            region: regionOf(r.base_url),
            expiresAt: typeof r.expires_at === 'number' ? r.expires_at : null,
            // Which account this is: its subject, or a digest of an API key (which has no subject).
            account: typeof r.subject === 'string' && r.subject
              ? `subject:${r.subject}`
              : `key:${createHash('sha256').update(r.token).digest('hex')}`,
          }
        : null
      seeAccount(session ? `${apiOrigin ?? ''} ${session.account}` : null)
      scheduleRenewal()
    })
    // `auth status` could not run: the session handed to shells stays, but which sign-in the CLI
    // reads with is unknown until the next read.
    .catch(() => seeAccount(null))
    .finally(() => { reading = null })
  return reading
}

/**
 * Read the session again once a sign-in, sign-out or renewal has ended. A read already running may
 * have started before the change and would answer with the earlier sign-in or token, so it is
 * waited for first. If it `changed` the sign-in (it succeeded) and the sign-in is still unknown
 * after it, that counts as a change too: the host could not tell whom the CLI read as before, so
 * nothing read then is answered now. One that failed, or a renewal, changed no sign-in, so what
 * was read before it stands.
 */
async function rereadSession(changed = true) {
  await reading
  await refreshSession()
  if (changed && accountSeen === null) accountTurn++
}

/**
 * Which sign-in the host's CLI calls read with, for keeping their reads apart: a new value each time
 * the host sees the sign-in change, so a read made before a change is never served after it. Null
 * while the host knows of none (signed out, or its last read failed): then nothing is kept.
 */
const currentAccount = () => accountSeen === null ? null : String(accountTurn)

/**
 * `read`, run again whenever the sign-in changed while it ran (known or not: every change counts),
 * so what it returns was read with the sign-in in place by then. Each run is the caller's own
 * request again, with its site filter and cache lookups.
 */
const asSignedIn = (read) => async (...args) => {
  for (;;) {
    const turn = accountTurn
    const out = await read(...args)
    if (turn === accountTurn) return out
  }
}

let renewTimer = null
let renewedAt = 0
let renewing = null

/**
 * When to try renewing a login that expires at `expiresAt`, last tried at `renewedAt`: at the
 * early time; at once when past it with no try since; else just after expiry; past that, at most
 * once a minute.
 */
export function renewalDelay(now, expiresAt, renewedAt) {
  const early = expiresAt - RENEW_BEFORE_MS
  const late = expiresAt + RENEW_AFTER_MS
  if (now < early) return early - now
  if (renewedAt < early) return 0
  if (now < late) return late - now
  return Math.max(0, renewedAt + RENEW_RETRY_MS - now)
}

/** Renew the stored login before it expires; an API key (no expiry) needs nothing. */
function scheduleRenewal() {
  clearTimeout(renewTimer)
  renewTimer = null
  if (typeof session?.expiresAt !== 'number' || unloaded(lifetime?.signal)) return
  const delay = renewalDelay(Date.now(), session.expiresAt, renewedAt)
  renewTimer = setTimeout(() => void renewSession(), Math.min(delay, 2 ** 31 - 1))
  renewTimer.unref?.()
}

/** The free balance read lets the CLI refresh a stored login close to expiry (the host can write the store). */
function renewSession() {
  const signal = lifetime?.signal
  renewing ??= (async () => {
    renewedAt = Date.now()
    await meshy(['balance', 'get'], { timeoutMs: 30_000, signal }).catch(() => {})
    // A read of the session begun before the new token was stored would still bring the old one.
    if (!unloaded(signal)) await rereadSession(false)
  })().finally(() => { renewing = null })
  return renewing
}

const SHELL_VARIABLES = {
  DSH_MESHY_NODE: { description: 'Node.js that runs the Meshy CLI: "$DSH_MESHY_NODE" "$DSH_MESHY_CLI" <command>.' },
  DSH_MESHY_CLI: { description: 'The Meshy CLI this plugin ships (a JavaScript file run with DSH_MESHY_NODE).' },
  DSH_MESHY_CREDENTIAL: { description: 'The Meshy sign-in, kept fresh by the plugin; the CLI reads it. Never print it.' },
  DSH_MESHY_REGION: { description: 'The Meshy site of that sign-in: global or cn.' },
  DSH_MESHY_SUBJECT: { description: 'The Meshy account the CLI binds its operation journal to.' },
  DSH_MESHY_STATE_DIR: { description: "Where the Meshy CLI keeps this chat's operation journal: .meshy/sessions/<chat> in the workspace." },
}

/** Observed session headers captured from shell/tool executions as a lookup fallback. */
const seenSessions = new Map()
/** A task still not finished this long after it started is shown as stale, not as running. */
const STALE_MS = 24 * 3600_000

function parseTimestamp(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value) {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return 0
}

/**
 * The sign-in the host read, as a CLI call takes it over: the token on its site (and the account
 * the journal binds to). Nothing while signed out, or while the token has expired unrenewed.
 */
function sessionCredential() {
  if (!session) return {}
  const left = session.expiresAt === null ? Infinity : session.expiresAt - Date.now()
  // Expired and not renewed yet (the timer is late, or the last renewal failed a while ago).
  if (left <= 0 && Date.now() - renewedAt >= RENEW_RETRY_MS) void renewSession()
  if (left <= 0) return {}
  return {
    DSH_MESHY_CREDENTIAL: session.token,
    DSH_MESHY_REGION: session.region,
    ...(session.subject ? { DSH_MESHY_SUBJECT: session.subject } : {}),
  }
}

/** What the host's reads answer while its sign-in's token has expired and could not be renewed. */
const EXPIRED = Object.freeze({
  ok: false,
  result: null,
  error: { code: 'auth', message: 'The Meshy sign-in has expired and could not be renewed; sign in again.' },
})

/** What one shell call gets: the CLI, the session while signed in, and a writable journal. */
export function shellFacts(execution) {
  const facts = { DSH_MESHY_NODE: NODE, DSH_MESHY_CLI: cli() }
  const header = execution?.agent?.session?.header
  const cwd = header?.cwd
  if (typeof header?.id === 'string' && header.id && typeof cwd === 'string' && cwd) {
    seenSessions.set(header.id, { cwd, createdAt: parseTimestamp(header.createdAt) })
  }
  if (typeof cwd === 'string' && cwd) facts.DSH_MESHY_STATE_DIR = sessionStateDir(cwd, header?.id)
  return Object.assign(facts, sessionCredential())
}

/** Sign-ins running or just ended, by the flow id the settings page polls with. */
const logins = new Map()
/** The sign-in running for each region. */
const signingIn = new Map()

/**
 * Start a browser sign-in on the host. `auth login` prints the link and the code on stderr, then
 * waits until the user approves them or the code expires; the session is re-read when it ends.
 * One sign-in per region runs at a time. `shown` resolves to what the user needs once the CLI has
 * printed it, `done` to the CLI's envelope when it exits.
 */
function startLogin(region) {
  if (signingIn.has(region)) return signingIn.get(region)
  const attempt = { region, flowId: randomBytes(16).toString('base64url') }
  let show
  let refuse
  attempt.shown = new Promise((resolve, reject) => { show = resolve; refuse = reject })
  attempt.shown.catch(() => {})
  let url = null
  let link = null
  let code = null
  const reveal = (expiresIn = 600) => {
    if (url) show({ status: 'waiting_for_approval', verification_url: link ?? url, user_code: code, expires_in: expiresIn })
  }
  const signal = lifetime?.signal
  attempt.done = meshy(['auth', 'login', '--region', region], {
    timeoutMs: LOGIN_TIMEOUT_MS,
    signal,
    onStderrLine: (line) => {
      const first = SIGN_IN_LINE.exec(line)
      if (first) {
        url = first[1]
        code = first[2]
        // The expiry comes on a line of its own; without one the code shows with the usual 10 minutes.
        setTimeout(reveal, 1000).unref?.()
        return
      }
      const complete = SIGN_IN_LINK.exec(line)
      if (complete) {
        link = complete[1]
        return
      }
      const expiry = SIGN_IN_EXPIRY.exec(line)
      if (expiry && expiry[0] !== 'expires in ') {
        const [, h = 0, m = 0, sec = 0] = expiry
        reveal(Math.round(Number(h) * 3600 + Number(m) * 60 + Number(sec)))
      }
    },
  })
    .catch((err) => ({ ok: false, error: { message: String(err?.message ?? err) } }))
    .then(async (out) => {
      if (signingIn.get(region) === attempt) signingIn.delete(region)
      refuse(new Error(out.error?.message ?? 'the Meshy CLI could not start a sign-in'))
      setTimeout(() => logins.delete(attempt.flowId), LOGIN_KEPT_MS).unref?.()
      if (out.ok && !unloaded(signal)) await rereadSession()
      return out
    })
  logins.set(attempt.flowId, attempt)
  signingIn.set(region, attempt)
  return attempt
}

/** Start a browser sign-in (or join the one running for the region) and resolve to its link and code. */
export function signIn(region) {
  return startLogin(region).shown
}

const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
const failure = (envelope, status = 502) => json({ error: envelope.error?.message ?? 'the Meshy CLI failed' }, status)

async function body(request) {
  try {
    const value = await request.json()
    return typeof value === 'object' && value !== null ? value : undefined
  } catch {
    return undefined
  }
}

export async function readAuthStatus(signal = lifetime?.signal) {
  // Both reads stop when the plugin unloads, and nothing follows a read that ends afterwards.
  const auth = await meshy(['auth', 'status'], { signal })
  const r = auth.result ?? {}
  const authenticated = auth.ok === true && r.authenticated === true
  // `auth status` only reads the credentials file; the free balance read is what shows the site
  // takes the credential (and it renews a stored login that has expired).
  const balance = authenticated && !unloaded(signal)
    ? await meshy(['balance', 'get'], { timeoutMs: 30_000, signal })
    : null
  const text = (v) => typeof v === 'string' && v ? v : null
  return {
    authenticated,
    verified: balance?.ok === true,
    method: !authenticated ? null : r.kind === 'oauth' ? 'browser' : 'apiKey',
    account: r.account && (text(r.account.name) || text(r.account.email)) ? { name: text(r.account.name), email: text(r.account.email) } : null,
    region: regionOf(r.base_url),
    balance: typeof balance?.result?.balance === 'number' ? balance.result.balance : null,
    hint: text((balance ?? auth).error?.hint),
  }
}

export async function status() {
  const signal = lifetime?.signal
  // The host's own runner, so on Windows a stop ends the binary rather than only its launcher.
  const command = hostCommand(['--version'])
  const version = await run(command.cmd, command.args, 30_000, hostEnv(command.env), signal).catch(() => undefined)
  if (!version || version.code !== 0) return json({ cli: null, error: 'Meshy CLI not found: reinstall the Meshy plugin' })
  return json({
    cli: { version: version.stdout.trim() },
    auth: await readAuthStatus(signal),
  })
}

function compare(a, b) {
  const x = RELEASE.exec(String(a)), y = RELEASE.exec(String(b))
  if (!x || !y) return NaN
  for (let i = 1; i <= 3; i++) if (x[i] !== y[i]) return Number(x[i]) - Number(y[i])
  return 0
}

export function pickUpdate(packument, current, now = Date.now()) {
  const latest = packument?.['dist-tags']?.latest
  let best = null
  for (const version of Object.keys(packument?.versions ?? {})) {
    const age = now - Date.parse(packument.time?.[version])
    if (compare(version, current) > 0 && compare(version, latest) <= 0 && age >= RELEASE_AGE_MS && (best === null || compare(version, best) > 0)) best = version
  }
  return best
}

let packument = null
let checkedAt = 0
let checking = null

function checkForUpdate() {
  if (Date.now() - checkedAt < UPDATE_CHECK_MS) return Promise.resolve()
  checking ??= (async () => {
    const done = new AbortController()
    try {
      packument = await Promise.any(REGISTRIES.map(async (url) => {
        const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.any([done.signal, AbortSignal.timeout(15_000)]) })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      }))
      checkedAt = Date.now()
    } catch {
      // Offline or both registries unreachable: no notice.
    } finally {
      done.abort()
      checking = null
    }
  })()
  return checking
}

export async function update() {
  await checkForUpdate()
  return json({ version: VERSION, update: pickUpdate(packument, VERSION) })
}

export async function loginStart(request) {
  const input = await body(request)
  const region = input?.region ?? 'global'
  if (!input || !REGIONS.has(region)) return json({ error: 'region must be global or cn' }, 400)
  const attempt = startLogin(region)
  let view
  try {
    view = await attempt.shown
  } catch (err) {
    return json({ error: String(err?.message ?? err) }, 502)
  }
  return json({ verification_url: view.verification_url, user_code: view.user_code, flow_id: attempt.flowId, expires_in: view.expires_in })
}

/** Wait up to LOGIN_POLL_MS for the sign-in to end: 202 while it still waits for the approval. */
export async function loginFinish(request) {
  const input = await body(request)
  if (typeof input?.flow_id !== 'string' || !FLOW_ID.test(input.flow_id)) return json({ error: 'invalid flow_id' }, 400)
  const attempt = logins.get(input.flow_id)
  if (!attempt) return json({ error: 'This sign-in has ended or its code expired: start it again.' }, 410)
  let timer
  const done = await Promise.race([attempt.done, new Promise((resolve) => { timer = setTimeout(resolve, LOGIN_POLL_MS, null) })])
  clearTimeout(timer)
  if (!done) return json({ status: 'pending' }, 202)
  if (!done.ok) return failure(done)
  return json({ status: done.result?.status ?? 'logged_in' })
}

export async function logout() {
  const out = await meshy(['auth', 'logout'])
  await rereadSession(out.ok)
  return out.ok ? json({ status: 'logged_out' }) : failure(out)
}

function headerFacts(header) {
  if (!header || typeof header !== 'object') return null
  const cwd = typeof header.cwd === 'string' && header.cwd ? header.cwd : null
  if (!cwd) return null
  return { cwd, createdAt: parseTimestamp(header.createdAt) }
}

function getService(ctx, name) {
  if (!ctx || typeof ctx !== 'object') return undefined
  if (typeof ctx.get === 'function') return ctx.get(name)
  return ctx[name]
}

/**
 * Resolve a session's `{ cwd, createdAt }`: the live session's header (`ctx.sessions.get(id)`),
 * else the stored one (`ctx.sessionPersistence.stat(id)`), else a header seen in a shell call.
 */
export async function resolveSession(ctx, sessionId) {
  if (typeof sessionId !== 'string' || !sessionId) return null
  try {
    const live = getService(ctx, 'sessions')?.get?.(sessionId)
    const facts = headerFacts(live?.header)
    if (facts) return facts
  } catch {
    // Fall through to the stored header.
  }
  try {
    const stored = await getService(ctx, 'sessionPersistence')?.stat?.(sessionId)
    const facts = headerFacts(stored?.header)
    if (facts) return facts
  } catch {
    // Fall through to headers seen in shell calls.
  }
  return seenSessions.get(sessionId) ?? null
}

// A model the host downloaded to preview a task sent without file links (on a plan whose downloads
// are not counted) is kept in the user's cache for its next preview: the newest ones, up to this
// many and this size in all.
const KEPT_MODELS = 40
const KEPT_MODEL_BYTES = 1 << 30
// Asking for the link and taking the file, up to MAX_GLB: as long as a Showcase work's download.
const DOWNLOAD_TIMEOUT_MS = 600_000
/** A plan whose downloads read as not counted, for a task whose download the API just refused: none is tried, no plan named. */
const REFUSED = Object.freeze({ plan: null, unmetered: false })

/** Where the host keeps the models it downloaded for previews: meshy-dsh/models in the user's cache directory. */
function modelCacheDir() {
  const home = homedir()
  const base = process.platform === 'darwin' ? join(home, 'Library', 'Caches')
    : process.platform === 'win32' ? process.env.LOCALAPPDATA || join(home, 'AppData', 'Local')
    : process.env.XDG_CACHE_HOME || join(home, '.cache')
  return join(base, 'meshy-dsh', 'models')
}

/** The `meshy download --asset` key of a GLB variant (lib/tasks.js `glbsOf`), or null for a name that is none. */
function variantAsset(variant) {
  if (variant === 'model') return 'model_urls.glb'
  if (variant === 'rigged') return 'rigged_character_glb_url'
  if (variant === 'animation') return 'animation_glb_url'
  if (variant === 'motion') return 'motion_url'
  return /^[a-z0-9]+$/.test(variant) ? `basic_animations.${variant}_glb_url` : null
}

function createHostRuntime(ctx, { cliImpl = meshy, eventsBus = createEventBus(), now = Date.now, currentOrigin = () => apiOrigin, modelCache = modelCacheDir(), fetchImpl } = {}) {
  const catalog = createCatalog({ cli: cliImpl })
  // Kept per sign-in (`currentAccount`), so once the session is re-read after a sign-out or a
  // sign-in to another account, site or key, the earlier sign-in's reads are not served; and what
  // was being read across such a change is read again (`asSignedIn`) before it is answered.
  // They read as the sign-in the host read, handed over as to a shell call, so what they read is
  // the account `currentAccount()` names and not whatever the credentials file holds by then. While
  // that sign-in is unknown they read with the file, and nothing is kept.
  const readCli = async (args, opts) => {
    const run = (handed) => cliImpl(args, { ...opts, extraEnv: { ...opts?.extraEnv, ...handed } })
    // A task bound to the stored profile it was created with (`bind`) is read with that profile from
    // the file, as the native tool's create was: the CLI refuses `--profile` beside a handed-over
    // credential.
    if (accountSeen === null || args.some((a) => a === '--profile' || a.startsWith('--profile='))) return run({})
    let handed = sessionCredential()
    if (!handed.DSH_MESHY_CREDENTIAL) {
      // Its token expired unrenewed (a renewal is asked for): wait for the renewal, and with no
      // token after it answer signed out, rather than read whichever login the file holds by now.
      await renewing
      handed = sessionCredential()
      if (!handed.DSH_MESHY_CREDENTIAL) return EXPIRED
    }
    const out = await run(handed)
    if (!isAuthError(out)) return out
    // A renewal may have replaced the token meanwhile, and the API refuse the old one at once: wait
    // for a renewal running, read the session again, and try once more if it now holds another
    // token. (If that is another sign-in, the answer is not kept and `asSignedIn` reads again.)
    await renewing
    await refreshSession()
    const now = sessionCredential()
    if (!now.DSH_MESHY_CREDENTIAL || now.DSH_MESHY_CREDENTIAL === handed.DSH_MESHY_CREDENTIAL) return out
    return run(now)
  }
  const taskReads = createTaskStates({ cli: readCli, catalog, account: currentAccount })
  const libraryReads = createLibraryReader({ cli: readCli, account: currentAccount })
  const taskStates = { ...taskReads, get: asSignedIn(taskReads.get) }
  const library = { ...libraryReads, list: asSignedIn(libraryReads.list) }

  // Each sign-in's plan (lib/plan.js): the host reads Meshy's userinfo itself (`fetchImpl`, the
  // global fetch by default), with the token it hands to its CLI calls, on that sign-in's site, as
  // `readCli` reads with it: an expired token waits for its renewal, and one the API refuses (401)
  // is tried once more if a renewal has replaced it meanwhile. A task bound to a stored profile is
  // read and downloaded with that profile, so its plan is the profile's, read with the token the
  // credentials file holds for it. One read serves every caller waiting for the same key (the viewer
  // and the agent's tools alike), so only the plugin's unload stops it: a caller that stops (an
  // agent's `download`) only stops waiting for it.
  const PROFILE_KEY = 'profile '
  const readPlan = async (key) => {
    const opts = { fetchImpl, signal: lifetime?.signal }
    if (key.startsWith(PROFILE_KEY)) return readStoredUserinfo(cliImpl, key.slice(PROFILE_KEY.length), opts)
    let token = sessionCredential().DSH_MESHY_CREDENTIAL
    if (!token) {
      await renewing
      token = sessionCredential().DSH_MESHY_CREDENTIAL
      if (!token) return null
    }
    const reply = await readUserinfo(currentOrigin(), token, opts)
    if (reply?.status !== 401) return reply
    await renewing
    await refreshSession()
    const renewed = sessionCredential().DSH_MESHY_CREDENTIAL
    if (!renewed || renewed === token) return reply
    return readUserinfo(currentOrigin(), renewed, opts)
  }
  const plans = createPlans({ now, read: readPlan })
  const planKey = (taskId) => {
    const named = taskReads.profileOf(taskId)
    return named ? `${PROFILE_KEY}${named}` : currentAccount()
  }
  /** When the API refused a task's download for its plan, by plan key and task: none is tried again for a while. */
  const refused = new Map()

  /**
   * What may be done with the files of `taskId` sent without links: the plan of the sign-in that
   * reads it, except that one whose downloads read as not counted is `REFUSED` for a task whose
   * download the API refused within the time a plan is kept.
   */
  const accessOf = asSignedIn(async (taskId, { fresh = false } = {}) => {
    const key = planKey(taskId)
    const plan = await plans.get(key, { fresh })
    const at = refused.get(`${key} ${taskId}`)
    return plan.unmetered === true && at !== undefined && now() - at < PLAN_TTL_MS ? REFUSED : plan
  })
  const currentPlan = asSignedIn((opts) => plans.get(currentAccount(), opts))

  /** A model's file in the cache, by task and variant: a task is read by its own account only, and served once read. */
  const keptName = (taskId, variant, ext) => `${variant ? `${taskId}.${variant}` : taskId}.${ext}`
  // A print task may have made a 3MF and no GLB: the GLB is asked for first, as the viewer shows it.
  const extsOf = (resource, variant) => variant || !resource.startsWith('print-') ? ['glb'] : ['glb', '3mf']

  /** Whether `name` is kept in the cache; a kept one is marked as just used. */
  async function kept(name) {
    const abs = join(modelCache, name)
    try {
      if (!(await stat(abs)).isFile()) return false
    } catch {
      return false
    }
    const at = new Date()
    await utimes(abs, at, at).catch(() => {})
    return true
  }

  /**
   * Keep the newest models within KEPT_MODELS and KEPT_MODEL_BYTES (the newest one always), and
   * remove what downloads stopped by an exit left behind.
   */
  async function pruneModels() {
    let entries
    try {
      entries = await readdir(modelCache, { withFileTypes: true })
    } catch {
      return
    }
    const files = []
    for (const entry of entries) {
      const abs = join(modelCache, entry.name)
      const info = await stat(abs).catch(() => null)
      if (!info) continue
      if (entry.isDirectory() && entry.name.startsWith('.part-') && Date.now() - info.mtimeMs > STALE_MS) {
        await rm(abs, { recursive: true, force: true }).catch(() => {})
      } else if (entry.isFile()) {
        files.push({ abs, size: info.size, at: info.mtimeMs })
      }
    }
    files.sort((a, b) => b.at - a.at)
    let total = 0
    for (const [i, file] of files.entries()) {
      total += file.size
      if (i > 0 && (i >= KEPT_MODELS || total > KEPT_MODEL_BYTES)) await rm(file.abs, { force: true }).catch(() => {})
    }
  }

  const keeping = new Map()
  /**
   * A task's model in the cache: the one kept, else saved there with `meshy download` (in a
   * directory of its own, so only a whole file lands there), one at a time per file. Resolves to
   * `{ name }`, or to `{ failed }` with the CLI's envelope. A page that lets go does not stop a
   * download: its next preview finds the file kept.
   */
  function keepModel(resource, taskId, variant) {
    const id = `${taskId} ${variant ?? ''}`
    let pending = keeping.get(id)
    if (pending) return pending
    pending = (async () => {
      for (const ext of extsOf(resource, variant)) {
        if (await kept(keptName(taskId, variant, ext))) return { name: keptName(taskId, variant, ext) }
      }
      await mkdir(modelCache, { recursive: true })
      const part = await mkdtemp(join(modelCache, '.part-'))
      try {
        const named = taskReads.profileOf(taskId)
        let failed
        for (const ext of extsOf(resource, variant)) {
          const name = keptName(taskId, variant, ext)
          const out = await readCli([
            'download', taskId, ...(named ? [`--profile=${named}`] : []), '-o', join(part, name),
            ...(variant ? ['--asset', variantAsset(variant)] : []),
          ], { timeoutMs: DOWNLOAD_TIMEOUT_MS, workspace: part, signal: lifetime?.signal })
          failed = out
          if (out?.ok) {
            // A format the API sends zipped is saved under another name: then there is nothing to show.
            const moved = await rename(join(part, name), join(modelCache, name)).then(() => true, () => false)
            if (moved) {
              void pruneModels()
              return { name }
            }
            failed = { ok: false, error: { message: 'the download saved no model to preview' } }
          } else if (out?.error?.code === 'credit' || out?.error?.code === 'auth' || (out?.error?.code === 'validation' && out?.error?.http_status === 403)) {
            break
          }
        }
        return { failed }
      } finally {
        await rm(part, { recursive: true, force: true }).catch(() => {})
      }
    })().finally(() => keeping.delete(id))
    keeping.set(id, pending)
    return pending
  }

  /**
   * Answer a failed download: refused for the plan (the plan kept was out of date), read the plan
   * again and say it does not download; refused for the sign-in, ask for a new one.
   */
  async function downloadFailed(key, taskId, out) {
    const code = out?.error?.code
    if (code === 'credit') {
      // Held off at once, so a preview asked for while the plan is read again starts no download;
      // and only while the plan read again still says uncounted, so an upgrade after it is not held off.
      const id = `${key} ${taskId}`
      for (const [k, at] of refused) if (now() - at >= PLAN_TTL_MS) refused.delete(k)
      refused.set(id, now())
      const plan = await plans.get(key, { fresh: true })
      if (plan.unmetered !== true) refused.delete(id)
      return withheldModel(taskId, { plan: plan.unmetered === true ? null : plan.plan, unmetered: false })
    }
    if (isReloginDownloadAuth(out)) {
      return json({ error: 'Sign in to Meshy again to download this model.', code: 'download_auth', taskId }, 403)
    }
    return failure(out ?? {})
  }

  /** The model of a task sent without file links, on a plan whose downloads are not counted. */
  async function serveWithheld(resource, taskId, variant) {
    // The plan a refusal is held against is the one the download began with.
    const key = planKey(taskId)
    const got = await keepModel(resource, taskId, variant)
    return got.name ? serveWorkspaceModel(modelCache, got.name) : downloadFailed(key, taskId, got.failed)
  }

  /** The chat state directories under a workspace (for the whole-workspace view). */
  async function chatStateDirs(cwd) {
    const root = join(cwd, ...SESSIONS_DIR)
    try {
      const names = await readdir(root, { withFileTypes: true })
      return names.filter((d) => d.isDirectory()).slice(0, 200).map((d) => join(root, d.name))
    } catch {
      return []
    }
  }

  /**
   * A chat's operation records, newest first: its own CLI state directory, plus the shared journal
   * of plugin versions before 0.4.0, attributed by time (records started since the chat began).
   */
  async function chatJournal(meta, sessionId, scope) {
    const dirs = scope === 'workspace' ? await chatStateDirs(meta.cwd) : [sessionStateDir(meta.cwd, sessionId)]
    const legacySince = scope === 'workspace' ? 0 : Math.max(0, (meta.createdAt || 0) - 5000)
    const lists = await Promise.all([
      readJournal(join(meta.cwd, ...JOURNAL), { since: legacySince }),
      ...dirs.map((dir) => readJournal(join(dir, 'operations'))),
    ])
    const byId = new Map()
    for (const r of lists.flat()) if (!byId.has(r.operationId)) byId.set(r.operationId, r)
    return [...byId.values()].sort((a, b) => b.startedAt - a.startedAt).slice(0, 50)
  }

  // A whole batch, read again if the sign-in changed while any of it was read.
  const sessionTasks = asSignedIn(readSessionTasks)
  async function readSessionTasks(sessionId, { light = false, scope = 'session', fallback } = {}) {
    const meta = (await resolveSession(ctx, sessionId)) ?? (fallback?.cwd ? { cwd: fallback.cwd, createdAt: parseTimestamp(fallback.createdAt) } : null)
    if (!meta?.cwd) return light ? { workspace: null, tasks: [] } : { workspace: null, tasks: [], models: [] }
    const records = await chatJournal(meta, sessionId, scope)
    if (light) {
      return {
        workspace: meta.cwd,
        tasks: records.map((r) => ({ id: r.operationId, startedAt: r.startedAt })),
      }
    }

    // A record another CLI submitted to a different API origin cannot be read with this sign-in.
    const here = currentOrigin()
    const foreign = (r) => Boolean(here && r.apiOrigin && r.apiOrigin !== here)
    const [models, assets, states] = await Promise.all([
      listModels(meta.cwd),
      readAssetIndex(meta.cwd),
      // Each read as it comes (`taskReads`): if the sign-in changed, the whole batch is read again.
      // A task the native tool submitted with a profile is read with it, whatever site that
      // profile is on; any other task only when it is on this sign-in's site.
      Promise.all(records.map((r) => {
        if (r.state !== 'accepted' || !r.taskId || (!taskReads.profileOf(r.taskId) && foreign(r))) return undefined
        return taskReads.get(r.resource, r.taskId)
      })),
    ])
    const tasks = records.map((r, i) => {
      const state = states[i]
      const v = state?.view ?? null
      const saved = r.taskId ? assets[r.taskId] ?? null : null
      // A row is stale when its task cannot be read (another API origin, a 404, a failed read),
      // or it has not finished a day after it started: no live status is shown, and nothing
      // should keep polling it.
      const unread = r.state === 'accepted' && Boolean(r.taskId) && !v
      const unfinished = !r.error && !TERMINAL.has(v?.status) && now() - r.startedAt > STALE_MS
      const stale = unread || unfinished
      return {
        id: r.operationId,
        resource: r.resource,
        kind: outputKind(v) ?? saved?.kind ?? kindOfResource(r.resource),
        taskId: r.taskId,
        callId: saved?.callId ?? null,
        jobId: saved?.jobId ?? null,
        stage: saved?.stage ?? null,
        startedAt: r.startedAt,
        journal: r.state,
        submitError: r.error,
        status: stale ? null : (v?.status ?? null),
        ...(stale ? { stale: true } : {}),
        progress: stale ? null : (v?.progress ?? null),
        title: saved?.title ?? v?.name ?? v?.prompt ?? null,
        name: v?.name ?? null,
        prompt: v?.prompt ?? saved?.prompt ?? null,
        type: v?.type ?? null,
        createdAt: v?.createdAt ?? null,
        finishedAt: v?.finishedAt ?? null,
        expiresAt: v?.expiresAt ?? null,
        credits: v?.credits ?? null,
        thumbnail: v?.thumbnail ?? null,
        model: Boolean(v?.glb || v?.printFile),
        withheld: Boolean(v?.withheld),
        region: r.apiOrigin || here ? regionOf(r.apiOrigin || here) : null,
        variants: v?.variants ?? [],
        formats: v?.formats ?? [],
        localFile: saved?.file ?? null,
        files: saved?.files ?? [],
        input: saved?.input ?? null,
        parentTaskId: v?.parentTaskId ?? null,
        rigType: v?.rigType ?? null,
        motion: v?.motion ?? null,
        error: v?.error ?? null,
        readError: state ? (state.failed ?? null) : foreign(r) ? 'submitted through another Meshy API; not readable with this sign-in' : null,
      }
    })

    // Fill localFile from workspace models if a file name contains the task id and wasn't cached yet.
    for (const t of tasks) {
      if (!t.localFile && t.taskId) {
        const match = models.find((m) => m.file.includes(t.taskId))
        if (match) t.localFile = match.file
      }
    }

    return { workspace: meta.cwd, tasks, models }
  }

  async function handleTasks(request) {
    const url = new URL(request.url)
    const sessionId = url.searchParams.get('session') ?? ''
    if (!sessionId) return json({ workspace: null, tasks: [], models: [] })
    // Private client cursor check. No CLI or workspace read while idle.
    if (url.searchParams.has('changes')) {
      const after = url.searchParams.get('changes')
      const project = after && after !== eventsBus.cursor ? await eventFilter(sessionId, true) : null
      return json(eventsBus.changes(sessionId, after, project))
    }
    const light = url.searchParams.get('light') === '1'
    const scope = url.searchParams.get('scope') === 'workspace' ? 'workspace' : 'session'
    return json(await sessionTasks(sessionId, { light, scope }))
  }

  async function handleLibrary(request) {
    const url = new URL(request.url)
    const limitParam = url.searchParams.get('limit')
    const limit = limitParam ? Number.parseInt(limitParam, 10) : 24
    const resource = url.searchParams.get('resource') || undefined
    const refresh = url.searchParams.get('refresh') === '1'
    try {
      return json(await library.list({ resource, limit, refresh }))
    } catch (err) {
      return json({ error: String(err?.message ?? err) }, err?.statusCode ?? 500)
    }
  }

  // Only a plan known not to download names an upgrade; while it is unknown no plan is named.
  const withheldModel = (taskId, { plan, unmetered }) => json({
    error: unmetered === false
      ? 'Preview this model on Meshy or upgrade your plan to download it.'
      : 'Preview and download this model on the Meshy website.',
    code: 'links_withheld', taskId, plan, unmetered,
  }, 403)

  async function handleModel(request) {
    const url = new URL(request.url)
    const work = url.searchParams.get('work')
    if (work !== null) {
      // `variant` picks one of a work's models by its listed id (lib/tasks.js WORK_MODELS); anything else is refused.
      const address = workModelUrl(work, url.searchParams.get('site'), url.searchParams.get('variant'))
      if (!address) return json({ error: 'no such model for this work' }, 404)
      try {
        // Up to 221 MB as delivered: more time than a generated model's two minutes.
        return await fetchModel(address, { withSize: true, timeoutMs: 600_000, signal: request.signal })
      } catch (err) {
        return json({ error: String(err?.message ?? err) }, err?.statusCode ?? 502)
      }
    }
    const sessionId = url.searchParams.get('session')
    const file = url.searchParams.get('file')
    if (sessionId && file) {
      const meta = await resolveSession(ctx, sessionId)
      if (!meta?.cwd) return json({ error: 'session workspace not found' }, 404)
      try {
        const { rel } = await resolveWorkspaceFile(meta.cwd, file, { allowedExts: MODEL_EXTS })
        const [assets, records] = await Promise.all([readAssetIndex(meta.cwd), chatJournal(meta, sessionId, 'session')])
        for (const { taskId, resource } of records) {
          if (!taskId) continue
          const saved = assets[taskId]
          if (!rel.includes(taskId) && saved?.file !== rel && !saved?.files?.includes(rel)) continue
          if (!(await taskStates.get(resource, taskId))?.view?.withheld) continue
          const access = await accessOf(taskId)
          if (access.unmetered !== true) return withheldModel(taskId, access)
        }
        return await serveWorkspaceModel(meta.cwd, rel)
      } catch (err) {
        return json({ error: String(err?.message ?? err) }, err?.statusCode ?? 400)
      }
    }

    const resource = url.searchParams.get('resource')
    const taskId = url.searchParams.get('task')
    if (!resource || !taskId || !catalog.taskArgs(resource, 'get', taskId)) {
      return json({ error: 'provide (resource, task), (session, file) or work' }, 400)
    }
    if (url.searchParams.get('access') === '1') {
      // Asked again after a visit to Meshy (an upgrade, say): the task and the plan are read anew.
      const [state, access] = await Promise.all([taskStates.get(resource, taskId, { fresh: true }), accessOf(taskId, { fresh: true })])
      const view = state?.view
      return json({ available: Boolean(view?.glb || view?.printFile) || (Boolean(view?.withheld) && access.unmetered === true), ...access })
    }
    const state = await taskStates.get(resource, taskId)
    // `variant` picks one GLB of a task that has several (a rigging task's walking/running).
    const variant = url.searchParams.get('variant')
    // A task with no GLB shows its print file (a multi-color 3MF).
    const glb = variant ? state?.view?.glbs?.[variant] : state?.view?.glb ?? state?.view?.printFile
    // Files sent without links are downloaded only on a plan whose downloads are not counted.
    if (state?.view?.withheld) {
      if (variant && !variantAsset(variant)) return json({ error: `no ${variant} model for this task` }, 404)
      const access = await accessOf(taskId)
      if (access.unmetered !== true) return withheldModel(taskId, access)
      try {
        return await serveWithheld(resource, taskId, variant)
      } catch (err) {
        return json({ error: String(err?.message ?? err) }, err?.statusCode ?? 502)
      }
    }
    if (!glb) {
      return json({ error: state?.failed ?? (variant ? `no ${variant} model for this task` : 'model not available for this task') }, 404)
    }
    try {
      return await fetchModel(glb)
    } catch (err) {
      return json({ error: String(err?.message ?? err) }, err?.statusCode ?? 502)
    }
  }

  /** The signed-in account's plan, `{ plan, unmetered }` (`fresh=1`: read anew). */
  async function handleAccess(request) {
    const fresh = new URL(request.url).searchParams.get('fresh') === '1'
    return json(await currentPlan({ fresh }))
  }

  /** A Showcase work's film as delivered, whole, by the work's id: the page never names an address. */
  async function handleFilm(request) {
    const url = new URL(request.url)
    const address = workFilmUrl(url.searchParams.get('work'), url.searchParams.get('site'))
    if (!address) return json({ error: 'no film for this work' }, 404)
    try {
      return await fetchModel(address, { withSize: true, timeoutMs: 600_000, signal: request.signal })
    } catch (err) {
      return json({ error: String(err?.message ?? err) }, err?.statusCode ?? 502)
    }
  }

  async function eventFilter(sessionId, scoped = false) {
    const meta = await resolveSession(ctx, sessionId)
    const root = meta?.cwd && await realpath(meta.cwd).catch(() => meta.cwd)
    return (event) => {
      // The client follows one chat. Only unaddressed announcements need
      // workspace routing there. The existing event stream supports both.
      if (scoped && event.sessionId && event.sessionId !== sessionId) return null
      const shared = event.workspace && (event.workspace === root || event.workspace === meta?.cwd)
      if (event.sessionId !== sessionId && !shared) return null
      const { sessionId: _s, workspace: _w, ...payload } = event
      return payload
    }
  }

  async function handleEvents(request, lifetime) {
    const url = new URL(request.url)
    const sessionId = url.searchParams.get('session') ?? ''
    if (!sessionId) return json({ error: 'session is required' }, 400)
    const signal = lifetime ? AbortSignal.any([request.signal, lifetime]) : request.signal
    const project = await eventFilter(sessionId)
    const encoder = new TextEncoder()
    let cleanup
    const stream = new ReadableStream({
      start(controller) {
        let unsubscribe, pingTimer
        const stop = () => {
          cleanup()
          controller.close()
        }
        cleanup = () => {
          signal.removeEventListener('abort', stop)
          unsubscribe?.()
          clearInterval(pingTimer)
        }
        if (signal.aborted) return stop()
        signal.addEventListener('abort', stop, { once: true })
        const push = chunk => controller.enqueue(encoder.encode(chunk))
        push('retry: 3000\n\n')
        pingTimer = setInterval(() => push(': ping\n\n'), SSE_PING_MS)
        pingTimer.unref?.()

        unsubscribe = eventsBus.subscribe(event => {
          const payload = project(event)
          if (payload) push(`data: ${JSON.stringify(payload)}\n\n`)
        })
      },
      cancel() { cleanup() },
    })

    return new Response(stream, {
      status: 200,
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      },
    })
  }

  async function handleEnvHdr() {
    const stream = Readable.toWeb(createReadStream(ENV_HDR_PATH))
    return new Response(stream, {
      status: 200,
      headers: {
        'content-type': 'application/octet-stream',
        'cache-control': 'public, max-age=86400',
      },
    })
  }

  // The tools key a plan by the profile a command names (none for the sign-in in use): the same
  // plans as the viewer's, so a sign-in to another account is not served the earlier one's.
  const toolKey = (profile) => profile ? `${PROFILE_KEY}${profile}` : currentAccount()
  const toolPlans = {
    get: (profile, opts) => plans.get(toolKey(profile), opts),
    forget: (profile) => plans.forget(toolKey(profile)),
  }
  const { tools, meshyTool } = createTools({ ctx, cli: cliImpl, catalog, signIn, events: eventsBus, bindProfile: taskReads.bind, plans: toolPlans })

  const service = createMeshyService({
    getStatus: async () => {
      const auth = await readAuthStatus()
      return {
        authenticated: auth.authenticated,
        verified: auth.verified,
        region: auth.region,
        account: auth.account,
        balance: auth.balance,
      }
    },
    sessionTasks,
    library,
    taskStates,
    events: eventsBus,
    meshyTool,
  })

  const handleInput = createInputRoute({
    workspaceOf: async (sessionId) => (await resolveSession(ctx, sessionId))?.cwd ?? null,
  })

  const routes = [
    ['/api/meshy.status', 'GET', status],
    ['/api/meshy.update', 'GET', update],
    ['/api/meshy.login', 'POST', loginStart],
    ['/api/meshy.login.finish', 'POST', loginFinish],
    ['/api/meshy.logout', 'POST', logout],
    ['/api/meshy.tasks', 'GET', handleTasks],
    ['/api/meshy.library', 'GET', handleLibrary],
    ['/api/meshy.model', 'GET', handleModel],
    ['/api/meshy.access', 'GET', handleAccess],
    ['/api/meshy.film', 'GET', handleFilm],
    ['/api/meshy.input', 'POST', handleInput],
    ['/api/meshy.events', 'GET', handleEvents],
    ['/api/meshy.env.hdr', 'GET', handleEnvHdr],
  ]

  return { routes, tools, service, events: eventsBus, taskStates, library, catalog }
}

export { createHostRuntime }

export function apply(ctx) {
  const runtime = createHostRuntime(ctx)

  ctx.effect(() => {
    const own = new AbortController()
    lifetime = own
    void refreshSession()
    const timer = setInterval(refreshSession, SESSION_REFRESH_MS)
    timer.unref?.()
    return () => {
      own.abort()
      clearInterval(timer)
      clearTimeout(renewTimer)
      renewTimer = null
      stopWatching()
    }
  }, 'meshy-dsh: session refresh')

  if (typeof ctx.provide === 'function') {
    ctx.provide('meshy', runtime.service)
  }

  ctx.inject(['shellEnv'], (inner) => {
    inner.shellEnv.register({ name: 'meshy', variables: SHELL_VARIABLES, resolve: shellFacts })
  })

  ctx.inject(['tools'], (inner) => {
    for (const tool of runtime.tools) inner.tools.register(tool)
  })

  ctx.inject(['systemPrompt'], (inner) => {
    registerCompose(inner, ctx)
  })

  ctx.inject(['connection'], (inner) => {
    const streams = new AbortController()
    inner.effect(() => () => streams.abort(), 'meshy-dsh: close event streams')
    for (const [path, method, handle] of runtime.routes) {
      const fetch = path === '/api/meshy.events' ? request => handle(request, streams.signal) : handle
      inner.effect(() => inner.connection.fetch.register({
        path,
        methods: [method],
        requestBody: 'buffered',
        fetch: (request) => fetch(request).catch((err) => json({ error: String(err?.message ?? err) }, 500)),
      }), `meshy-dsh: ${path}`)
    }
  })
}
