// Shared browser infrastructure: brand glyphs, the host API, GLB and workspace image loading,
// the lazy three.js viewer chunk, one event cursor and task snapshot per session, the
// Studio opener (dsh's `sidebarRight.openTab` with navigation params) and the stylesheet.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives'
import {
  fileAddress, phaseOf, putInComposer, sessionFileOf,
  type InputActions, type ModelFile, type TaskRow,
} from './workbench.ts'
import { SITES, siteUrl, tagged, type Site } from './sites.ts'
import { planFrom, UNKNOWN_PLAN, type Plan } from './model-access.ts'
import { readForSignIn } from './sign-in-reads.ts'

/** The module loader's lazy chunk import (dsh-client-modules lazy-CJS model). */
declare const require: { async(path: string): Promise<typeof import('./viewer.ts')> }
/** The package icon as a data URL, inlined at build time. */
declare const __MESHY_ICON__: string
/** Meshy mono icon in currentColor (SVG markup), inlined at build time. */
declare const __MESHY_MONO__: string

export const GLB_ID = 'meshy-dsh/glb'
export const PAGE_ID = 'meshy'
export const TASKS_ID = 'meshy-dsh/tasks'
export const TASKS_KIND = 'meshy'
export const PACKAGE = 'meshy-dsh'
export const REPO = 'https://github.com/meshy-dev/meshy-dsh'
export const RELEASES = `${REPO}/releases/tag`
export const UPDATE_POLL_MS = 6 * 3600_000

/** Read workspace files in 2 MiB windows up to 256 MiB. */
export const WINDOW = 2 << 20
export const MAX_GLB = 256 << 20

export { SITES, siteUrl, tagged, type Site }

const CN_ZONES = new Set(['Asia/Shanghai', 'Asia/Chongqing', 'Asia/Chungking', 'Asia/Harbin', 'Asia/Urumqi', 'Asia/Kashgar', 'PRC'])

function guessSite(): Site {
  try {
    return CN_ZONES.has(Intl.DateTimeFormat().resolvedOptions().timeZone) ? 'cn' : 'global'
  } catch {
    return 'global'
  }
}

/** A tiny observable value for module-level state shared by components. */
function observable<V>(initial: V) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(next: V) {
      if (Object.is(next, value)) return
      value = next
      for (const notify of listeners) notify()
    },
    subscribe(notify: () => void) {
      listeners.add(notify)
      return () => { listeners.delete(notify) }
    },
  }
}

const site = observable<Site>(guessSite())
export const setSite = (next: Site): void => site.set(next)
export const useSite = (): Site => useSyncExternalStore(site.subscribe, site.get)

export function docsUrl(s: Site): string {
  return tagged(s === 'global' && /^zh/i.test(globalThis.navigator?.language ?? '') ? `${SITES.global.docs}/zh` : SITES[s].docs)
}

// ---------------------------------------------------------------------------
// Plugin update status and sign-in revisions (Settings, Plugin page, sidebar mark)
// ---------------------------------------------------------------------------
export type PluginInfo = { version: string; update: string | null }
const plugin = observable<PluginInfo | undefined>(undefined)

export async function readPlugin(): Promise<void> {
  try {
    const { status, data } = await api('meshy.update')
    if (status === 200 && typeof data?.version === 'string') {
      plugin.set({ version: data.version, update: typeof data.update === 'string' ? data.update : null })
    }
  } catch {
    // No notice is the safe default.
  }
}
export const usePlugin = (): PluginInfo | undefined => useSyncExternalStore(plugin.subscribe, plugin.get)

const authRevision = observable(0)
export const notifyAuthChanged = (): void => authRevision.set(authRevision.get() + 1)
export const useAuthRevision = (): number => useSyncExternalStore(authRevision.subscribe, authRevision.get)
/** The sign-in revision now, outside rendering: what a read checks when it lands (sign-in-reads.ts). */
export const authRevisionNow = (): number => authRevision.get()

// ---------------------------------------------------------------------------
// The account's plan as far as model downloads go (model-access.ts), kept a few minutes per sign-in
// ---------------------------------------------------------------------------
const PLAN_KEPT_MS = 5 * 60_000
// An unknown plan, or a read that failed, is asked for again sooner: the host keeps a Meshy API's
// lack of one for hours on its own, and reads again after a read of its own that failed.
const UNKNOWN_PLAN_KEPT_MS = 30_000
const planState = observable<{ revision: number; plan?: Plan }>({ revision: -1 })
/** The last read of the plan: under which sign-in, and until when it stands. */
let planRead: { revision: number; until: number } | undefined

/**
 * Read the signed-in account's plan from the host, unless it was read under this sign-in in the
 * last few minutes; `again` reads it now. Only this read sets it: a task's own answer (the plan of
 * the profile it was made with, or a download Meshy refused for that task) stays with its stage.
 */
export function readPlan(again = false): void {
  const revision = authRevisionNow()
  if (!again && planRead?.revision === revision && Date.now() < planRead.until) return
  const read = { revision, until: Date.now() + PLAN_KEPT_MS }
  planRead = read
  // A plan not known still settles the read: the stage offers the website rather than wait.
  const settle = (plan: Plan) => {
    if (plan.unmetered === null) read.until = Date.now() + UNKNOWN_PLAN_KEPT_MS
    notePlan(revision, plan)
  }
  readForSignIn(authRevisionNow, () => api('meshy.access'))
    .then((answer) => { if (answer) settle(answer.status === 200 ? planFrom(answer.data) : UNKNOWN_PLAN) })
    .catch(() => settle(UNKNOWN_PLAN))
}

function notePlan(revision: number, plan: Plan): void {
  if (revision !== authRevisionNow()) return
  const was = planState.get()
  if (was.revision === revision && was.plan?.plan === plan.plan && was.plan?.unmetered === plan.unmetered) return
  planState.set({ revision, plan })
}

/** The plan of the account signed in, undefined until read. Read only while `wanted` (a withheld model is in view). */
export function usePlan(wanted = true): Plan | undefined {
  const revision = useAuthRevision()
  const state = useSyncExternalStore(planState.subscribe, planState.get)
  // Checked on each render, so a plan that has stood its time is read again on the next model shown.
  useEffect(() => { if (wanted) readPlan() })
  return state.revision === revision ? state.plan : undefined
}

// ---------------------------------------------------------------------------
// Host services, set while the corresponding dsh services are mounted
// ---------------------------------------------------------------------------
type Result<V> =
  | { ok: true; value: V }
  | { ok: false; error: { code: string; message?: string; details?: { limit?: number } } }

export type WorkspaceFiles = {
  readBytes(
    sessionId: string,
    path: string,
    options: { range: { offset: number; length: number } },
    signal: AbortSignal,
  ): Promise<Result<{ data: Uint8Array; eof: boolean; bytes?: number; version: string }>>
}

type Snapshot<V> = { getSnapshot(): V; subscribe(listener: () => void): () => void }
export type SidebarRight = {
  mounted?: Snapshot<string | undefined>
  openTab(kind: string, options?: { params?: unknown; paneId?: string }): void
  openResource?(address: string, options?: { preferNewPane?: boolean; destination?: 'sidebar' | 'float' }): void
}

export type StudioTarget = { taskId?: string | null; resource?: string | null; file?: string | null }

let workspaceFilesRef: WorkspaceFiles | undefined
let startSessionRef: ((prompt: string) => void) | undefined
let openBundleRef: ((packageName: string) => void) | undefined
let sidebarRightRef: SidebarRight | undefined
let selectPanelRef: ((id: string) => void) | undefined

export const setWorkspaceFiles = (wf: WorkspaceFiles | undefined): void => { workspaceFilesRef = wf }
export const setStartSession = (fn: ((prompt: string) => void) | undefined): void => { startSessionRef = fn }
export const getStartSession = (): ((prompt: string) => void) | undefined => startSessionRef
export const setOpenBundle = (fn: ((packageName: string) => void) | undefined): void => { openBundleRef = fn }
export const getOpenBundle = (): ((packageName: string) => void) | undefined => openBundleRef
export const setSidebarRight = (s: SidebarRight | undefined): void => { sidebarRightRef = s }
export const setSelectPanel = (fn: ((id: string) => void) | undefined): void => { selectPanelRef = fn }

/** The Session the right sidebar currently shows. */
export const mountedSession = (): string | undefined => sidebarRightRef?.mounted?.getSnapshot()

/** Open the left-sidebar Meshy page. */
export function openMeshyPage(): void {
  try { selectPanelRef?.(PAGE_ID) } catch { /* the page is not registered */ }
}

/** A sign-in asked for from a stage, which the Meshy page opens its settings for (studio-page.tsx MeshyPage). */
const signInAsked = observable(false)
export function askSignIn(): void {
  signInAsked.set(true)
  openMeshyPage()
}
export const useSignInAsked = (): boolean => useSyncExternalStore(signInAsked.subscribe, signInAsked.get)
export const signInShown = (): void => signInAsked.set(false)

/** The pane each chat's Studio tab sits in, as the tab reports it (dsh reuses a tab only within its pane). */
const studioPanes = new Map<string, { paneId: string; signal?: AbortSignal }>()

/** Record where a chat's Studio tab is, until the tab closes (its signal aborts). */
export function rememberStudioPane(sessionId: string | undefined, paneId: string | undefined, signal?: AbortSignal): void {
  if (!sessionId || !paneId || signal?.aborted) return
  const entry = { paneId, signal }
  studioPanes.set(sessionId, entry)
  signal?.addEventListener('abort', () => {
    if (studioPanes.get(sessionId) === entry) studioPanes.delete(sessionId)
  }, { once: true })
}

/**
 * Open (or reveal) the right-sidebar Meshy Studio for the mounted Session, optionally selecting
 * one asset through the tab's navigation params, without taking focus from the composer. A Studio
 * already open in another pane is revealed there rather than opened a second time.
 */
export function openStudio(sessionId: string | undefined, target?: StudioTarget | null): boolean {
  const sidebar = sidebarRightRef
  if (!sidebar) return false
  const mounted = sidebar.mounted?.getSnapshot()
  if (sessionId && mounted && mounted !== sessionId) return false
  const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null
  const editable = Boolean(active && (active.isContentEditable || active.tagName === 'TEXTAREA' || active.tagName === 'INPUT'))
  const known = studioPanes.get(sessionId ?? mounted ?? '')
  const paneId = known && !known.signal?.aborted ? known.paneId : undefined
  const params = target ? { params: { target } } : {}
  try {
    sidebar.openTab(TASKS_KIND, paneId ? { ...params, paneId } : params)
  } catch {
    if (!paneId) return false
    try {
      sidebar.openTab(TASKS_KIND, params)
    } catch {
      return false
    }
  }
  if (editable && active && typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      if (document.activeElement !== active && active.isConnected) {
        try { active.focus({ preventScroll: true }) } catch { /* ignore */ }
      }
    })
  }
  return true
}

/** Open a workspace file in its own dsh document tab (images use dsh's image preview). */
export function openFileTab(sessionId: string, file: string, open?: SidebarRight['openResource']): boolean {
  const fn = open ?? sidebarRightRef?.openResource?.bind(sidebarRightRef)
  if (!fn) return false
  try {
    fn(fileAddress(sessionId, file), { preferNewPane: true })
    return true
  } catch {
    return false
  }
}

export function insertPrompt(
  prompt: string,
  composer: { inputActions?: InputActions | null; draftEmpty?: boolean },
): Promise<'composer' | 'copied' | 'none'> {
  return putInComposer({ inputActions: composer.inputActions, draftEmpty: composer.draftEmpty, copy: writeClipboard }, prompt)
}

