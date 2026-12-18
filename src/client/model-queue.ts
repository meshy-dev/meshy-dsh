// The models of one Showcase work, loaded one at a time while its preview is open (studio-page.tsx WorkModel).

/** Where one model stands: waiting its turn, coming down (bytes read of total, then being prepared), ready, or failed. */
export type ModelState =
  | { readonly status: 'queued' }
  | { readonly status: 'loading'; readonly progress?: [number, number]; readonly preparing?: boolean }
  | { readonly status: 'ready' }
  | { readonly status: 'failed'; readonly error: unknown }

/** What `load` reports while its model comes down: bytes read of total, then that the bytes are in and being prepared. */
export type LoadReport = { progress(read: number, total: number): void; preparing(): void }

export type ModelQueue = {
  /** Show this one: if it waits, it goes first, ahead of the one coming down (which waits again, right after it). */
  want(id: string): void
  /** Try a failed one again, first. */
  retry(id: string): void
  /** The preview closed: cancel the one coming down, and start nothing more. */
  close(): void
}

/**
 * Loads a work's models one at a time, so they never split the bandwidth: `first` (the one shown on opening), then the
 * rest in their order. Picking one still waiting moves it to the front and cancels the one under way, which waits again
 * right behind it. A failure does not stop the others. `load` gets a signal that is aborted when its model is put back
 * or the preview closes; whatever it made by then is its to release. Every change of state goes to `onChange`.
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
    let progress: [number, number] | undefined
    onChange(id, { status: 'loading' })
    load(id, run.abort.signal, {
      progress(read, total) {
        progress = [read, total]
        if (current === run) onChange(id, { status: 'loading', progress })
      },
      preparing() {
        if (current === run) onChange(id, { status: 'loading', progress, preparing: true })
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
