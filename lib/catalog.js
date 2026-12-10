// What the bundled Meshy CLI says about its API commands (`meshy schema`): each one's command words,
// HTTP method and billing (`may-charge` for one that may spend credits). The plugin reads it
// instead of keeping its own list, so a CLI release with a new or renamed API command needs no
// change here. The commands the CLI writes itself (`make`, `tasks wait`, `api`, `creative-lab`)
// follow its documented rules below.
import { resourceOf, TASK_ID } from './tasks.js'

/** A command or resource name as the CLI prints them (`image-to-3d.create`, `creative-lab.figure.build`). */
const NAME = /^[a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)*$/
/** The verbs of a Creative Lab stage (`meshy creative-lab figure build create`). */
const STAGE_VERBS = new Set(['create', 'get', 'list', 'delete', 'wait', 'download'])

/** The CLI's listing, kept only where each entry has a usable name; null when it cannot be read. */
export function parseSchema(envelope) {
  const raw = envelope?.ok ? envelope.result?.commands : null
  if (!Array.isArray(raw)) return null
  const items = []
  for (const it of raw) {
    if (typeof it?.command !== 'string' || !NAME.test(it.command)) continue
    items.push({
      name: it.command,
      tokens: it.command.split('.'),
      method: typeof it.method === 'string' ? it.method.toUpperCase() : null,
      billing: typeof it.billing === 'string' ? it.billing : null,
    })
  }
  return items.length > 0 ? items : null
}

/**
 * Whether one CLI command spends credits (`paid`, so the user approves it first) and whether it
 * can run for minutes (`long`, so it runs as a background job). Paid: `make`, a POST API command
 * whose billing is not `none`, a Creative Lab `create`, and `api` with a method other than GET;
 * never help or a dry run in the one form the CLI surely reads as such (`endsWith`), which sends
 * nothing. Long: `make`, `tasks wait` and `tasks stream`, a Creative Lab `wait`, and any command
 * that may run with `--wait`. `items` null (the listing could not be read) fails closed: any
 * `create` counts as paid. `resource` is the row a create's task shows as.
 */
export function classify(argv, items) {
  const free = { paid: false, long: false, resource: null, verb: null }
  // `schema` only reads the CLI's own listing, whatever command it describes.
  if (argv[0] === 'help' || argv[0] === 'schema' || endsWith(argv, ['--help', '-h'])) return free
  const dry = endsWith(argv, ['--dry-run'])
  const waits = option(argv, ['--wait']) !== 'off'
  if (argv[0] === 'make') return { paid: !dry, long: !dry, resource: null, verb: null }
  if (argv[0] === 'api') {
    const method = typeof argv[1] === 'string' ? argv[1].toUpperCase() : ''
    return { paid: method !== 'GET', long: false, resource: null, verb: null }
  }
  if (argv[0] === 'tasks' && (argv[1] === 'wait' || argv[1] === 'stream')) {
    return { paid: false, long: true, resource: null, verb: argv[1] }
  }
  if (argv[0] === 'creative-lab') {
    // The verb is the first stage verb that is not a profile's name (`--profile wait`).
    const at = argv.findIndex((a, i) => i > 0 && STAGE_VERBS.has(a) && argv[i - 1] !== '--profile')
    const plain = at > 0 && argv.slice(0, at).every((a) => /^[a-z0-9][a-z0-9-]*$/.test(a))
    const verb = at > 0 ? argv[at] : null
    const resource = plain ? argv.slice(0, at).join('.') : null
    // An option before the verb (`--profile get`) can hide which word is the verb: then any create
    // asks. That only decides the approval; how it runs still follows the verb found.
    const creates = verb === 'create' || (!plain && argv.includes('create'))
    return { paid: creates && !dry, long: !dry && (verb === 'wait' || (creates && waits)), resource, verb }
  }
  let match = null
  for (const it of items ?? []) {
    if (it.tokens.length > argv.length) continue
    if (!it.tokens.every((t, i) => argv[i] === t)) continue
    if (!match || it.tokens.length > match.tokens.length) match = it
  }
  if (!match) {
    const create = argv.includes('create')
    return { paid: create && !dry, long: !dry && waits, resource: null, verb: create ? 'create' : null }
  }
  const verb = match.tokens.at(-1)
  return {
    command: match.name,
    paid: !dry && match.method === 'POST' && match.billing !== 'none',
    long: !dry && waits,
    resource: verb === 'create' ? resourceOf(match.name) : null,
    verb,
  }
}

/** Boolean options of the CLI that never take the next word as their value. */
const SWITCHES = new Set(['--dry-run', '--wait', '--help', '-h', '--version', '-V', '--no-update-check', '--debug'])
const ON = new Set(['1', 't', 'T', 'TRUE', 'true', 'True'])
const OFF = new Set(['0', 'f', 'F', 'FALSE', 'false', 'False'])

/**
 * Whether the call surely runs as help or a dry run. One form counts: the last argument is the
 * bare option (`--dry-run`, `--help`, `-h`), no `--` comes before it, and the argument before it
 * cannot take it as a value (a word, `--name=value`, a switch, or `-o` with its value attached).
 * The CLI reads its options in order and the last occurrence wins, so nothing earlier can turn it
 * off. Any other form is not taken as free.
 */
