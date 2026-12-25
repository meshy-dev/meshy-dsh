// The Meshy entries' handoff to the agent, on the page: each chat's composer as its input overlay
// reports it, the browser's image and video choosers, and saving picked files under meshy_input/
// in the chat's workspace. What an entry asks for, and the order of its steps, are in workbench.ts.
import { useEffect, useRef, useState } from 'react'
import { IconWarningOutlineRegular, Toast, writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives'
import type { T } from './locales.ts'
import { putInComposer, runEntry, type Entry, type HandOffResult, type InputActions, type PromptTarget } from './workbench.ts'

export { COMMAND_ENTRIES, ENTRIES, MOTION_VIDEO, type Entry, type HandOffResult } from './workbench.ts'

/** The largest image saved (the host refuses larger ones too). */
export const MAX_IMAGE_BYTES = 20 << 20
/** The largest video saved: the most Meshy's video to motion takes (the host refuses larger ones too). */
export const MAX_VIDEO_BYTES = 200_000_000

/** A short notice; `warn` marks one that reports a problem. */
export type Notice = { text: string; warn?: boolean }

/** The notice for an entry's outcome, if it needs one; `entry` tells a video's notices from an image's. */
export function handOffNotice(result: HandOffResult, t: T, entry?: Entry): Notice | undefined {
  switch (result.status) {
    case 'composer': return { text: t('sidebar.composerAdded') }
    case 'copied': return { text: t('sidebar.composerCopied') }
    case 'tooMany': return { text: entry?.video ? t('entry.tooManyVideos') : t('entry.tooMany', { count: result.max }), warn: true }
    case 'failed': return { text: t(entry?.video ? 'entry.videoFailed' : 'entry.uploadFailed', { message: result.message }), warn: true }
    default: return undefined
  }
}

/** A notice as the host's toast: a check for done, the warning sign for a problem. */
export function NoticeToast({ notice, anchor, onDone }: { notice: Notice; anchor?: HTMLElement; onDone(): void }) {
  return notice.warn
    ? <Toast text={notice.text} icon={<IconWarningOutlineRegular />} anchor={anchor} onDone={onDone} />
    : <Toast text={notice.text} tone="success" anchor={anchor} onDone={onDone} />
}

type InputHook = <V>(select: (s: { draft: string }) => V) => V
type Composer = { actions: InputActions; draftEmpty(): boolean | undefined; focus(): void; notify(notice: Notice): void }
const composers = new Map<string, Composer>()
const composerWaiters = new Set<(sessionId: string, composer: Composer) => void>()

/** How long a request started from the Meshy page waits for its new session's composer. */
const NEW_SESSION_MS = 10_000

/**
 * The next chat composer to mount, for a request started outside any chat: dsh opens the new
 * session without naming it, and its composer reports itself as it mounts. Undefined after `ms`.
 */
function nextComposer(ms: number): Promise<{ sessionId: string; composer: Composer } | undefined> {
  return new Promise((resolve) => {
    const done = (found?: { sessionId: string; composer: Composer }) => {
      clearTimeout(timer)
      composerWaiters.delete(waiter)
      resolve(found)
    }
    const waiter = (sessionId: string, composer: Composer) => done({ sessionId, composer })
    const timer = setTimeout(() => done(), ms)
    composerWaiters.add(waiter)
  })
}

/**
 * An invisible `conversation.input.overlay` entry: it records its chat's input actions, so an
 * entry opened outside the conversation (the /meshy command, the Studio) can fill the composer.
 */
export function ComposerTracker(props: { meshySession?: string; inputActions?: InputActions; useInput?: InputHook }) {
  const draftEmpty = props.useInput ? props.useInput((s) => !s.draft.trim()) : undefined
  const empty = useRef(draftEmpty)
  empty.current = draftEmpty
  const anchor = useRef<HTMLSpanElement>(null)
  const [notice, setNotice] = useState<Notice & { seq: number }>()
  const { meshySession: id, inputActions: actions } = props
  useEffect(() => {
    if (!id || !actions) return
    const entry: Composer = {
      actions,
      draftEmpty: () => empty.current,
      focus: () => focusEditor(anchor.current),
      notify: (n) => setNotice((prev) => ({ ...n, seq: (prev?.seq ?? 0) + 1 })),
    }
    composers.set(id, entry)
    for (const waiter of [...composerWaiters]) waiter(id, entry)
    return () => {
      if (composers.get(id) === entry) composers.delete(id)
    }
  }, [id, actions])
  return (
    <>
      <span ref={anchor} hidden />
      {notice && <NoticeToast key={notice.seq} notice={notice} onDone={() => setNotice(undefined)} />}
    </>
  )
}

/** The composer's editor next to this overlay's anchor, if it can be found. */
function editorNear(anchor: HTMLElement | null): HTMLElement | null {
  let scope = anchor?.parentElement ?? null
  for (let depth = 0; scope && depth < 8; depth++) {
    const editor = scope.querySelector<HTMLElement>('[contenteditable="true"]')
    if (editor) return editor
    scope = scope.parentElement
  }
  return null
}

function isEditable(el: Element | null): boolean {
  return !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement).isContentEditable)
}

/**
 * Put the caret at the end of the composer this overlay belongs to (best effort). A menu that
 * started the handoff hands focus back to its button as it closes, so this tries again shortly
 * after, unless the user has meanwhile moved to another text field.
 */