// ---------------------------------------------------------------------------
// Host HTTP API and model/image loading
// ---------------------------------------------------------------------------
export async function api(path: string, body?: object, signal?: AbortSignal): Promise<{ status: number; data: any }> {
  const res = await fetch(
    `api/${path}`,
    body === undefined
      ? { cache: 'no-store', signal }
      : { method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
  )
  return { status: res.status, data: await res.json().catch(() => ({})) }
}

export class TooLarge extends Error {
  constructor(readonly size: number) {
    super('too large')
  }
}

/** A task model the host does not download on this plan (model-access.ts): the website shows it. */
export class LinksWithheld extends Error {
  constructor(readonly taskId: string, message: string, readonly plan: Plan = UNKNOWN_PLAN) { super(message) }
}

/** A task model the sign-in has no access to download; signing in again gives it. */
export class DownloadAuth extends Error {}

/** Read a workspace file window by window through dsh's `workspaceFiles` Remote. */
export async function readWindows(
  address: string,
  signal: AbortSignal,
  progress?: (read: number, total: number) => void,
): Promise<{ data: Uint8Array; version: string }> {
  const file = sessionFileOf(address)
  if (!file || !workspaceFilesRef) throw new Error(`cannot read ${address}`)
  let chunks: Uint8Array[] = []
  let offset = 0
  let version: string | undefined
  let length = WINDOW
  for (;;) {
    const res = await workspaceFilesRef.readBytes(file.sessionId, file.path, { range: { offset, length } }, signal)
    signal.throwIfAborted()
    if (!res.ok) {
      const limit = res.error.details?.limit
      if (res.error.code === 'workspace-file/too-large' && limit && limit < length) {
        length = limit
        continue
      }
      throw new Error(res.error.message ?? res.error.code)
    }
    const w = res.value
    if (version !== undefined && w.version !== version) {
      chunks = []
      offset = 0
      version = undefined
      continue
    }
    version = w.version
    if ((w.bytes ?? 0) > MAX_GLB) throw new TooLarge(w.bytes!)
    chunks.push(w.data)
    offset += w.data.byteLength
    if (offset > MAX_GLB) throw new TooLarge(offset)
    progress?.(offset, w.bytes ?? offset)
    if (w.eof || w.data.byteLength === 0) break
  }
  const data = new Uint8Array(offset)
  let at = 0
  for (const c of chunks) {
    data.set(c, at)
    at += c.byteLength
  }
  return { data, version: version! }
}

export type ModelSource =
  | { kind: 'address'; address: string }
  | { kind: 'file'; sessionId: string; file: string }
  | { kind: 'task'; resource: string; taskId: string; variant?: string }
  /** One of a Showcase work's models by its id (home.ts WorkModel), from the site's CDN through the host; not cached here: its preview keeps the file until it closes (studio-page.tsx WorkModel). */
  | { kind: 'work'; work: string; model: string; site: Site }
  /** A Showcase work's film, the same way (`/api/meshy.film`); taken whole, never kept. */
  | { kind: 'film'; work: string; site: Site }

/** The last few remote models, so switching between them in the Studio does not download again. */
const remoteModels = new Map<string, Uint8Array>()
const REMOTE_MODELS_KEPT = 3

/** GLB bytes: workspace files through dsh's reader, remote tasks and Showcase works through `/api/meshy.model`, Showcase films through `/api/meshy.film`. */
export async function fetchModelBytes(
  source: ModelSource,
  signal: AbortSignal,
  progress?: (read: number, total: number) => void,
): Promise<{ data: Uint8Array; version?: string }> {
  if (source.kind === 'address') return readWindows(source.address, signal, progress)
  if (source.kind === 'file' && workspaceFilesRef) {
    return readWindows(fileAddress(source.sessionId, source.file), signal, progress)
  }
  // Only the Studio's task models are kept: a Showcase work's model (82–221 MB) is let go with its preview.
  const revision = authRevisionNow()
  const cacheKey = source.kind === 'task' ? `${revision}:${source.resource}:${source.taskId}:${source.variant ?? ''}` : null
  const cached = cacheKey ? remoteModels.get(cacheKey) : undefined
  if (cacheKey && cached) {
    remoteModels.delete(cacheKey)
    remoteModels.set(cacheKey, cached)
    return { data: cached }
  }
  const remember = (data: Uint8Array) => {
    if (!cacheKey) return
    remoteModels.set(cacheKey, data)
    while (remoteModels.size > REMOTE_MODELS_KEPT) remoteModels.delete(remoteModels.keys().next().value!)
  }
  const query = source.kind === 'file'
    ? `session=${encodeURIComponent(source.sessionId)}&file=${encodeURIComponent(source.file)}`
    : source.kind === 'work'
      ? `work=${encodeURIComponent(source.work)}&variant=${encodeURIComponent(source.model)}&site=${source.site}`
    : source.kind === 'film'
      ? `work=${encodeURIComponent(source.work)}&site=${source.site}`
      : `resource=${encodeURIComponent(source.resource)}&task=${encodeURIComponent(source.taskId)}${source.variant ? `&variant=${encodeURIComponent(source.variant)}` : ''}`
  const res = await fetch(`api/${source.kind === 'film' ? 'meshy.film' : 'meshy.model'}?${query}`, { cache: 'no-store', signal })
  if (!res.ok) {
    const err = await res.json().catch(() => null)
    if (err?.code === 'links_withheld') {
      // The host may have read the plan anew for this answer: the account's is read again too.
      readPlan(true)
      throw new LinksWithheld(err.taskId, err.error, planFrom(err))
    }
    if (err?.code === 'download_auth') throw new DownloadAuth(err.error)
    throw new Error(err?.error ?? `HTTP ${res.status}`)
  }
  // dsh compresses plugin responses and drops their length; a Showcase model's size comes in its own header.
  const total = Number(res.headers.get('content-length') || res.headers.get('x-model-size') || '0')
  if (total > MAX_GLB) throw new TooLarge(total)
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer())
    if (buf.byteLength > MAX_GLB) throw new TooLarge(buf.byteLength)
    remember(buf)
    return { data: buf }
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let received = 0
  for (;;) {
    const { done, value } = await reader.read()
    signal.throwIfAborted()
    if (done) break
    received += value.byteLength
    if (received > MAX_GLB) {
      await reader.cancel().catch(() => {})
      throw new TooLarge(received)
    }
    chunks.push(value)
    // `total` stays 0 when the server sends no length, so the UI does not show a finished-looking count.
    progress?.(received, total)
  }
  const data = new Uint8Array(received)
  let at = 0
  for (const chunk of chunks) {
    data.set(chunk, at)
    at += chunk.byteLength
  }
  remember(data)
  return { data }
}

const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }

/** An object URL for a workspace image (durable), falling back to a remote URL while it loads or fails. */
export function useWorkspaceImage(sessionId: string | undefined, file: string | null | undefined, fallback?: string | null): string | undefined {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    setUrl(undefined)
    if (!sessionId || !file || !workspaceFilesRef) return
    const abort = new AbortController()
    let objectUrl: string | undefined
    const ext = (file.split('.').pop() ?? '').toLowerCase()
    readWindows(fileAddress(sessionId, file), abort.signal)
      .then(({ data }) => {
        if (abort.signal.aborted) return
        objectUrl = URL.createObjectURL(new Blob([data as BlobPart], { type: IMAGE_TYPES[ext] ?? 'image/png' }))
        setUrl(objectUrl)
      })
      .catch(() => {})
    return () => {
      abort.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [sessionId, file])
  return url ?? fallback ?? undefined
}

let viewerModule: Promise<typeof import('./viewer.ts')> | undefined
/** Load the self-contained three.js viewer chunk once. */
export function loadViewer(): Promise<typeof import('./viewer.ts')> {
  return (viewerModule ??= require.async('./client.viewer.js').catch((err) => {
    viewerModule = undefined
    throw err
  }))
}

// ---------------------------------------------------------------------------
// One event cursor and task snapshot per session
// ---------------------------------------------------------------------------
export type TaskEventPayload = {
  type: 'task'
  withheld?: boolean
  callId: string | null
  jobId?: string | null
  resource: string
  stage?: string | null
  kind?: string | null
  taskId: string | null
  status: string
  progress: number | null
  thumbnail: string | null
  name: string | null
  title?: string | null
  localFile: string | null
  files?: string[] | null
  /** The workspace picture the create started from. */
  input?: string | null
  credits: number | null
  error: string | null
}
type ModelEventPayload = { type: 'model'; file: string; resource: string | null; taskId: string | null }
type AssetEventPayload = { type: 'asset'; taskId: string; resource: string; kind: string; file: string | null; files?: string[]; title?: string | null }
type OpenEventPayload = { type: 'open'; target: StudioTarget | null }
export type MeshyEvent = TaskEventPayload | ModelEventPayload | AssetEventPayload | OpenEventPayload

const TERMINAL = new Set(['SUCCEEDED', 'FAILED', 'CANCELED', 'CANCELLED', 'EXPIRED'])

type SessionData = { tasks: TaskRow[]; models: ModelFile[]; loaded: boolean; loading: boolean; failed?: boolean }

type Channel = {
  sessionId: string
  cursor?: string
  wake?: () => void
  signal?: AbortSignal
  live: Map<string, TaskEventPayload>
  data: SessionData
  dataListeners: Set<() => void>
  fetching: Promise<void> | null
  poll: ReturnType<typeof setInterval> | null
  opened: boolean
}

const channels = new Map<string, Channel>()

function emitData(ch: Channel, patch: Partial<SessionData>): void {
  ch.data = { ...ch.data, ...patch }
  for (const fn of ch.dataListeners) fn()
}

function mergeLive(rows: TaskRow[], ev: TaskEventPayload): TaskRow[] {
  // A task's own row first; a call's row only while one of the two has no task id yet (a `make`
  // runs several tasks in one call, each with its own row).
  let idx = ev.taskId ? rows.findIndex((r) => r.taskId === ev.taskId) : -1
  if (idx < 0 && ev.callId) idx = rows.findIndex((r) => r.callId === ev.callId && (!ev.taskId || !r.taskId))
  const patch: Partial<TaskRow> = {
    taskId: ev.taskId,
    status: ev.status,
    progress: ev.progress,
    stale: false,
  }
  // A row keeps the call that submitted it; a later `wait` on the task is found through `live`.
  if (idx < 0 || !rows[idx].callId) {
    patch.callId = ev.callId
    patch.jobId = ev.jobId ?? undefined
  }
  if (ev.resource) patch.resource = ev.resource
  if (ev.kind) patch.kind = ev.kind
  if (ev.withheld) patch.withheld = true
  if (ev.stage) patch.stage = ev.stage
  if (ev.thumbnail) patch.thumbnail = ev.thumbnail
  if (ev.title ?? ev.name) patch.title = ev.title ?? ev.name
  if (ev.localFile) patch.localFile = ev.localFile
  if (ev.files?.length) patch.files = ev.files
  if (ev.input) patch.input = ev.input
  if (typeof ev.credits === 'number') patch.credits = ev.credits
  if (ev.error) patch.error = ev.error
  if (idx >= 0) {
    const next = [...rows]
    next[idx] = { ...rows[idx], ...patch }
    return next
  }
  return [{ id: ev.taskId || ev.callId || `live-${Date.now()}`, startedAt: Date.now(), createdAt: Date.now(), ...patch } as TaskRow, ...rows]
}

function refreshData(ch: Channel): Promise<void> {
  const signal = ch.signal
  ch.fetching ??= (async () => {
    emitData(ch, { loading: true })
    try {
      const { status, data } = await api(`meshy.tasks?session=${encodeURIComponent(ch.sessionId)}`, undefined, signal)
      if (signal?.aborted) return
      if (status === 200 && data) {
        let tasks: TaskRow[] = Array.isArray(data.tasks) ? data.tasks : []
        // Live events newer than the snapshot win until the snapshot catches up.
        for (const ev of ch.live.values()) {
          const row = tasks.find((r) => r.taskId === ev.taskId)
          if (!row || (phaseOf(row) === 'active' && TERMINAL.has(ev.status.toUpperCase()))) tasks = mergeLive(tasks, ev)
        }
        emitData(ch, { tasks, models: Array.isArray(data.models) ? data.models : [], loaded: true, failed: false })
      } else {
        emitData(ch, { loaded: true, failed: true })
      }
    } catch {
      if (signal?.aborted) return
      // Keep the last snapshot; `failed` lets an empty view offer a retry instead of loading forever.
      emitData(ch, { loaded: true, failed: true })
    } finally {
      emitData(ch, { loading: false })
      ch.fetching = null
      schedulePoll(ch)
    }
  })()
  return ch.fetching
}

