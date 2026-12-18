// Host-local pub/sub event bus for live task updates, workspace model announcements, and
// right-sidebar focus requests. Listeners are isolated so one error never interrupts others.

import { randomUUID } from 'node:crypto'

/**
 * Create a lightweight pub/sub bus scoped to one host instance (or test).
 */
export function createEventBus() {
  const listeners = new Set()

  // Keep a bounded tail for clients between checks. A fresh page starts
  // at the current cursor so old requests to open the Studio never replay.
  const history = []
  let cursor = randomUUID()
  const active = new Map()

  function changes(sessionId, after, project) {
    const start = after === cursor || !after ? history.length : history.findIndex(item => item.after === after)
    const events = start < 0 ? [] : history.slice(start).map(item => project(item.event)).filter(Boolean)
    return { cursor, events, active: active.has(sessionId), reset: start < 0 }
  }

  // Count actual producers, including inline waits. A remote task may still be
  // running after its local watcher stops, or finish before a file is saved.
  async function track(run, work) {
    const id = run.sessionId
    if (!run.long || !id) return work()
    active.set(id, (active.get(id) ?? 0) + 1)
    try {
      return await work()
    } finally {
      const remaining = active.get(id) - 1
      if (remaining) active.set(id, remaining)
      else active.delete(id)
    }
  }

  function emit(event) {
    if (!event || typeof event !== 'object') return
    history.push({ after: cursor, event })
    if (history.length > 256) history.shift()
    cursor = randomUUID()
    for (const listener of [...listeners]) {
      try {
        listener(event)
      } catch {
        // One failing listener must not disrupt other subscribers or SSE streams.
      }
    }
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') return () => {}
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }

  return { emit, subscribe, track, changes, get cursor() { return cursor } }
}