function focusEditor(anchor: HTMLElement | null): void {
  const attempt = () => {
    try {
      const editor = editorNear(anchor)
      const active = document.activeElement
      if (!editor || editor.contains(active)) return true
      if (isEditable(active)) return false
      editor.focus({ preventScroll: true })
      const range = document.createRange()
      range.selectNodeContents(editor)
      range.collapse(false)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
      return true
    } catch {
      return false // The request is in the composer either way.
    }
  }
  if (!attempt()) return
  for (const delay of [150, 400]) setTimeout(attempt, delay)
}

/** The browser's file chooser for PNG, JPEG or WebP images; resolves to [] when cancelled. */
export function pickImages(multiple: boolean): Promise<File[]> {
  return pickFiles('image/png,image/jpeg,image/webp', multiple)
}

/** The browser's file chooser for one MP4, MOV or AVI video; resolves to [] when cancelled. */
export function pickVideo(): Promise<File[]> {
  return pickFiles('video/mp4,video/quicktime,video/x-msvideo,.mp4,.mov,.avi', false)
}

function pickFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.style.display = 'none'
    let settled = false
    const done = (files: File[]) => {
      if (settled) return
      settled = true
      input.remove()
      resolve(files)
    }
    input.addEventListener('change', () => done([...(input.files ?? [])]))
    input.addEventListener('cancel', () => done([]))
    document.body.appendChild(input)
    input.click()
  })
}

/** Save one picked image under meshy_input/ in the chat's workspace; resolves to its path. */
export async function saveImage(sessionId: string, file: File, t: T): Promise<string> {
  if (file.size > MAX_IMAGE_BYTES) throw new Error(t('entry.tooBig', { name: file.name, max: MAX_IMAGE_BYTES >> 20 }))
  return saveInput(sessionId, file, 'image')
}

/** Save one picked video under meshy_input/ in the chat's workspace; resolves to its path. */
export async function saveVideo(sessionId: string, file: File, t: T): Promise<string> {
  if (file.size > MAX_VIDEO_BYTES) throw new Error(t('entry.tooBig', { name: file.name, max: MAX_VIDEO_BYTES / 1e6 }))
  return saveInput(sessionId, file, 'video')
}

/** Save one file of the kind its entry asked for; the host refuses a file of the other kind. */
async function saveInput(sessionId: string, file: File, kind: 'image' | 'video'): Promise<string> {
  const query = `session=${encodeURIComponent(sessionId)}&name=${encodeURIComponent(file.name)}&kind=${kind}`
  const res = await fetch(`api/meshy.input?${query}`, { method: 'POST', cache: 'no-store', body: file })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || typeof data?.file !== 'string') throw new Error(data?.error ?? `HTTP ${res.status}`)
  return data.file
}

/**
 * Run one entry picked from the `/meshy` command. dsh removes the typed `/meshy` once the pick
 * settles, and only while the draft is unchanged, so the request goes in after that; a problem
 * is shown next to the composer.
 */
export function handOffFromCommand(sessionId: string, entry: Entry, locale: 'en' | 'zh', t: T): void {
  setTimeout(() => {
    void handOff(sessionId, entry, locale, t).then((result) => {
      const notice = result.status === 'composer' ? undefined : handOffNotice(result, t)
      if (notice) composers.get(sessionId)?.notify(notice)
    })
  }, 0)
}

/**
 * Hand the Meshy page's request to a new session. Words alone go in as the session opens; images
 * are saved under that session's meshy_input/ once its composer mounts, and the request naming
 * them goes in then.
 */
export async function handOffToNewSession(
  start: (prompt: string) => void,
  images: readonly File[],
  request: (files: readonly string[]) => string,
  t: T,
): Promise<HandOffResult> {
  if (images.length === 0) {
    start(request([]))
    return { status: 'composer' }
  }
  const next = nextComposer(NEW_SESSION_MS)
  start('')
  const found = await next
  if (!found) return { status: 'failed', message: 'the new session did not open' }
  let files: string[]
  try {
    files = await Promise.all(images.map((file) => saveImage(found.sessionId, file, t)))
  } catch (err) {
    return { status: 'failed', message: String((err as Error)?.message ?? err) }
  }
  const { composer } = found
  const outcome = await putInComposer(
    { inputActions: composer.actions, draftEmpty: composer.draftEmpty(), copy: writeClipboard },
    request(files),
  )
  if (outcome === 'composer') requestAnimationFrame(() => composer.focus())
  return { status: outcome }
}

/**
 * Put a request in a chat's composer, as its input overlay reported it, else copy it to the
 * clipboard; the caret goes to the end of the composer.
 */
export async function putInChat(sessionId: string, text: string): Promise<'composer' | 'copied' | 'none'> {
  const composer = composers.get(sessionId)
  const outcome = await putInComposer({ inputActions: composer?.actions, draftEmpty: composer?.draftEmpty(), copy: writeClipboard }, text)
  if (outcome === 'composer') requestAnimationFrame(() => composer?.focus())
  return outcome
}

/**
 * Run one entry for a chat; the composer is the chat's own, else the request is copied. `target`
 * is the model a Studio step's request names (a motion from a video names its character).
 */
export function handOff(
  sessionId: string,
  entry: Entry,
  locale: 'en' | 'zh',
  t: T,
  opts: { onSaving?(): void; target?: PromptTarget } = {},
): Promise<HandOffResult> {
  return runEntry(entry, locale, {
    pick: (multiple, media) => (media === 'video' ? pickVideo() : pickImages(multiple)),
    save: (file) => (entry.video ? saveVideo(sessionId, file, t) : saveImage(sessionId, file, t)),
    put: (text) => putInChat(sessionId, text),
    onSaving: opts.onSaving,
  }, opts.target)
}
