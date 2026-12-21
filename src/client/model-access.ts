// Whether a task's model shows in the page, by the account's plan (`/api/meshy.access`): a model
// Meshy sent without links downloads through the host only on a plan whose downloads are not
// counted. On any other, its stage sends the user to the website in words that fit the plan
// (stage.tsx ViewerWithheld). Kept apart from the stages so it runs under node for the tests.

/** The plan as the host reads it; null where it does not know (an API key, an older server). */
export type Plan = { plan: string | null; unmetered: boolean | null }
export const UNKNOWN_PLAN: Plan = { plan: null, unmetered: null }

/** The plan in a host answer: `/api/meshy.access`, an `access=1` recheck, a `links_withheld` 403. */
export function planFrom(data: unknown): Plan {
  const d = data as { plan?: unknown; unmetered?: unknown } | null | undefined
  return {
    plan: typeof d?.plan === 'string' && d.plan ? d.plan : null,
    unmetered: typeof d?.unmetered === 'boolean' ? d.unmetered : null,
  }
}

/**
 * `open`: it has links, or the plan downloads it uncounted. `restricted`: it goes to the website.
 * `pending`: the plan is still being read, and nothing is said about it yet.
 */
export type ModelAccess = 'open' | 'pending' | 'restricted'

export function modelAccess(withheld: boolean | null | undefined, plan: Plan | undefined): ModelAccess {
  if (!withheld) return 'open'
  if (!plan) return 'pending'
  return plan.unmetered === true ? 'open' : 'restricted'
}

/**
 * What a restricted model's stage tells: the plan by name only for Free and Starter, a plan that
 * counts downloads in general words, and nothing about a plan when it is not known.
 */
export type WithheldCase = 'free' | 'starter' | 'other' | 'unknown'

export function withheldCase(plan: Plan): WithheldCase {
  if (plan.unmetered !== false) return 'unknown'
  return plan.plan === 'free' || plan.plan === 'starter' ? plan.plan : 'other'
}
