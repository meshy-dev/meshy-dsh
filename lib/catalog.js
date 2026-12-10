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
 * never help or `--dry-run`, which sends nothing. Long: `make`, `tasks wait` and `tasks stream`,
 * a Creative Lab `wait`, and any command run with `--wait`. `items` null (the listing could not be
 * read) fails closed: any `create` counts as paid. `resource` is the row a create's task shows as.
 */
export function classify(argv, items) {
  const free = { paid: false, long: false, resource: null, verb: null }
  if (argv.some((a) => a === '--help' || a === '-h') || argv[0] === 'help') return free
  const flag = (name) => argv.some((a) => a === name || a === `${name}=true`)
  const dry = flag('--dry-run')
  const waits = flag('--wait')
  if (argv[0] === 'make') return { paid: !dry, long: !dry, resource: null, verb: null }
  if (argv[0] === 'api') {
    const method = typeof argv[1] === 'string' ? argv[1].toUpperCase() : ''
    return { paid: method !== 'GET', long: false, resource: null, verb: null }
  }
  if (argv[0] === 'tasks' && (argv[1] === 'wait' || argv[1] === 'stream')) {
    return { paid: false, long: true, resource: null, verb: argv[1] }
  }
  if (argv[0] === 'creative-lab') {
    const at = argv.findIndex((a, i) => i > 0 && STAGE_VERBS.has(a))
    const verb = at > 0 ? argv[at] : null
    const resource = at > 0 && argv.slice(0, at).every((a) => /^[a-z0-9][a-z0-9-]*$/.test(a)) ? argv.slice(0, at).join('.') : null
    return { paid: verb === 'create' && !dry, long: !dry && (verb === 'wait' || (verb === 'create' && waits)), resource, verb }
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
    paid: !dry && match.method === 'POST' && match.billing !== 'none',
    long: !dry && waits,
    resource: verb === 'create' ? resourceOf(match.name) : null,
    verb,
  }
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

  return { items, taskArgs, classify: classifyArgs }
}