function endsWith(argv, names) {
  if (argv.length === 0 || !names.includes(argv.at(-1)) || argv.includes('--')) return false
  const prev = argv.length > 1 ? argv.at(-2) : ''
  return !prev.startsWith('-') || prev.includes('=') || SWITCHES.has(prev) || /^-o./.test(prev)
}

/**
 * Whether an argument may take the next one as its value: an option that is not a known switch
 * (the CLI's own, or `switches`, a command's boolean options) and carries no value of its own
 * (`--name=value`, `-o<dir>`); `--` ends the options.
 */
function takesNext(arg, switches) {
  return arg.startsWith('-') && arg !== '--' && !arg.includes('=') && !SWITCHES.has(arg) && !switches?.has(arg) && !/^-o./.test(arg)
}

/** The positional arguments after index `at`: options and the values they may take are left out. */
export function positionalAfter(argv, at) {
  const out = []
  for (let i = at + 1; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('-') || takesNext(argv[i - 1])) continue
    out.push(a)
  }
  return out
}

/**
 * The stored profile a command names with `--profile`, for the balance its approval shows and the
 * task it creates: undefined when it names none, null when that is unclear (two different names,
 * no value, or an occurrence an option before it may take as its value), else the name.
 * `switches` are the command's own boolean options (`switchesOf`), which never take it.
 */
export function profileOf(argv, switches) {
  const end = argv.indexOf('--')
  const head = end < 0 ? argv : argv.slice(0, end)
  const names = []
  head.forEach((a, i) => {
    if (a !== '--profile' && !a.startsWith('--profile=')) return
    const prev = i > 0 ? head[i - 1] : ''
    const unclear = takesNext(prev, switches)
    const name = a === '--profile' ? head[i + 1] ?? '' : a.slice('--profile='.length)
    names.push(unclear || !name || name.startsWith('-') ? null : name)
  })
  if (names.length === 0) return undefined
  return names.every((n) => n !== null && n === names[0]) ? names[0] : null
}

/**
 * How the CLI reads one boolean option: 'on', 'off' or 'unsure'. As in its parser, the last
 * occurrence wins, `--` ends the options and `=` takes a value it reads as true or false. An
 * occurrence right after an option that may take the next word as its value (`--title
 * --dry-run`), or with a value the CLI refuses, is unsure.
 */
function option(argv, names) {
  let state = 'off'
  const end = argv.indexOf('--')
  for (let i = 0; i < (end < 0 ? argv.length : end); i++) {
    const at = argv[i].indexOf('=')
    if (!names.includes(at < 0 ? argv[i] : argv[i].slice(0, at))) continue
    const prev = i > 0 ? argv[i - 1] : ''
    const value = at < 0 ? 'true' : argv[i].slice(at + 1)
    if (prev.startsWith('-') && !prev.includes('=') && !SWITCHES.has(prev)) state = 'unsure'
    else state = ON.has(value) ? 'on' : OFF.has(value) ? 'off' : 'unsure'
  }
  return state
}

/**
 * The CLI's arguments for one verb on one task: `tasks get <id>` reads a task of any type; a
 * Creative Lab stage reads its own (`creative-lab figure build get <id>`). Undefined when the
 * resource name or the id is refused, so a name from a journal record, the asset index or a
 * browser request never becomes anything else.
 */
export function taskArgs(resource, verb, taskId) {
  if (typeof resource !== 'string' || !NAME.test(resource) || typeof taskId !== 'string' || !TASK_ID.test(taskId)) return undefined
  if (resource.startsWith('creative-lab.')) return STAGE_VERBS.has(verb) ? [...resource.split('.'), verb, taskId] : undefined
  return verb === 'get' ? ['tasks', 'get', taskId] : undefined
}

/** The listing read once through `cli(['schema'])` and kept for `ttlMs`; a failed read is retried on the next ask. */
export function createCatalog({ cli, ttlMs = 30 * 60_000, now = Date.now }) {
  let hit = null
  let loading = null

  async function items({ signal } = {}) {
    if (hit && now() - hit.at < ttlMs) return hit.items
    loading ??= (async () => {
      try {
        const parsed = parseSchema(await cli(['schema'], { timeoutMs: 30_000, signal }))
        if (parsed) hit = { at: now(), items: parsed }
        return parsed ?? hit?.items ?? null
      } catch {
        return hit?.items ?? null
      } finally {
        loading = null
      }
    })()
    return loading
  }

  async function classifyArgs(argv, opts) {
    return classify(argv, await items(opts))
  }

  const switches = new Map()
  /**
   * The boolean options of API command `command` (`image-to-3d.create`), read once from its schema
   * (`--enable-pbr`); empty for a command with none, no schema (`make`, Creative Lab) or a schema
   * the CLI could not give, which leaves a profile after such an option unclear.
   */
  async function switchesOf(command, { signal } = {}) {
    if (typeof command !== 'string' || !NAME.test(command)) return new Set()
    if (switches.has(command)) return switches.get(command)
    try {
      const out = await cli(['schema', ...command.split('.')], { timeoutMs: 30_000, signal })
      const flags = out?.ok && Array.isArray(out.result?.flags) ? out.result.flags : null
      if (!flags) return new Set()
      const names = new Set(flags.filter((f) => f?.schema?.type === 'boolean' && typeof f.name === 'string').map((f) => f.name))
      switches.set(command, names)
      return names
    } catch {
      return new Set()
    }
  }

  return { items, taskArgs, classify: classifyArgs, switchesOf }
}
