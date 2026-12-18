// Reads of the Meshy account that can land after a sign-in or sign-out made while they were under
// way: the Meshy page's status (the credits pill, the avatar and the balance kept for the next load)
// and its My assets list (studio-page.tsx). Kept apart from the page so it runs under node for the tests.

/**
 * What `read` gives, or undefined when the sign-in changed while it was read: that answer, or that
 * failure, is the previous account's (its balance, its assets), and is neither shown nor kept.
 * `revision` counts the sign-ins and sign-outs (common.tsx notifyAuthChanged).
 */
export async function readForSignIn<V>(revision: () => number, read: () => Promise<V>): Promise<V | undefined> {
  const signIn = revision()
  try {
    const value = await read()
    return revision() === signIn ? value : undefined
  } catch (err) {
    if (revision() !== signIn) return undefined
    throw err
  }
}
