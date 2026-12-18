// When the Meshy page's welcome opens by itself, after the DrawAI plugin's (dsh-drawai 0.5.5
// useCreatorWelcome): once per announcement, only when the page is really on screen, and never
// over another dialog. Kept apart from the dialog so it runs under node for the tests.

/** The announcement shown. Change it only to tell everyone again; the plugin's version is not it. */
export const WELCOME_ID = 'welcome-1'

const STORE_KEY = 'meshy-dsh:announcements'

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

/** The announcements seen, in localStorage; in memory for this page when storage is off. */
export function createSeenStore(storage: () => Storage | null | undefined = () => globalThis.localStorage) {
  const memory = new Set<string>()
  const read = (): string[] => {
    try {
      const value = JSON.parse(storage()?.getItem(STORE_KEY) ?? 'null')
      if (Array.isArray(value)) return value.filter((id) => typeof id === 'string')
    } catch {
      // No storage, or not ours: what this page saw is still kept below.
    }
    return []
  }
  return {
    has: (id: string) => memory.has(id) || read().includes(id),
    add(id: string) {
      memory.add(id)
      try {
        const seen = read()
        if (!seen.includes(id)) storage()?.setItem(STORE_KEY, JSON.stringify([...seen, id]))
      } catch {
        // Kept in memory: it opens again on the next load, as DrawAI's does without storage.
      }
    },
  }
}

export type SeenStore = ReturnType<typeof createSeenStore>

/** A dialog of the host's or another plugin's is open: the welcome waits rather than stacking on it. */
export function otherDialogOpen(doc: Pick<Document, 'querySelector'>): boolean {
  return doc.querySelector('dialog[open], [aria-modal="true"]:not([aria-hidden="true"])') !== null
}

/** Whether to open the welcome now: not seen, the page laid out and its tab in front, no dialog open. */
export function shouldOffer({ id, seen, node, doc }: {
  id: string
  seen: SeenStore
  node: Pick<Element, 'isConnected' | 'getClientRects'> | null
  doc: Pick<Document, 'hidden' | 'querySelector'>
}): boolean {
  if (seen.has(id) || !node?.isConnected || !node.getClientRects().length || doc.hidden) return false
  return !otherDialogOpen(doc)
}
