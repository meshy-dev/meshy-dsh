// Meshy's two sites, the one an account lives on: its website, its docs and its host as the UI writes it.
// Kept apart from common.tsx so the plain-TypeScript modules (and their tests) can read it.
export const SITES = {
  global: { web: 'https://www.meshy.ai', docs: 'https://docs.meshy.ai', host: 'meshy.ai' },
  cn: { web: 'https://meshy.cn', docs: 'https://docs.meshy.cn', host: 'meshy.cn' },
} as const
export type Site = keyof typeof SITES

/** What every link from DeepSeek Harness to a Meshy site carries, so Meshy can tell its visits and subscriptions apart. */
export const UTM_SOURCE = 'dsh'

/** meshy.ai, meshy.cn or one of their subdomains (www, docs, the sign-in page's). */
export function isMeshyHost(host: string): boolean {
  return ['meshy.ai', 'meshy.cn'].some((domain) => host === domain || host.endsWith(`.${domain}`))
}

/**
 * A link out to a Meshy site, with `utm_source=dsh` added to what it already asks for (a sign-in
 * link keeps its code). Any other link, or one that does not parse, is returned as it is.
 */
export function tagged(url: string): string {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return url
  }
  if (!/^https?:$/.test(parsed.protocol) || !isMeshyHost(parsed.hostname)) return url
  parsed.searchParams.set('utm_source', UTM_SOURCE)
  return parsed.toString()
}

/** A page of the account's own Meshy website (meshy.ai or meshy.cn), tagged: `siteUrl('cn', '/pricing')`. */
export function siteUrl(site: Site, path = ''): string {
  return tagged(SITES[site].web + path)
}

/** Open the owner's task, even when the model hasn't been published. */
export function modelPreviewUrl(site: Site, taskId: string): string {
  return siteUrl(site, `/workspace?select_task=${encodeURIComponent(taskId)}`)
}
