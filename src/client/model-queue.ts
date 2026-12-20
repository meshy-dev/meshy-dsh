// The models of one Showcase work while its preview is open (studio-page.tsx WorkModel): their files come down one at a
// time and are kept as bytes; one model at a time is prepared and drawn from them.

/** Where one model's file stands: waiting its turn, coming down (bytes read of total), down (`ready`), or failed. */
export type ModelState =
  | { readonly status: 'queued' }
  | { readonly status: 'loading'; readonly progress?: [number, number] }
  | { readonly status: 'ready' }
  | { readonly status: 'failed'; readonly error: unknown }

/** What `load` reports while its file comes down. */
export type LoadReport = { progress(read: number, total: number): void }

export type ModelQueue = {
  /** Show this one: if it waits, it goes first, ahead of the one coming down (which waits again, right after it). */
  want(id: string): void
  /** Try a failed one again, first. */
  retry(id: string): void
  /** The preview closed: cancel the one coming down, and start nothing more. */
  close(): void
}

/**
 * Downloads a work's model files one at a time, so they never split the bandwidth: `first` (the one shown on opening),
 * then the rest in their order. Picking one still waiting moves it to the front and cancels the one under way, which
 * waits again right behind it. A failure does not stop the others. `load` gets a signal that is aborted when its file
 * is put back or the preview closes. Every change of state goes to `onChange`.
 */
export function createModelQueue(options: {
  ids: readonly string[]
  first: string
  load(id: string, signal: AbortSignal, report: LoadReport): Promise<unknown>
  onChange(id: string, state: ModelState): void
}): ModelQueue {
  const { ids, first, load, onChange } = options
  const waiting = [first, ...ids.filter((id) => id !== first)]
  const failed = new Set<string>()
  let current: { id: string; abort: AbortController } | undefined
  let closed = false

  const next = () => {
    if (closed || current) return
    const id = waiting.shift()
    if (id === undefined) return
    const run = { id, abort: new AbortController() }
    current = run
    onChange(id, { status: 'loading' })
    load(id, run.abort.signal, {
      progress(read, total) {
        if (current === run) onChange(id, { status: 'loading', progress: [read, total] })
      },
    })
      .then(() => {
        if (current !== run) return
        current = undefined
        onChange(id, { status: 'ready' })
        next()
      })
      .catch((error) => {
        if (current !== run) return
        current = undefined
        failed.add(id)
        onChange(id, { status: 'failed', error })
        next()
      })
  }

  const want = (id: string) => {
    if (closed || !waiting.includes(id)) return
    waiting.splice(waiting.indexOf(id), 1)
    waiting.unshift(id)
    if (current) {
      const put = current
      current = undefined
      put.abort.abort()
      waiting.splice(1, 0, put.id)
      onChange(put.id, { status: 'queued' })
    }
    next()
  }

  for (const id of waiting) onChange(id, { status: 'queued' })
  next()

  return {
    want,
    retry(id) {
      if (closed || !failed.delete(id)) return
      waiting.push(id)
      onChange(id, { status: 'queued' })
      want(id)
    },
    close() {
      closed = true
      waiting.length = 0
      current?.abort.abort()
      current = undefined
    },
  }
}

/** What the view shows: the model drawn now, if any, or the one that could not be prepared. */
export type ViewState = { readonly drawn?: string; readonly failed?: { readonly id: string; readonly error: unknown } }

export type ModelView = {
  /** Draw this model (its file is down), letting the one drawn before go first; none, to just let it go. */
  show(id?: string): void
  /** The preview closed: let the drawn one go and prepare nothing more. */
  close(): void
}

/**
 * One model drawn at a time. `show` lets the drawn one go at once and prepares the next only after the one before has
 * finished preparing and been let go too, so two are never held together however fast the picks come. `mount` prepares
 * and draws one; its result's `dispose` lets it go (GPU data, textures, geometry). Its signal is aborted when that
 * model is replaced or the view closes, so it can stop early; one that finishes preparing anyway is let go straight
 * away, and never shown as drawn.
 */
export function createModelView<V extends { dispose(): void }>(options: {
  mount(id: string, signal: AbortSignal): Promise<V>
  onChange(state: ViewState): void
}): ModelView {
  const { mount, onChange } = options
  let current: { id: string; view?: V; abort: AbortController } | undefined
  let turn: Promise<void> = Promise.resolve()
  let closed = false

  const release = () => {
    if (!current) return
    current.abort.abort()
    current.view?.dispose()
    current.view = undefined
    current = undefined
  }

  return {
    show(id) {
      if (closed || (id !== undefined && current?.id === id)) return
      release()
      onChange({})
      if (id === undefined) return
      const run: { id: string; view?: V; abort: AbortController } = { id, abort: new AbortController() }
      const { signal } = run.abort
      current = run
      turn = turn.then(async () => {
        if (signal.aborted) return
        try {
          const view = await mount(id, signal)
          if (signal.aborted) return view.dispose()
          run.view = view
          onChange({ drawn: id })
        } catch (error) {
          if (signal.aborted) return
          // Nothing is held, so the same model can be asked for again.
          if (current === run) current = undefined
          onChange({ failed: { id, error } })
        }
      })
    },
    close() {
      closed = true
      release()
    },
  }
}