function schedulePoll(ch: Channel): void {
  // Only journal rows can advance through a snapshot. Live-only rows
  // (such as a stopped watch of an external task) advance through events.
  const running = ch.data.tasks.some((r) => r.journal && phaseOf(r) === 'active')
  if (running && !ch.poll && ch.wake) {
    ch.poll = setInterval(() => { void refreshData(ch) }, 5000)
  } else if ((!running || !ch.wake) && ch.poll) {
    clearInterval(ch.poll)
    ch.poll = null
  }
}

function channel(sessionId: string): Channel {
  let ch = channels.get(sessionId)
  if (!ch) {
    ch = {
      sessionId, live: new Map(), dataListeners: new Set(),
      data: { tasks: [], models: [], loaded: false, loading: false },
      fetching: null, poll: null, opened: false,
    }
    channels.set(sessionId, ch)
  }
  return ch
}

function receive(ch: Channel, event: MeshyEvent, allowOpen: boolean): void {
  if (event.type === 'task') {
    const key = event.taskId ?? event.callId
    if (key) ch.live.set(key, event)
    if (event.callId) ch.live.set(`call:${event.callId}`, event)
    emitData(ch, { tasks: mergeLive(ch.data.tasks, event) })
    schedulePoll(ch)
    if (allowOpen && !ch.opened) {
      ch.opened = true
      openStudio(ch.sessionId, event.taskId ? { taskId: event.taskId, resource: event.resource } : null)
    }
  } else if (allowOpen && event.type === 'open') {
    ch.opened = true
    openStudio(ch.sessionId, event.target)
  }
}

export function checkSession(sessionId?: string): void {
  if (sessionId) channels.get(sessionId)?.wake?.()
}

// Only the session on screen follows changes. Job and tool notifications wake
// it early. Other plugins can request a preview without creating a job, so
// check the host's in-memory cursor occasionally even when there are no cards.
export function followSession(sessionId: string): () => void {
  const ch = channel(sessionId)
  const lifetime = new AbortController()
  const { signal } = lifetime
  ch.signal = signal
  let initial = true
  let active = false
  let checking = false
  let pending = false
  let timer: ReturnType<typeof setTimeout>

  // If a snapshot predates a save, take another after that read settles.
  const refresh = async () => {
    if (ch.fetching) await ch.fetching
    if (!signal.aborted) void refreshData(ch)
  }

  async function check() {
    if (signal.aborted) return
    clearTimeout(timer)
    if (checking) {
      pending = true
      return
    }
    checking = true
    try {
      const { status, data } = await api(
        `meshy.tasks?session=${encodeURIComponent(sessionId)}&changes=${encodeURIComponent(ch.cursor ?? '')}`,
        undefined, AbortSignal.any([signal, AbortSignal.timeout(3000)]),
      )
      if (signal.aborted || status !== 200 || !data?.cursor || !Array.isArray(data.events)) return
      const ended = active && !data.active
      active = data.active
      // The first successful read after a switch catches up on data only.
      // Never let a missed preview or a task from that batch take focus.
      const allowOpen = !initial && !data.reset
      ch.cursor = data.cursor
      let dirty = ended || data.reset || (initial && active)
      initial = false
      if (data.reset) {
        // A host restart or a history gap may have lost a completion. A
        // snapshot cannot correct progress for tasks outside the journal.
        for (const [key, ev] of ch.live) {
          if (phaseOf(ev) === 'active') ch.live.delete(key)
        }
        emitData(ch, { tasks: ch.data.tasks.filter(row => row.journal || phaseOf(row) !== 'active') })
      }
      for (const event of data.events as MeshyEvent[]) {
        receive(ch, event, allowOpen)
        if (event.type === 'asset' || event.type === 'model') dirty = true
        if (event.type === 'task' && (TERMINAL.has(event.status.toUpperCase()) || !active)) dirty = true
      }
      if (dirty) void refresh()
    } catch {
      // Keep the last cursor across a transient failure.
    } finally {
      checking = false
      if (!signal.aborted) timer = setTimeout(check, pending ? 0 : active ? 750 : 5000)
      pending = false
    }
  }

  ch.wake = check
  void check()
  if (ch.data.loaded || ch.fetching) void refresh()
  return () => {
    lifetime.abort()
    clearTimeout(timer)
    ch.wake = undefined
    ch.signal = undefined
    schedulePoll(ch)
  }
}

const EMPTY_DATA: SessionData = { tasks: [], models: [], loaded: false, loading: false }

/** The session's Meshy tasks and workspace models, shared by the Studio and its cards. */
export function useSessionData(sessionId: string | undefined): SessionData & { refresh(): void } {
  useEffect(() => {
    if (!sessionId) return
    const ch = channel(sessionId)
    if (!ch.data.loaded && !ch.fetching) void refreshData(ch)
    else schedulePoll(ch)
  }, [sessionId])
  const data = useSyncExternalStore(
    (notify) => {
      const ch = sessionId ? channels.get(sessionId) : undefined
      if (!ch) return () => {}
      ch.dataListeners.add(notify)
      return () => { ch.dataListeners.delete(notify) }
    },
    () => (sessionId ? channels.get(sessionId)?.data : undefined) ?? EMPTY_DATA,
  )
  return {
    ...data,
    refresh: () => {
      const ch = sessionId ? channels.get(sessionId) : undefined
      if (ch) void refreshData(ch)
    },
  }
}

/** The latest state of one task (by call id or task id) from live events and the snapshot. */
export function useTask(sessionId: string | undefined, callId?: string | null, taskId?: string | null): TaskRow | undefined {
  const { tasks } = useSessionData(sessionId)
  // The task a call is running now (a `wait` on an older task, or a `make`'s latest step).
  const running = !taskId && callId && sessionId ? channels.get(sessionId)?.live.get(`call:${callId}`)?.taskId : null
  const id = taskId || running
  return (id ? tasks.find((r) => r.taskId === id) : undefined) ?? tasks.find((r) => Boolean(callId) && r.callId === callId)
}

/** Whether any Meshy task in this session is still running. */
// ---------------------------------------------------------------------------
// Viewer snapshots: a still of each model the stage has shown, for tiles that have no thumbnail
// (saved files, rigging results). Kept per browser, newest 40.
// ---------------------------------------------------------------------------
const SNAPSHOT_STORE = 'meshy-dsh:snapshots'
const SNAPSHOTS_KEPT = 40
let snapshots: Map<string, string> | undefined
const snapshotListeners = new Set<() => void>()

function snapshotMap(): Map<string, string> {
  if (snapshots) return snapshots
  snapshots = new Map()
  try {
    const saved = JSON.parse(localStorage.getItem(SNAPSHOT_STORE) ?? '[]') as [string, string][]
    for (const [key, url] of saved) if (typeof key === 'string' && typeof url === 'string') snapshots.set(key, url)
  } catch {
    // No storage (private window, blocked site data): snapshots last for this page only.
  }
  return snapshots
}

/** Snapshot key of a model: its task when it has one, else its workspace file. */
export function snapshotKey(ref: { resource?: string | null; taskId?: string | null; sessionId?: string; file?: string | null }): string | undefined {
  if (ref.taskId && ref.resource) return `task:${ref.resource}:${ref.taskId}`
  if (ref.file && ref.sessionId) return `file:${ref.sessionId}:${ref.file}`
  return undefined
}

export function saveSnapshot(keys: (string | undefined)[], url: string): void {
  const map = snapshotMap()
  for (const key of keys) {
    if (!key) continue
    map.delete(key)
    map.set(key, url)
  }
  while (map.size > SNAPSHOTS_KEPT) map.delete(map.keys().next().value!)
  try {
    localStorage.setItem(SNAPSHOT_STORE, JSON.stringify([...map]))
  } catch {
    // Quota or blocked storage: keep the in-memory copy.
  }
  for (const fn of snapshotListeners) fn()
}

/** The stored still for the first key that has one. */
export function useSnapshot(...keys: (string | undefined)[]): string | undefined {
  const [, bump] = useState(0)
  useEffect(() => {
    const listener = () => bump((n) => n + 1)
    snapshotListeners.add(listener)
    return () => { snapshotListeners.delete(listener) }
  }, [])
  const map = snapshotMap()
  for (const key of keys) if (key && map.has(key)) return map.get(key)
  return undefined
}

export function useHasActiveTask(sessionId: string | undefined): boolean {
  const { tasks } = useSessionData(sessionId)
  return tasks.some((r) => phaseOf(r) === 'active')
}

// ---------------------------------------------------------------------------
// Brand glyphs
// ---------------------------------------------------------------------------
export function Logo({ size }: { size?: number }) {
  return <img className="meshy-logo" src={__MESHY_ICON__} alt="" style={size ? { width: size, height: size } : undefined} />
}

export function MeshyGlyph({ size = 14 }: { size?: number }) {
  return (
    <span
      className="meshy-glyph"
      aria-hidden="true"
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={{ __html: __MESHY_MONO__ }}
    />
  )
}

