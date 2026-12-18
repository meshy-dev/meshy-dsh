// The one-line update notice above the Meshy page's bar (studio-page.tsx UpdateLine): when it shows, and a hidden version.

/** Where the version whose notice was closed is kept, in the page's local storage. */
export const UPDATE_HIDDEN_KEY = 'meshy.update.hidden'

type Store = Pick<Storage, 'getItem' | 'setItem'>

/** The newer version to tell of, unless that very version's notice was closed (a later one shows again); null for none. */
export function updateToShow(update: string | null | undefined, hidden: string | null): string | null {
  return update && update !== hidden ? update : null
}

/** The version whose notice was closed; null when none was, or when the storage cannot be read. */
export function readHiddenUpdate(store: Store | undefined): string | null {
  try {
    return store?.getItem(UPDATE_HIDDEN_KEY) ?? null
  } catch {
    return null
  }
}

/** Keep `version`'s notice closed; where the storage cannot be written, it is closed for this page only. */
export function hideUpdate(store: Store | undefined, version: string): void {
  try {
    store?.setItem(UPDATE_HIDDEN_KEY, version)
  } catch {
    // Closed until the page is opened again.
  }
}
