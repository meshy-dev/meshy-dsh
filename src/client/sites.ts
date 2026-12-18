// Meshy's two sites, the one an account lives on: its website, its docs and its host as the UI writes it.
// Kept apart from common.tsx so the plain-TypeScript modules (and their tests) can read it.
export const SITES = {
  global: { web: 'https://www.meshy.ai', docs: 'https://docs.meshy.ai', host: 'meshy.ai' },
  cn: { web: 'https://meshy.cn', docs: 'https://docs.meshy.cn', host: 'meshy.cn' },
} as const
export type Site = keyof typeof SITES