/** The website's credit icon (the filled mushroom), inlined. */
const CREDIT_PATHS = [
  ['M18.6934 5.11421C16.9737 3.42539 14.5369 2.5 11.8301 2.5C11.4831 2.5 11.1361 2.51542 10.7891 2.54627C6.96413 2.901 3.97204 5.12193 2.58397 8.63839C1.56604 11.2218 1.89764 13.9131 3.43224 15.494C3.87179 15.9489 4.38076 16.3114 4.95912 16.5813C4.56583 18.1622 5.19818 19.1724 5.66859 19.6659L5.69943 19.6968C6.43203 20.5682 7.44224 21.7557 9.94078 21.856C12.249 21.9486 14.0093 20.9733 15.1152 19.1261C15.3003 19.1415 15.4854 19.1569 15.6859 19.1569C17.6832 19.1569 20.1663 18.1467 21.2074 15.895C23.2895 11.4146 20.8526 6.99583 18.6934 5.11421Z', '#D47F0B'],
  ['M7.72766 18.0308C7.88961 18.1774 8.12866 18.2313 8.49882 18.3085L8.56822 18.3316C8.86897 18.3933 9.16201 18.4241 9.43963 18.4241C10.0874 18.4241 10.6503 18.2545 11.1285 17.9229C11.8148 17.4371 12.3546 16.5965 12.7247 15.4166C12.9715 14.6455 12.9175 13.99 12.5782 13.5273C12.1772 12.9875 11.5295 12.8641 11.1747 12.841C11.113 12.8333 11.0436 12.8333 10.9819 12.8333C9.92545 12.8333 8.66076 13.4965 8.41399 14.7226C8.29832 15.2778 8.11324 15.8331 7.85876 16.3806C7.71995 16.6736 7.61199 16.905 7.5503 17.0977C7.48089 17.2828 7.45776 17.4062 7.46547 17.5142C7.4886 17.707 7.58114 17.8997 7.72766 18.0308Z', '#E99430'],
  ['M13.5835 15.7691C13.58 15.7773 13.5765 15.7857 13.573 15.7945C14.7642 16.0992 16.9647 15.9062 17.8282 14.5547C15.1381 13.6515 14.9348 9.3685 18.2925 8.24489C16.9892 5.97769 14.5832 4.62817 11.8225 4.62817C11.6683 4.62817 11.5063 4.63589 11.3521 4.6436C8.18264 4.81325 5.53758 6.718 4.60449 9.5173C3.98756 11.3912 4.20349 12.9721 5.2137 13.9514C5.76893 14.4835 6.57093 14.8228 7.41149 14.8845L7.42691 14.8228C7.45776 14.7303 7.4886 14.6301 7.50403 14.5375C7.87418 12.733 9.57843 11.9079 11.0051 11.9079C11.0899 11.9079 11.167 11.9079 11.2441 11.9156C12.131 11.9773 12.8713 12.3551 13.3262 12.9721C13.8506 13.6815 13.9509 14.6223 13.6116 15.6865C13.6056 15.7163 13.5951 15.7415 13.5835 15.7691Z', '#E99430'],
  ['M9.57691 6.38039C9.51451 6.36161 9.45321 6.35821 9.39244 6.3625C9.17543 6.37783 8.9926 6.50671 8.92698 6.68915L8.03967 9.19476C7.95235 9.44059 8.10972 9.69232 8.37666 9.76623C8.43905 9.78501 8.50036 9.78841 8.56981 9.7835C8.78682 9.76817 8.96964 9.63929 9.03527 9.45685L9.92258 6.95124C10.0099 6.70542 9.85199 6.446 9.57691 6.38039Z', '#F9E855'],
  ['M12.6037 5.96376C12.5413 5.94498 12.48 5.94158 12.4105 5.94649C12.1935 5.96182 12.0107 6.09069 11.945 6.27314L11.0577 8.77875C10.9704 9.02457 11.1283 9.28399 11.3953 9.3579C11.4577 9.37669 11.519 9.38009 11.5884 9.37518C11.8054 9.35985 11.9883 9.23097 12.0539 9.04853L12.9412 6.54292C13.028 6.2894 12.8793 6.03706 12.6037 5.96376Z', '#F9E855'],
  ['M19.9425 8.16009C17.9761 3.55629 13.1949 3.19385 11.776 3.19385C11.4675 3.19385 11.1513 3.20927 10.8506 3.23241C7.24159 3.57171 4.53484 5.58443 3.23159 8.89268C2.31392 11.2216 2.58382 13.6276 3.93334 15.0079C4.45001 15.54 5.09007 15.9333 5.82267 16.1724C5.45252 17.1132 5.43709 17.946 5.79182 18.6324C6.10029 19.2416 6.69408 19.7197 7.49608 20.0127C8.0436 20.2132 8.68365 20.3212 9.33914 20.3212C9.53964 20.3212 9.74785 20.3135 9.95606 20.2904C10.8275 20.2055 11.6218 19.9279 12.2001 19.5269C12.8787 19.0565 13.4494 18.3856 13.8967 17.545C14.2128 17.599 14.529 17.6299 14.8529 17.6299C16.3721 17.6299 17.7987 17.0284 18.8783 15.941C20.706 14.0826 21.1378 10.9594 19.9425 8.16009ZM8.49858 18.3085C8.12842 18.2314 7.88937 18.1774 7.72742 18.0309C7.5809 17.8998 7.48836 17.707 7.46523 17.5142C7.45752 17.4062 7.48065 17.2828 7.55006 17.0978C7.61175 16.905 7.71971 16.6736 7.85852 16.3806C8.113 15.8331 8.29808 15.2778 8.41375 14.7226C8.66052 13.4965 9.92521 12.8333 10.9817 12.8333C11.0434 12.8333 11.1128 12.8333 11.1745 12.841C11.5292 12.8641 12.177 12.9875 12.578 13.5273C12.9173 13.99 12.9713 14.6455 12.7245 15.4167C12.3544 16.5965 11.8145 17.4371 11.1282 17.9229C10.6501 18.2545 10.0872 18.4242 9.43939 18.4242C9.16177 18.4242 8.86873 18.3933 8.56798 18.3316L8.49858 18.3085ZM13.5728 15.7945C14.3845 13.7636 13.2541 11.9971 11.2655 11.8587C9.6203 11.6942 7.83339 12.7714 7.49006 14.4451C7.47028 14.5638 7.44032 14.7683 7.41125 14.8846C6.57069 14.8229 5.76869 14.4836 5.21346 13.9515C4.20325 12.9721 3.98732 11.3912 4.60425 9.51732C5.53734 6.71803 8.1824 4.81327 11.3519 4.64362C11.5061 4.63591 11.668 4.6282 11.8223 4.6282C14.5706 4.6282 16.9674 5.96564 18.2746 8.21448C15.2087 9.08547 14.8529 13.5273 17.7904 14.5547C17.002 15.7945 14.7495 16.0955 13.5728 15.7945Z', '#F9E855'],
  ['M4.95557 6.96052C4.76248 6.60624 5.69635 5.52156 6.2135 5.14114C7.08796 4.49734 7.85723 4.11513 8.14582 4.28866C8.59542 4.559 8.01376 5.06962 7.0883 5.9146C6.16285 6.75958 5.19693 7.40337 4.95557 6.96052Z', '#FFF7B0'],
  ['M17.7655 6.96582C17.7872 6.88591 17.9004 6.88591 17.9254 6.96582L18.3314 8.26017C18.34 8.28745 18.3618 8.30878 18.3892 8.31675L19.6919 8.69528C19.7723 8.71865 19.7747 8.83185 19.6953 8.85522L18.4086 9.23375C18.3815 9.24172 18.3606 9.26305 18.3532 9.29033L18.002 10.5847C17.9803 10.6646 17.8671 10.6646 17.842 10.5847L17.436 9.29033C17.4275 9.26305 17.4057 9.24172 17.3783 9.23375L16.0756 8.85522C15.9952 8.83185 15.9928 8.71865 16.0722 8.69528L17.3589 8.31675C17.386 8.30878 17.4068 8.28745 17.4143 8.26017L17.7655 6.96582Z', 'white'],
] as const

export function CreditIcon({ size = 16 }: { size?: number }) {
  return (
    <svg className="meshy-credit-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      {CREDIT_PATHS.map(([d, fill]) => <path key={d} d={d} fill={fill} />)}
    </svg>
  )
}

/** Left-sidebar entry icon, with a dot when a newer plugin release is out. */
export function MeshyIcon({ size = 16 }: { size?: number; active?: boolean }) {
  const update = usePlugin()?.update
  return (
    <span className="meshy-mark" aria-hidden="true" style={{ width: size, height: size }}>
      <MeshyGlyph size={size} />
      {update && <span className="meshy-badge" />}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Stylesheet: dsh theme tokens throughout; Meshy lime only on one primary action per surface
// ---------------------------------------------------------------------------
const CSS = `
.meshy-root{--meshy-accent:#beef54;--meshy-accent-hover:#b1ed30;--meshy-accent-label:#111;--meshy-stage-a:#f4f4f5;--meshy-stage-b:#e4e4e7;color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family);font-size:13px;line-height:20px}
body[data-ds-dark-theme] .meshy-root{--meshy-accent:#c5f955;--meshy-accent-hover:#a8e328;--meshy-stage-a:#2a2b2e;--meshy-stage-b:#151618}
.meshy-muted{color:var(--dsw-alias-label-tertiary)}
.meshy-secondary{color:var(--dsw-alias-label-secondary)}
.meshy-small{font-size:12px;line-height:18px}
.meshy-xs{font-size:11px;line-height:16px}
.meshy-ellipsis{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.meshy-root .meshy-accent{border-color:transparent;background:var(--meshy-accent);color:var(--meshy-accent-label)}
.meshy-root .meshy-accent:hover:not(:disabled){background:var(--meshy-accent-hover)}
.meshy-logo{width:32px;height:32px;flex:none;border-radius:9px}
.meshy-mark{position:relative;display:inline-flex;flex:none}
.meshy-glyph{display:inline-flex;align-items:center;justify-content:center;flex:none}
.meshy-glyph svg{width:100%;height:100%;display:block}
.meshy-badge{position:absolute;top:-2px;right:-3px;width:7px;height:7px;border-radius:50%;background:#beef54;box-shadow:0 0 0 1.5px var(--dsw-alias-bg-base)}
.meshy-dot{width:6px;height:6px;border-radius:50%;flex:none;background:var(--dsw-alias-label-tertiary)}
.meshy-dot[data-on]{background:var(--dsw-alias-state-success-primary)}
.meshy-dot[data-warn]{background:var(--dsw-alias-state-warn-primary)}
.meshy-dot[data-err]{background:var(--dsw-alias-state-error-primary)}
.meshy-inline{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.meshy-meta{display:flex;flex-wrap:wrap;align-items:center;column-gap:6px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);min-width:0;overflow:hidden}
.meshy-meta>*+*::before{content:"·";margin-right:6px}
.meshy-meta>*{white-space:nowrap}
.meshy-progress{display:block;width:100%;height:3px;border-radius:999px;background:var(--dsw-alias-bg-module-platform);overflow:hidden}
.meshy-progress>span{display:block;height:100%;border-radius:inherit;background:var(--dsw-alias-label-primary);transition:width .3s ease}
.meshy-progress[data-indeterminate]>span{width:30%!important;animation:meshy-slide 1.2s ease-in-out infinite}
@keyframes meshy-slide{0%{transform:translateX(-100%)}100%{transform:translateX(340%)}}
.meshy-skeleton{display:block;border-radius:6px;background:var(--dsw-alias-bg-skeleton,rgba(128,128,128,.15));animation:meshy-pulse 1.4s ease-in-out infinite}
.meshy-skeleton[data-round]{border-radius:999px}
@keyframes meshy-pulse{50%{opacity:.45}}

/* Settings -> Meshy and the account card */
.meshy-section{display:flex;flex-direction:column;gap:16px;padding:8px 0}
.meshy-card{border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l2));border-radius:var(--dsw-radius-xl,12px);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-module-platform));padding:12px 16px}
.meshy-head,.meshy-row{display:flex;justify-content:space-between;align-items:center;gap:16px}
.meshy-identity{display:flex;align-items:center;gap:10px;min-width:0;min-height:44px}
.meshy-copy{display:flex;flex-direction:column;min-width:0}
.meshy-name{font-size:14px;font-weight:500}
.meshy-pill{display:inline-flex;align-items:center;gap:6px;flex:none;white-space:nowrap}
.meshy-rows{display:flex;flex-direction:column;gap:8px}
.meshy-row{box-sizing:border-box;min-height:40px;padding:6px 0}
/* A row's button keeps its label on one line; the text beside it wraps instead. */
.meshy-row>button{flex:none;white-space:nowrap}
.meshy-divider{border-top:.5px solid var(--dsw-alias-border-l2)}
.meshy-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:8px}
.meshy-amount{display:inline-flex;align-items:center;gap:8px;font-size:18px;font-weight:510;line-height:28px}
.meshy-account{display:flex;flex-direction:column;align-items:flex-end;min-width:0;text-align:right;overflow-wrap:anywhere}
.meshy-credit-icon{flex:none;user-select:none}
.meshy-link{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:36px;padding:0 14px;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md,8px);color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;text-decoration:none;white-space:nowrap}
.meshy-link-sm{height:28px;padding:0 10px;font-size:12px}
.meshy-link:hover{background:var(--dsw-alias-interactive-bg-hover)}
.meshy-link:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
.meshy-signin{display:flex;align-items:center;gap:20px}
.meshy-qr{flex:none;width:136px;height:136px;padding:10px;border-radius:var(--dsw-radius-lg,10px);background:#fff;border:.5px solid var(--dsw-alias-border-l2);image-rendering:pixelated}
.meshy-signin .meshy-copy{gap:10px}
.meshy-code{display:inline-flex;align-items:center;gap:6px}
.meshy-code code{font-family:var(--ds-font-family-code,monospace);font-size:15px;letter-spacing:.08em;padding:2px 8px;border-radius:var(--dsw-radius-sm,6px);background:var(--dsw-alias-bg-module-platform)}
.meshy-waiting{display:inline-flex;align-items:center;gap:8px;color:var(--dsw-alias-label-secondary)}
.meshy-alert{display:flex;align-items:flex-start;gap:8px;padding:10px 12px;border-radius:var(--dsw-radius-lg,10px);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 10%,transparent)}
.meshy-alert svg{flex:none;margin-top:2px;color:var(--dsw-alias-state-warn-primary)}
.meshy-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 4px}
.meshy-update{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px 16px}
.meshy-update .meshy-copy{flex:1 1 280px}

/* 3D viewer */
.meshy-viewer{position:relative;display:flex;flex-direction:column;width:100%;height:100%;min-height:200px;overflow:hidden;background:radial-gradient(120% 90% at 50% 35%,var(--meshy-stage-a) 0%,var(--meshy-stage-b) 100%)}
.meshy-vtools-slot{flex:none;min-height:40px;border-bottom:.5px solid var(--dsw-alias-border-l2);background:color-mix(in srgb,var(--dsw-alias-bg-base) 55%,transparent);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
.meshy-vtools{display:flex;flex-wrap:wrap;align-items:center;gap:2px;min-height:40px;padding:0 6px}
.meshy-vtools-group{display:inline-flex;align-items:center;gap:2px}
.meshy-vtools-end{margin-left:auto}
.meshy-vtools-div{flex:none;width:1px;height:14px;margin:0 4px;border-radius:1px;background:var(--dsw-alias-border-l2)}
.meshy-root .meshy-tool[aria-pressed=true],.meshy-root .meshy-tool[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-active,var(--dsw-alias-interactive-bg-hover));color:var(--dsw-alias-label-primary)}
body[data-ds-dark-theme] .meshy-root .meshy-tool[aria-pressed=true]{color:var(--meshy-accent)}
.meshy-canvas{position:relative;flex:1 1 auto;min-height:0}
.meshy-stage{position:absolute;inset:0}
.meshy-overlay{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:16px;text-align:center;color:var(--dsw-alias-label-secondary)}
.meshy-overlay .meshy-logo{width:28px;height:28px;opacity:.9;animation:meshy-pulse 1.4s ease-in-out infinite}
.meshy-access{overflow:auto;justify-content:flex-start;gap:12px;line-height:1.5;text-wrap:balance}
.meshy-access strong{margin-top:auto;max-width:22em;color:var(--dsw-alias-label-primary);font-weight:600}
.meshy-access span{max-width:24em;margin-top:10px}
.meshy-access :is(a,button){flex:none;display:inline-flex;align-items:center;gap:6px;padding:8px 16px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary);text-decoration:none;font:inherit;font-size:13px;font-weight:500;cursor:pointer}
.meshy-access > :last-child{margin-bottom:auto}
.meshy-access :is(a,button):not(.meshy-accent):hover{background:color-mix(in srgb,currentColor 6%,transparent)}
.meshy-viewer-progress{width:min(200px,60%)}
.meshy-chan{appearance:none;position:relative;display:inline-flex;align-items:center;justify-content:center;gap:2px;min-width:28px;height:28px;margin:0;padding:3px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.meshy-chan:hover{background:var(--dsw-alias-interactive-bg-hover)}
.meshy-chan img,.meshy-chan-blank{display:block;width:20px;height:20px;border-radius:5px;object-fit:cover;box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-module-platform)}
.meshy-chan img{box-shadow:0 0 0 .5px var(--dsw-alias-border-l2)}
.meshy-chan[aria-pressed=true] img,.meshy-chan[aria-pressed=true] .meshy-chan-blank{box-shadow:0 0 0 1.5px var(--dsw-alias-label-primary)}
body[data-ds-dark-theme] .meshy-root .meshy-chan[aria-pressed=true] img{box-shadow:0 0 0 1.5px var(--meshy-accent)}
.meshy-chan:focus-visible,.meshy-pick:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:-2px}
.meshy-chan-pick{padding:3px 4px 3px 3px}
.meshy-chan-icon img,.meshy-chan-icon .meshy-chan-blank{display:block;width:16px;height:16px;border-radius:4px;object-fit:cover}
.meshy-stats{position:absolute;left:8px;top:8px;display:grid;grid-template-columns:auto auto;gap:0 12px;margin:0;padding:6px 10px;border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 72%,transparent);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);font-size:11px;line-height:16px;pointer-events:none}
.meshy-stats dt{color:var(--dsw-alias-label-secondary)}
.meshy-stats dd{margin:0;text-align:right;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}
.meshy-anim{position:absolute;left:50%;bottom:8px;transform:translateX(-50%);display:flex;align-items:center;gap:4px;width:min(400px,calc(100% - 16px));padding:2px 4px 2px 2px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 84%,transparent);border:.5px solid var(--dsw-alias-border-l2);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 4px 12px rgba(0,0,0,.12)}
.meshy-anim-name{display:block;max-width:96px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}
.meshy-anim-solo{padding:0 4px;color:var(--dsw-alias-label-secondary)}
.meshy-anim-time{flex:none;font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap}
.meshy-anim-speed{font-size:12px;font-variant-numeric:tabular-nums}
.meshy-anim-scrub{flex:1 1 auto;margin:0 4px}
.meshy-pick{appearance:none;display:inline-flex;align-items:center;gap:2px;height:28px;margin:0;padding:0 6px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;cursor:pointer}
.meshy-pick:hover{background:var(--dsw-alias-interactive-bg-hover)}
.meshy-pick>svg{flex:none;color:var(--dsw-alias-label-tertiary)}
.meshy-slider{position:relative;min-width:48px;height:20px;cursor:pointer;touch-action:none;outline:none;--meshy-slider-on:var(--dsw-alias-label-primary)}
body[data-ds-dark-theme] .meshy-root .meshy-slider{--meshy-slider-on:var(--meshy-accent)}
.meshy-slider-track{position:absolute;left:0;right:0;top:50%;height:4px;margin-top:-2px;border-radius:2px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 14%,transparent);overflow:hidden}
.meshy-slider-fill{position:absolute;left:0;top:0;bottom:0;width:var(--meshy-pct);background:var(--meshy-slider-on)}
.meshy-slider-thumb{position:absolute;top:50%;left:var(--meshy-pct);width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:#fff;box-shadow:0 0 0 1.5px var(--meshy-slider-on),0 1px 3px rgba(0,0,0,.25)}
.meshy-slider:focus-visible .meshy-slider-thumb{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:2px}
.meshy-pop{display:flex;flex-direction:column;width:248px;padding:2px 0}
.meshy-pop-head{padding:6px 10px 4px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.meshy-pop-row{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:34px;padding:0 10px;font-size:13px}
.meshy-pop-slider{display:grid;grid-template-columns:1fr auto;align-items:center;gap:2px 8px;padding:6px 10px;font-size:13px}
.meshy-pop-slider .meshy-slider{grid-column:1/-1}
.meshy-pop-value{font-size:12px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.meshy-pop-foot{display:flex;justify-content:flex-end;margin-top:4px;padding:4px 6px 2px;border-top:.5px solid var(--dsw-alias-border-l2)}
.meshy-err{color:var(--dsw-alias-state-error-primary)}

/* Right-sidebar Studio */
.meshy-studio{display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden;container-type:inline-size}
.meshy-studio-head{flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 8px 8px 12px}
.meshy-studio-head [role=tablist]{width:min(240px,100%)}
.meshy-studio-head [role=tab]{white-space:nowrap}
.meshy-studio-stage{position:relative;flex:1 1 60%;min-height:180px;margin:0 8px;border-radius:var(--dsw-radius-lg,10px);overflow:hidden;background:radial-gradient(120% 90% at 50% 35%,var(--meshy-stage-a) 0%,var(--meshy-stage-b) 100%)}
.meshy-studio-stage .meshy-viewer{position:absolute;inset:0;background:none}
.meshy-image{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:12px;border:0;margin:0;background:none;cursor:zoom-in}
.meshy-image img{max-width:100%;max-height:100%;object-fit:contain;border-radius:6px;box-shadow:0 1px 2px rgba(0,0,0,.08)}
.meshy-pending{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;text-align:center}
.meshy-pending-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:blur(18px) saturate(.8);opacity:.35}
.meshy-pending-bg[data-input]{box-sizing:border-box;padding:24px 24px 120px;object-fit:contain;filter:none;opacity:1}
.meshy-pending-card{position:relative;display:flex;flex-direction:column;align-items:center;gap:10px;width:min(260px,100%)}
.meshy-pending-card .meshy-progress{width:min(220px,85%)}
/* Over the user's own picture: the progress sits below it, on a card that keeps it legible. */
.meshy-pending:has(>.meshy-pending-bg[data-input]){justify-content:flex-end}
.meshy-pending-bg[data-input]~.meshy-pending-card{box-sizing:border-box;padding:14px 16px;border-radius:14px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 85%,transparent);box-shadow:0 2px 12px rgba(0,0,0,.08);backdrop-filter:blur(8px)}
.meshy-pending-bg[data-input]~.meshy-pending-card .meshy-logo{display:none}
.meshy-studio-info{flex:none;display:flex;flex-direction:column;gap:2px;padding:10px 12px 8px}
.meshy-studio-title{display:flex;align-items:center;gap:8px;min-width:0;font-size:14px;line-height:20px;font-weight:500}
.meshy-studio-toolbar{position:absolute;left:50%;bottom:10px;z-index:2;transform:translateX(-50%);display:flex;align-items:center;gap:2px;max-width:calc(100% - 16px);padding:4px;border-radius:12px;white-space:nowrap;background:color-mix(in srgb,var(--dsw-alias-bg-base) 88%,transparent);border:.5px solid var(--dsw-alias-border-l2);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 4px 12px rgba(0,0,0,.12)}
.meshy-studio-toolbar .meshy-accent:not(:last-child){margin-right:2px}
.meshy-toolbar-divider{flex:none;width:1px;height:16px;margin:0 4px;background:var(--dsw-alias-border-l2)}
.meshy-tool-menu{gap:2px}
.meshy-preview{position:relative;width:100%;height:100%}
.meshy-studio-stage:has(.meshy-studio-toolbar) .meshy-anim{bottom:58px}
.meshy-preview-cta{position:absolute;left:50%;bottom:12px;z-index:2;transform:translateX(-50%)}
.meshy-preview-cta .meshy-accent{box-shadow:0 2px 8px rgba(0,0,0,.14)}
.meshy-preview:has(.meshy-preview-cta) .meshy-anim{bottom:50px}
.meshy-note{flex:none;margin:0 12px 8px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.meshy-gallery{flex:0 1 auto;max-height:34%;min-height:76px;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(60px,1fr));gap:6px;align-content:start;padding:10px 8px 12px;border-top:.5px solid var(--dsw-alias-border-l2)}
.meshy-tile{appearance:none;position:relative;display:block;aspect-ratio:1;width:100%;margin:0;padding:0;border:0;border-radius:8px;overflow:hidden;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-tertiary);cursor:pointer}
.meshy-tile img{width:100%;height:100%;object-fit:cover;display:block}
.meshy-tile>.meshy-glyph{position:absolute;inset:0;margin:auto;opacity:.55}
.meshy-tile-name{position:absolute;left:4px;right:4px;bottom:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;line-height:13px;text-align:center;color:var(--dsw-alias-label-secondary)}
.meshy-tile:has(.meshy-tile-name)>.meshy-glyph{bottom:12px}
.meshy-tile::after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l2);pointer-events:none}
.meshy-tile:hover::after{box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l3)}
.meshy-tile[aria-current=true]::after{box-shadow:inset 0 0 0 2px var(--dsw-alias-label-primary)}
.meshy-tile:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:1px}
.meshy-tile-state{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--dsw-alias-bg-base) 55%,transparent);color:var(--dsw-alias-label-primary);font-size:11px;font-weight:500;font-variant-numeric:tabular-nums}
.meshy-tile-state[data-err]{color:var(--dsw-alias-state-error-primary)}
.meshy-tile-badge{position:absolute;right:4px;top:4px;display:flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;background:color-mix(in srgb,var(--dsw-alias-bg-base) 80%,transparent);color:var(--dsw-alias-label-primary)}
.meshy-tile .meshy-progress{position:absolute;left:6px;right:6px;bottom:6px;width:auto}
.meshy-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;height:100%;padding:24px;text-align:center}
.meshy-empty .meshy-glyph{color:var(--dsw-alias-label-tertiary);margin-bottom:4px}
.meshy-entries{display:flex;flex-direction:column;gap:8px;width:100%;max-width:320px;margin-top:14px}
.meshy-entry{appearance:none;box-sizing:border-box;display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;margin:0;padding:10px 14px;border:.5px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;text-align:left;cursor:pointer;transition:background-color .15s}
.meshy-entry:hover{background:var(--dsw-alias-bg-module-platform)}
.meshy-entry:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:1px}
.meshy-entry-label{font-size:13px;font-weight:500;line-height:18px}
.meshy-tab-title{display:inline-flex;align-items:center;gap:6px}
@container (max-width:300px){.meshy-studio-head [role=tablist]{width:100%}}

/* Chat tool cards */
.meshy-tool{container-type:inline-size;margin:2px 0}
.meshy-tool-card{display:flex;gap:12px;padding:10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg,10px);background:var(--dsw-alias-bg-base);max-width:560px}
.meshy-tool-thumb{appearance:none;position:relative;flex:none;width:76px;height:76px;padding:0;margin:0;border:0;border-radius:8px;overflow:hidden;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-tertiary);display:flex;align-items:center;justify-content:center}
.meshy-tool-thumb[data-clickable]{cursor:pointer}
.meshy-tool-thumb img{width:100%;height:100%;object-fit:cover;display:block}
.meshy-tool-thumb::after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l2)}
.meshy-tool-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.meshy-tool-title{font-weight:500;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.meshy-tool-status{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.meshy-tool-status[data-warn]{color:var(--dsw-alias-state-warn-primary);font-weight:500}
.meshy-tool-status .meshy-progress{flex:1;max-width:160px}
.meshy-tool-actions{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:5px}
.meshy-tool-actions .meshy-spacer{flex:1}
.meshy-tool-pre{margin:0;padding:8px 10px;border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-module-platform);font-family:var(--ds-font-family-code,monospace);font-size:11.5px;line-height:17px;white-space:pre-wrap;word-break:break-word;max-height:220px;overflow:auto;color:var(--dsw-alias-label-secondary)}
.meshy-summary{display:inline-flex;align-items:center;gap:6px;min-width:0;margin-left:8px;font-size:12px;color:var(--dsw-alias-label-tertiary)}
.meshy-tool-list{display:flex;flex-direction:column;gap:2px;margin-bottom:6px}
.meshy-tool-list-row{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding:0 4px;border-radius:var(--dsw-radius-sm,6px);font-size:12px}
.meshy-tool-list-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
@container (max-width:380px){.meshy-tool-card{gap:10px;padding:8px}.meshy-tool-thumb{width:56px;height:56px}}
@container (max-width:280px){.meshy-tool-card{flex-direction:column}.meshy-tool-thumb{width:100%;height:auto;aspect-ratio:16/9}}

/* Left-sidebar Meshy page */
.meshy-page{box-sizing:border-box;height:100%;overflow-y:auto;container-type:inline-size}
.meshy-page-inner{box-sizing:border-box;max-width:960px;margin:0 auto;padding:40px 32px 48px;display:flex;flex-direction:column;gap:56px}
[role=dialog].meshy-modal{width:min(760px,calc(100vw - 48px));max-width:none}
.meshy-modal-viewer{position:relative;width:100%;height:min(480px,60vh);border-radius:var(--dsw-radius-lg,10px);overflow:hidden}
.meshy-links{display:flex;gap:16px}
.meshy-textlink{display:inline-flex;align-items:center;gap:4px;color:var(--dsw-alias-label-secondary);text-decoration:none}
.meshy-textlink:hover{color:var(--dsw-alias-label-primary)}
/* The Meshy page below the account: the ChatGPT app's home without its prompt box, at its sizes
   in the host's colors; its md and sm breakpoints (768px, 640px) are the page's own width here */
.meshy-page{--meshy-surface:var(--dsw-alias-bg-module-platform);--meshy-surface-strong:color-mix(in srgb,var(--dsw-alias-label-primary) 6%,var(--dsw-alias-bg-module-platform));--meshy-line:var(--dsw-alias-border-l2);--meshy-soft:var(--dsw-alias-label-secondary)}
.meshy-h2{margin:0;font-size:20px;font-weight:600;line-height:25px}
.meshy-block{display:flex;flex-direction:column;gap:16px}
.meshy-home-heading{display:flex;flex-direction:column;gap:6px}
.meshy-home-heading p{margin:0;font-size:14px;line-height:20px;color:var(--meshy-soft)}
.meshy-home-hero{display:flex;flex-direction:column;align-items:center;text-align:center}
.meshy-home-hero h2{margin:0;font-size:34px;font-weight:600;line-height:1.15;text-wrap:balance}
.meshy-suggest{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;width:100%;margin:24px 0 0;padding:0;list-style:none}
.meshy-suggest>li{display:flex;flex:1 1 0;min-width:0;max-width:220px}
.meshy-suggest-item{appearance:none;box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;min-width:0;min-height:51px;margin:0;padding:4px 12px 4px 5px;border:1px solid var(--meshy-line);border-radius:14px;background:var(--meshy-surface);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;font-weight:500;line-height:1.25;text-align:left;overflow-wrap:anywhere;cursor:pointer;transition:background-color .15s}
.meshy-suggest-item:hover{background:var(--meshy-surface-strong)}
.meshy-suggest-cover{flex:none;width:40px;height:40px;overflow:hidden;border-radius:10px;background:var(--meshy-surface-strong)}
.meshy-suggest-cover img{display:block;width:100%;height:100%;object-fit:cover;transition:transform .2s}
.meshy-suggest-item:hover .meshy-suggest-cover img{transform:scale(1.05)}
.meshy-recent{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;margin:0;padding:0;list-style:none}
.meshy-recent-tile{position:relative;aspect-ratio:1;overflow:hidden;border:1px solid var(--meshy-line);border-radius:16px;background:var(--meshy-surface)}
.meshy-recent-open{appearance:none;position:absolute;inset:0;display:flex;align-items:center;justify-content:center;margin:0;padding:0;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer}
.meshy-recent-open:disabled{cursor:default}
.meshy-recent-open img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .5s ease}
.meshy-recent-tile:hover .meshy-recent-open img{transform:scale(1.05)}
.meshy-recent-info{pointer-events:none;position:absolute;left:0;right:0;bottom:0;display:flex;align-items:flex-end;justify-content:space-between;gap:8px;padding:40px 12px 12px;background:linear-gradient(to bottom,transparent,rgba(0,0,0,.7));color:#fff}
.meshy-recent-text{display:flex;flex-direction:column;min-width:0}
.meshy-recent-title,.meshy-recent-meta{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.meshy-recent-title{font-size:12px;font-weight:500;line-height:16px}
.meshy-recent-meta{font-size:11px;line-height:15px;opacity:.8}
.meshy-recent-action{pointer-events:auto;appearance:none;display:inline-flex;align-items:center;justify-content:center;flex:none;width:32px;height:32px;margin:0;padding:0;border:0;border-radius:50%;background:rgba(255,255,255,.9);color:#000;cursor:pointer;opacity:0;transition:opacity .15s}
.meshy-recent-tile:hover .meshy-recent-action,.meshy-recent-action:focus-visible{opacity:1}
@media (hover:none){.meshy-recent-action{opacity:1}}
.meshy-recent-open:focus-visible,.meshy-recent-action:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:-2px}
.meshy-steps,.meshy-tips{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:0;padding:0;list-style:none}
.meshy-step{display:flex;flex-direction:column;gap:20px;padding:20px;border:1px solid var(--meshy-line);border-radius:16px;background:var(--meshy-surface)}
.meshy-step-n{display:inline-flex;align-items:center;justify-content:center;flex:none;width:36px;height:36px;border-radius:50%;background:var(--meshy-surface-strong);font-size:14px;font-weight:700}
.meshy-step-copy{display:flex;flex-direction:column;gap:6px;min-width:0}
.meshy-step-title{display:flex;align-items:center;gap:8px;font-size:16px;font-weight:600;line-height:24px}
.meshy-step-title svg,.meshy-tip>svg{flex:none;color:var(--meshy-soft)}
.meshy-step-body{font-size:14px;line-height:1.625;color:var(--meshy-soft)}
.meshy-tip{display:flex;gap:12px;padding:16px;border:1px solid var(--meshy-line);border-radius:16px;background:var(--meshy-surface)}
.meshy-tip .meshy-step-copy{gap:4px}
.meshy-tip-title{font-size:14px;font-weight:600;line-height:20px}
.meshy-pill-btn{appearance:none;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:40px;margin:0;padding:0 16px;border:1px solid var(--meshy-line);border-radius:999px;background:var(--meshy-surface);color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;font-weight:500;line-height:20px;white-space:nowrap;cursor:pointer;transition:background-color .2s,filter .2s}
.meshy-pill-btn:hover{background:var(--meshy-surface-strong)}
.meshy-pill-btn[data-primary]{border-color:transparent;background:var(--meshy-accent);color:#0d0d0d}
.meshy-pill-btn:disabled{cursor:default;opacity:.5}
.meshy-pill-btn[data-primary]:hover{background:var(--meshy-accent);filter:brightness(.95)}
.meshy-start{position:relative;isolation:isolate;overflow:hidden;border:1px solid var(--meshy-line);border-radius:24px}
.meshy-start>img{position:absolute;inset:0;z-index:-2;width:100%;height:100%;object-fit:cover;object-position:center 35%}
.meshy-start::before{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(to right,var(--dsw-alias-bg-base) 0%,color-mix(in srgb,var(--dsw-alias-bg-base) 85%,transparent) 50%,color-mix(in srgb,var(--dsw-alias-bg-base) 20%,transparent) 100%)}
.meshy-start-copy{box-sizing:border-box;display:flex;flex-direction:column;align-items:flex-start;gap:20px;max-width:60%;padding:40px 36px}
.meshy-start-eyebrow{font-size:12px;font-weight:600;letter-spacing:.12em;line-height:16px;text-transform:uppercase;color:var(--meshy-soft)}
.meshy-start h2{margin:0;font-size:32px;font-weight:700;line-height:1.25;text-wrap:balance}
.meshy-start p{margin:0;max-width:420px;font-size:16px;line-height:1.625;color:var(--meshy-soft)}
.meshy-start-actions{display:flex;flex-wrap:wrap;align-items:center;gap:12px}
.meshy-presets{scroll-margin-top:24px}
.meshy-presets-body{display:flex;align-items:flex-start;gap:24px}
.meshy-rail{position:sticky;top:16px;display:flex;flex-direction:column;gap:4px;flex:none;width:180px;margin:0;padding:0;list-style:none}
.meshy-rail>li{flex:none}
.meshy-rail-item{appearance:none;box-sizing:border-box;display:flex;align-items:center;width:100%;height:36px;margin:0;padding:0 14px;border:0;border-radius:12px;background:transparent;color:var(--meshy-soft);font:inherit;font-size:13px;font-weight:500;line-height:20px;text-align:left;white-space:nowrap;cursor:pointer;transition:background-color .15s,color .15s}
.meshy-rail-item:hover{background:var(--meshy-surface);color:var(--dsw-alias-label-primary)}
.meshy-rail-item[aria-pressed=true]{background:var(--meshy-surface-strong);color:var(--dsw-alias-label-primary)}
.meshy-preset-list{display:flex;flex-direction:column;gap:12px;flex:1;min-width:0;margin:0;padding:0;list-style:none}
.meshy-preset{display:flex;align-items:stretch;gap:16px;padding:12px;border:1px solid var(--meshy-line);border-radius:16px;background:var(--meshy-surface)}
.meshy-preset-cover{position:relative;flex:none;width:280px;aspect-ratio:4/3;overflow:hidden;border-radius:12px;background:var(--meshy-surface-strong)}
.meshy-preset-cover img{box-sizing:border-box;display:block;width:100%;height:100%;object-fit:cover}
.meshy-preset-cover[data-fit=contain] img{object-fit:contain;padding:12px}
.meshy-preset-text{display:flex;flex-direction:column;gap:8px;flex:1;min-width:0;padding:4px 8px 4px 0}
.meshy-preset-text h3{margin:0;font-size:16px;font-weight:600;line-height:24px}
.meshy-preset-text p{margin:0;font-size:14px;line-height:1.625;color:var(--meshy-soft)}
.meshy-tag{display:inline-flex;align-items:center;height:24px;padding:0 8px;border-radius:6px;background:var(--meshy-surface-strong);color:var(--meshy-soft);font-size:11px;font-weight:500}
.meshy-preset-cta{margin-top:auto;padding-top:8px}
.meshy-works{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px clamp(12px,1.7cqw,20px);margin:0;padding:0;list-style:none}
.meshy-work-open{appearance:none;display:flex;flex-direction:column;gap:10px;width:100%;margin:0;padding:0;border:0;border-radius:14px;background:none;color:var(--dsw-alias-label-primary);font:inherit;text-align:left;cursor:pointer}
.meshy-work-cover{position:relative;display:flex;align-items:center;justify-content:center;aspect-ratio:4/3;overflow:hidden;border-radius:14px;background:var(--meshy-surface-strong);color:var(--dsw-alias-label-tertiary)}
.meshy-work-cover>:is(img,video){position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
/*
 * The card's play control, pinned bottom left. At rest DrawAI's card mark (play and length); playing, play turns to
 * pause and DrawAI's 4px player bar opens in the middle, pushing the time to the right end, where "0:00 / " opens
 * before the length. The pill grows by flex-grow 0 to 1 and the elapsed part by a 0fr to 1fr grid column, so no
 * width is fixed; nothing else in the card moves.
 */
.meshy-work-play{position:absolute;left:10px;right:10px;bottom:10px;display:flex;color:#fff;pointer-events:none}
.meshy-work-pill{display:flex;align-items:center;flex:0 1 auto;min-width:0;padding:3px 8px;border-radius:7px;background:rgba(18,20,32,.6);font-size:11px;line-height:16px;font-variant-numeric:tabular-nums;white-space:nowrap;backdrop-filter:blur(12px);transition:flex-grow .2s cubic-bezier(.2,0,0,1)}
.meshy-work-mark{position:relative;flex:none;width:11px;height:11px;margin-right:6px}
.meshy-work-mark svg{position:absolute;inset:0;transition:opacity .2s,transform .2s cubic-bezier(.2,0,0,1)}
.meshy-work-mark svg+svg,.meshy-work-play[data-on] .meshy-work-mark svg:first-child{opacity:0;transform:scale(.4)}
.meshy-work-track{flex:1 1 0;min-width:0;height:4px;border-radius:2px;background:rgba(255,255,255,.3);overflow:hidden;opacity:0;transition:opacity .2s,margin .2s cubic-bezier(.2,0,0,1)}
.meshy-work-track>span{display:block;height:100%;background:#fff;transform:scaleX(0);transform-origin:left}
.meshy-work-time{display:flex;flex:none}
.meshy-work-elapsed{display:grid;grid-template-columns:0fr;transition:grid-template-columns .2s cubic-bezier(.2,0,0,1)}
.meshy-work-elapsed>span{min-width:0;overflow:hidden}
.meshy-work-play[data-on] .meshy-work-pill{flex-grow:1}
.meshy-work-play[data-on] .meshy-work-mark svg+svg{opacity:1;transform:none}
.meshy-work-play[data-on] .meshy-work-track{opacity:1;margin:0 8px 0 2px}
.meshy-work-play[data-on] .meshy-work-elapsed{grid-template-columns:1fr}
@media (prefers-reduced-motion:reduce){.meshy-work-play *,.meshy-work-backdrop,.meshy-work-film,.meshy-work-fade{transition:none!important}}
/* A card's caption, its name and how it was made: not shown for now (see WorkCard). */
.meshy-work-caption{display:flex;justify-content:space-between;align-items:baseline;gap:4px;flex-wrap:wrap;line-height:1.55}
.meshy-work-caption strong{color:var(--dsw-alias-label-primary);font-size:15px;font-weight:600}
.meshy-work-caption span{color:var(--dsw-alias-label-secondary);font-size:12px}
.meshy-work-open:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:4px}
.meshy-work-preview{display:flex;flex-direction:column;overflow:hidden;border-radius:16px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);box-shadow:0 20px 25px -5px rgba(0,0,0,.1),0 8px 10px -6px rgba(0,0,0,.1)}
.meshy-work-preview-media{position:relative;display:flex;align-items:center;justify-content:center;aspect-ratio:16/9;max-height:calc(100dvh - 220px);background:#111318;color:rgba(255,255,255,.35)}
.meshy-video :is(.meshy-work-backdrop>:is(img,video),.meshy-work-film){position:absolute;inset:0;width:100%;height:100%;max-height:none;object-fit:contain;border-radius:0;background:none;box-shadow:none}
.meshy-work-model{position:absolute;inset:0;cursor:grab;touch-action:none}
.meshy-work-backdrop{position:absolute;inset:0;pointer-events:none;transition:opacity .3s}
.meshy-work-backdrop[data-gone]{opacity:0}
/* The film's loading overlay, fading out as the film takes over. */
.meshy-work-fade{position:absolute;inset:0;transition:opacity .2s}
.meshy-work-fade[data-gone]{opacity:0}
/* The film waits unseen and out of the pointer's way until it takes over from the light turntable. */
.meshy-work-film{opacity:0;pointer-events:none;transition:opacity .2s}
.meshy-work-film[data-ready]{opacity:1;pointer-events:auto}
.meshy-work-model:active{cursor:grabbing}
/* The 3D preview's own loading and failure overlays, over the dimmed still on the dark media; no z-index of their own, so the close button stays on top. */
.meshy-work-preview-media .meshy-overlay{background:rgba(17,19,24,.55);color:rgba(255,255,255,.88)}
.meshy-work-preview-media .meshy-overlay .meshy-muted{color:rgba(255,255,255,.66)}
.meshy-work-preview-media .meshy-progress{background:rgba(255,255,255,.2)}
.meshy-work-preview-media .meshy-progress>span{background:#fff}
/*
 * The row to switch a work's models, along the bottom of its preview over the model, centred: each one's still only,
 * in a pill like the cards' play control. The others dimmed, the shown one at full light and ringed in white.
 * Its own box only, so the model turns everywhere else.
 */
.meshy-model-picker{position:absolute;left:50%;bottom:12px;display:flex;gap:6px;max-width:calc(100% - 24px);padding:6px;border-radius:12px;background:rgba(18,20,32,.6);backdrop-filter:blur(12px);transform:translateX(-50%)}
.meshy-model-picker button{appearance:none;position:relative;display:block;flex:none;margin:0;padding:0;border:0;border-radius:8px;background:none;cursor:pointer}
.meshy-model-picker img{display:block;width:40px;height:40px;border-radius:8px;object-fit:cover;opacity:.55;box-shadow:inset 0 0 0 1px rgba(255,255,255,.12);transition:opacity .15s,box-shadow .15s}
.meshy-model-picker button:hover img{opacity:.85}
.meshy-model-picker button[aria-pressed=true] img{opacity:1;box-shadow:0 0 0 2px #fff}
.meshy-model-picker button:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:3px}
/* Where each model's file stands: in colour once down, grey until then; a bar filling as it comes down, a clock while it waits, "!" if it failed. */
.meshy-model-picker button:not([data-status=ready]) img{filter:grayscale(1)}
.meshy-model-bar{position:absolute;left:5px;right:5px;bottom:5px;height:3px;border-radius:2px;background:rgba(255,255,255,.3);overflow:hidden;pointer-events:none}
.meshy-model-bar>span{display:block;height:100%;background:#fff;transform:scaleX(0);transform-origin:left;transition:transform .2s linear}
.meshy-model-mark{position:absolute;right:-4px;bottom:-4px;display:flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;background:#30333d;color:#fff;font-size:11px;font-weight:700;line-height:1;box-shadow:0 0 0 1.5px rgba(18,20,32,.9);pointer-events:none}
.meshy-work-preview-text{display:flex;flex-direction:column;gap:6px;padding:16px 20px 20px}
.meshy-work-preview-text h3{margin:0;font-size:18px;font-weight:600;line-height:26px}
.meshy-work-preview-text p{margin:0;color:var(--meshy-soft);font-size:14px;line-height:22px}
.meshy-work-tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}
@container (max-width:760px){.meshy-page .meshy-works{grid-template-columns:repeat(2,minmax(0,1fr))}.meshy-page .meshy-work-caption{flex-direction:column}}
@container (max-width:560px){.meshy-page .meshy-works{grid-template-columns:1fr}.meshy-page .meshy-work-caption{flex-direction:row}}
.meshy-suggest-item:focus-visible,.meshy-pill-btn:focus-visible,.meshy-rail-item:focus-visible,.meshy-video-close:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:2px}
.meshy-video-layer{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:32px;background:rgba(0,0,0,.4)}
.meshy-video{position:relative;width:100%;max-width:960px}
.meshy-video video{display:block;width:100%;max-height:calc(100dvh - 64px);border-radius:16px;background:#000;box-shadow:0 20px 25px -5px rgba(0,0,0,.1),0 8px 10px -6px rgba(0,0,0,.1)}
.meshy-video-close{appearance:none;position:absolute;top:8px;right:8px;z-index:2;display:flex;align-items:center;justify-content:center;width:36px;height:36px;margin:0;padding:0;border:0;border-radius:50%;background:rgba(0,0,0,.6);color:#fff;cursor:pointer}
.meshy-video-close:hover{background:rgba(0,0,0,.8)}
/* Full-round shapes stay circles and pills under the host's superellipse corners (its corner-shape.css) */
.meshy-step-n,.meshy-pill-btn,.meshy-video-close,.meshy-recent-action,.meshy-badge,.meshy-dot,.meshy-progress,.meshy-progress>span,.meshy-skeleton[data-round],.meshy-slider-track,.meshy-slider-thumb,.meshy-tile-badge,.meshy-work-track,.meshy-model-bar,.meshy-model-mark,.meshy-update-line,.meshy-update-line-close,.meshy-bar-tabs button[aria-current=page]::after{corner-shape:round}
@container (max-width:767px){.meshy-page-inner{gap:48px;padding:40px 16px}.meshy-h2{font-size:18px;line-height:22px}.meshy-home-hero h2{font-size:26px}.meshy-suggest{justify-content:flex-start}.meshy-suggest>li{flex:0 0 calc(50% - 4px);max-width:none}.meshy-page .meshy-recent{grid-template-columns:repeat(3,minmax(0,1fr))}.meshy-page .meshy-steps,.meshy-page .meshy-tips{grid-template-columns:1fr}.meshy-step{flex-direction:row;gap:16px;padding:16px}.meshy-step-title{font-size:14px;line-height:20px}.meshy-start>img{object-position:70% center}.meshy-start-copy{max-width:none;padding:28px 24px}.meshy-start h2{font-size:24px}.meshy-start p{font-size:14px}.meshy-presets-body{flex-direction:column;align-items:stretch;gap:16px}.meshy-rail{position:static;flex-direction:row;gap:8px;width:auto;overflow-x:auto}.meshy-rail-item{width:auto;border-radius:999px;corner-shape:round}.meshy-preset-cover{width:240px}}
@container (max-width:639px){.meshy-page .meshy-recent{grid-template-columns:repeat(2,minmax(0,1fr))}.meshy-preset{flex-direction:column}.meshy-preset-cover{width:100%;aspect-ratio:16/10}.meshy-preset-text{padding:4px 0}.meshy-video-layer{padding:16px}.meshy-video video{max-height:calc(100dvh - 32px)}}
/* The Meshy page's header, after the DrawAI plugin's: the logo and name, the tabs in the middle, the account at the right. */
.meshy-bar{position:relative;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:12px;margin:8px 0 -24px}
/*
 * A newer release, in one line laid over the space above the bar (the page's top padding and the bar's own margin,
 * 48px): out of the flow, so the bar and all below sit where they do with or without it. Centred, one line, the name
 * cut short if the page is too narrow.
 */
.meshy-update-line{position:absolute;bottom:100%;left:50%;display:flex;align-items:center;gap:6px;box-sizing:border-box;max-width:100%;height:24px;margin-bottom:12px;padding:0 4px 0 10px;border-radius:12px;background:var(--meshy-surface);color:var(--meshy-soft);font-size:12px;line-height:18px;white-space:nowrap;transform:translateX(-50%)}
.meshy-update-line-title{min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--dsw-alias-label-primary);font-weight:500}
.meshy-update-line a,.meshy-update-line button{appearance:none;display:inline-flex;align-items:center;gap:2px;flex:none;margin:0;padding:0;border:0;background:none;color:var(--meshy-soft);font:inherit;text-decoration:none;cursor:pointer}
.meshy-update-line a:hover,.meshy-update-line button:hover{color:var(--dsw-alias-label-primary)}
.meshy-update-line .meshy-update-line-close{justify-content:center;width:18px;height:18px;margin-left:2px;border-radius:50%}
.meshy-update-line .meshy-update-line-close:hover{background:var(--meshy-surface-strong)}
.meshy-update-line :is(a,button):focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:2px}
.meshy-bar-brand{display:inline-flex;align-items:center;gap:9px;justify-self:start;font-size:22px;font-weight:700;line-height:34px;letter-spacing:-.04em}
.meshy-bar-brand .meshy-logo{width:33px;height:33px;border-radius:10px}
.meshy-bar-tabs{display:flex;gap:30px}
.meshy-bar-tabs button{appearance:none;position:relative;display:inline-flex;flex-direction:column;align-items:center;margin:0;padding:8px 0;border:0;background:transparent;color:var(--meshy-soft);font:inherit;font-size:14px;font-weight:500;line-height:22px;white-space:nowrap;cursor:pointer;transition:color .2s}
.meshy-bar-tabs button::before{content:attr(data-label);height:0;overflow:hidden;visibility:hidden;font-weight:650;pointer-events:none}
.meshy-bar-tabs button:hover,.meshy-bar-tabs button[aria-current=page]{color:var(--dsw-alias-label-primary)}
.meshy-bar-tabs button[aria-current=page]{font-weight:650}
.meshy-bar-tabs button[aria-current=page]::after{content:'';position:absolute;right:20%;bottom:0;left:20%;height:3px;border-radius:3px;background:var(--meshy-accent)}
/* As tall as the sign-in buttons, so the account takes the same room loading, signed in or out. */
.meshy-bar-account{display:flex;align-items:center;gap:8px;justify-self:end;min-height:38px}
.meshy-bar-text{appearance:none;box-sizing:border-box;display:inline-flex;align-items:center;gap:7px;height:38px;margin:0;padding:0 10px;border:0;border-radius:10px;background:transparent;color:var(--meshy-soft);font:inherit;font-size:13px;line-height:20px;white-space:nowrap;cursor:pointer}
.meshy-bar-text:hover{background:var(--meshy-surface);color:var(--dsw-alias-label-primary)}
/* The website header's credits pill: the icon, the balance and a gold "+". */
.meshy-bar-credits{box-sizing:border-box;display:inline-flex;align-items:center;gap:8px;height:32px;margin-right:4px;padding:0 4px 0 12px;border-radius:10px;background:var(--meshy-surface);color:var(--dsw-alias-label-primary);font-size:13px;font-weight:700;line-height:18px;font-variant-numeric:tabular-nums;text-decoration:none;white-space:nowrap;transition:background-color .1s}
.meshy-bar-credits:hover{background:var(--meshy-surface-strong)}
span.meshy-bar-credits:hover{background:var(--meshy-surface)}
.meshy-credit-plus{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:6px;background:linear-gradient(90deg,#f9e855,#e99430);color:#0d0d0d}
.meshy-bar-credits:hover .meshy-credit-plus{background:linear-gradient(90deg,#f9bd55,#e689a1)}
body[data-ds-dark-theme] .meshy-root .meshy-credit-num{background:linear-gradient(90deg,#f9e855,#e99430);-webkit-background-clip:text;background-clip:text;color:transparent}
/* The avatar and its menu, as the website header's. */
.meshy-avatar-menu{position:relative;display:inline-flex}
.meshy-avatar{appearance:none;position:relative;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;margin:0;padding:0;border:0;border-radius:50%;corner-shape:round;background:var(--meshy-surface-strong);color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;font-weight:600;cursor:pointer;transition:box-shadow .15s}
.meshy-avatar:hover,.meshy-avatar[aria-expanded=true]{box-shadow:0 0 0 2px var(--meshy-line)}
.meshy-avatar-dot{position:absolute;top:-1px;right:-1px;width:9px;height:9px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-state-success-primary);box-shadow:0 0 0 2px var(--dsw-alias-bg-base)}
.meshy-avatar-dot[data-warn]{background:var(--dsw-alias-state-warn-primary)}
.meshy-menu{position:absolute;top:100%;right:0;z-index:30;box-sizing:border-box;display:flex;flex-direction:column;width:300px;margin-top:10px;padding:8px;border:1px solid var(--meshy-line);border-radius:16px;background:var(--dsw-alias-bg-base);box-shadow:0 16px 40px -12px rgb(0 0 0 / .22),0 4px 12px -6px rgb(0 0 0 / .1);animation:meshy-menu-in .14s ease-out}
@keyframes meshy-menu-in{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}
.meshy-menu::before{content:'';position:absolute;right:0;bottom:100%;left:0;height:12px}
.meshy-menu-head{display:flex;align-items:center;gap:12px;padding:8px 8px 12px}
.meshy-menu-avatar{display:inline-flex;align-items:center;justify-content:center;flex:none;width:40px;height:40px;border-radius:50%;corner-shape:round;background:var(--meshy-surface-strong);font-size:16px;font-weight:600}
.meshy-menu-who{display:flex;flex-direction:column;gap:2px;min-width:0}
.meshy-menu-name{overflow:hidden;font-size:14px;font-weight:600;line-height:20px;text-overflow:ellipsis;white-space:nowrap}
.meshy-menu-sub{overflow:hidden;color:var(--meshy-soft);font-size:12px;line-height:16px;text-overflow:ellipsis;white-space:nowrap}
.meshy-menu-note{display:flex;align-items:flex-start;gap:8px;margin:0 0 8px;padding:8px 10px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 10%,transparent);color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px}
.meshy-menu-note .meshy-dot{margin-top:6px}
.meshy-menu-group{display:flex;flex-direction:column;gap:2px;padding:6px 0;border-top:1px solid var(--meshy-line);border-bottom:1px solid var(--meshy-line)}
.meshy-menu-item{appearance:none;box-sizing:border-box;display:flex;align-items:center;gap:10px;min-height:36px;margin:0;padding:6px 8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:20px;text-align:left;text-decoration:none;cursor:pointer;transition:background-color .1s}
.meshy-menu-item>svg:first-child{flex:none;color:var(--meshy-soft)}
.meshy-menu-item:hover,.meshy-menu-item:focus-visible{background:var(--dsw-alias-interactive-bg-hover);outline:none}
.meshy-menu-item>:last-child:not(:first-child):not(:only-child){margin-left:auto;color:var(--meshy-soft)}
.meshy-menu-foot{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:10px 4px 2px 8px;color:var(--meshy-soft);font-size:11px;line-height:16px}
.meshy-menu-out{appearance:none;box-sizing:border-box;display:inline-flex;align-items:center;gap:5px;flex:none;height:28px;margin:0;padding:0 10px;border:1px solid var(--meshy-line);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:16px;cursor:pointer}
.meshy-menu-out:hover,.meshy-menu-out:focus-visible{background:var(--meshy-surface);outline:none}
.meshy-bar-primary{appearance:none;box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;flex:none;height:38px;margin:0;padding:0 17px;border:0;border-radius:10px;background:var(--meshy-accent);color:#0d0d0d;font:inherit;font-size:13px;font-weight:600;line-height:18px;text-decoration:none;white-space:nowrap;cursor:pointer}
.meshy-bar-primary:hover{filter:brightness(.95)}
.meshy-bar-tabs button:focus-visible,.meshy-bar-text:focus-visible,.meshy-bar-primary:focus-visible,.meshy-bar-credits:focus-visible,.meshy-avatar:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:2px}
[role=dialog].meshy-settings-modal{width:min(560px,calc(100vw - 48px));max-width:none}
/* My assets, as the ChatGPT app's: the section and filter pills, the grid, the empty state, the pages. */
.meshy-assets{display:flex;flex-direction:column;gap:16px}
.meshy-sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.meshy-asset-pills{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.meshy-asset-pill{appearance:none;display:inline-flex;align-items:center;gap:6px;height:36px;margin:0;padding:0 12px;border:0;border-radius:999px;corner-shape:round;background:transparent;color:var(--meshy-soft);font:inherit;font-size:13px;font-weight:500;line-height:18px;cursor:pointer;transition:background-color .15s,color .15s}
.meshy-asset-pill:hover{background:var(--meshy-surface);color:var(--dsw-alias-label-primary)}
.meshy-asset-pill[aria-pressed=true]{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base)}
.meshy-asset-pill:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:2px}
.meshy-asset-pills-sep{width:1px;height:20px;margin:0 6px;background:var(--meshy-line)}
.meshy-recent.meshy-assets-grid{grid-template-columns:repeat(4,minmax(0,1fr))}
/* Waiting, an error and the empty state take the empty state's room, so the page under them stays put when the list answers. */
.meshy-assets-wait{display:flex;align-items:center;justify-content:center;box-sizing:border-box;min-height:306px;color:var(--meshy-soft)}
.meshy-spin{animation:meshy-spin 1s linear infinite}
@keyframes meshy-spin{to{transform:rotate(360deg)}}
.meshy-assets-error{display:flex;align-items:center;justify-content:center;box-sizing:border-box;min-height:306px;margin:0;color:var(--dsw-alias-state-error-primary);font-size:14px;text-align:center}
.meshy-assets-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;box-sizing:border-box;min-height:306px;padding:64px 24px;border:1px dashed var(--meshy-line);border-radius:16px;text-align:center}
.meshy-assets-empty-icon{display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;border-radius:16px;background:var(--meshy-surface);color:var(--meshy-soft)}
.meshy-assets-empty-title{margin:0;font-size:16px;font-weight:600;line-height:24px}
.meshy-assets-empty-body{max-width:360px;margin:0 0 8px;color:var(--meshy-soft);font-size:14px;line-height:20px}
.meshy-assets-pager{display:flex;align-items:center;justify-content:center;gap:12px;color:var(--meshy-soft);font-size:14px;font-variant-numeric:tabular-nums}
.meshy-assets-count{margin:0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:16px;text-align:center}
@container (max-width:767px){.meshy-recent.meshy-assets-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
@container (max-width:639px){.meshy-recent.meshy-assets-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container (max-width:767px){.meshy-bar{grid-template-columns:1fr auto;row-gap:8px}.meshy-bar-tabs{grid-column:1/-1;grid-row:2;gap:24px;overflow-x:auto}}
@media (prefers-reduced-motion:reduce){.meshy-root *,.meshy-root *::before,.meshy-root *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}.meshy-recent-tile:hover .meshy-recent-open img{transform:none}}
`

export function ensureStyles(): void {
  if (typeof document === 'undefined') return
  const id = 'meshy-dsh/client.css'
  let tag = document.querySelector<HTMLStyleElement>(`style[data-plugin-css="${id}"]`)
  if (!tag) {
    tag = document.createElement('style')
    tag.dataset.plugin = 'meshy-dsh'
    tag.dataset.pluginCss = id
    document.head.append(tag)
  }
  if (tag.textContent !== CSS) tag.textContent = CSS
}

ensureStyles()
