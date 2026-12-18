// The left-sidebar Meshy page's use cases, after the ChatGPT app's home (meshy-webapp
// features/chatgpt-app/components/studio/home) without its prompt box: the same pictures and
// requests, game assets first and 3D printing last. The pictures are the ones that app publishes on Meshy's CDN; meshy.cn
// serves the same files, for a China-site user whose network cannot reach meshy.ai. A use case
// opens a new session with its request in the composer, where the agent runs it once it is sent.
import type { Site } from './common.tsx'
import { mention } from './workbench.ts'

const CDN: Record<Site, string> = { global: 'https://cdn.meshy.ai', cn: 'https://cdn.meshy.cn' }

export function mediaUrl(site: Site, name: string): string {
  return `${CDN[site]}/webapp-build-assets/chatgpt-app/media/${name}.webp`
}

/** The "What can I make?" video the ChatGPT app plays (its WHAT_CAN_I_MAKE_VIDEO), on the same CDN. */
export function introVideoUrl(site: Site): string {
  return `${CDN[site]}/open-platform/chatgpt/20260924_meshy_intro.mp4`
}

/** `text` opens a session with the request, `photo` asks for photos first and names them in it. */
export type UseCaseAction = 'text' | 'photo'

export type PresetCategory = 'gameDev' | 'interior' | 'figurines' | 'productDesign' | 'printing'
export type PresetFilter = PresetCategory | 'all'
export const PRESET_FILTERS: readonly PresetFilter[] = ['all', 'gameDev', 'interior', 'figurines', 'productDesign', 'printing']

type Preset = {
  id: string
  category: PresetCategory
  action: UseCaseAction
  cover: string
  /** Shown under "All". */
  featured?: boolean
  /** A portrait render, shown whole rather than cropped. */
  fit?: 'contain'
}

export const PRESETS = [
  { id: 'gameLowPoly', category: 'gameDev', action: 'text', cover: 'home-preset-low-poly-tree-aa84d8f2a929e52e', featured: true, fit: 'contain' },
  { id: 'gameCharacter', category: 'gameDev', action: 'text', cover: 'home-capability-animate-1-110f7030c2915aa1', featured: true },
  { id: 'gameProps', category: 'gameDev', action: 'text', cover: 'home-batch-models-cover-188be3680695da1f', featured: true },
  { id: 'gameArmor', category: 'gameDev', action: 'text', cover: 'model_1-7acd109c42027a4a', featured: true },
  { id: 'gameWeapon', category: 'gameDev', action: 'text', cover: 'home-preset-greatsword-f6fa25cac5c138b2', fit: 'contain' },
  { id: 'interiorChair', category: 'interior', action: 'text', cover: 'hero-chair-ar-4ce446979b388f21', featured: true },
  { id: 'furniture', category: 'interior', action: 'text', cover: 'home-furniture-cover-57206ddf8724c218' },
  { id: 'interiorVase', category: 'interior', action: 'text', cover: 'vase-4k-f9ec5057aaec015f' },
  { id: 'chibiFigure', category: 'figurines', action: 'text', cover: 'shop-card-chibi-figure-aa6bf0dff2b004ab', featured: true },
  { id: 'petKeychain', category: 'figurines', action: 'text', cover: 'shiba-600b7492c02cd5d9' },
  { id: 'photoFigurine', category: 'figurines', action: 'photo', cover: 'figure-hero-person-alpaca-b04a9390a0957194' },
  { id: 'customKeycap', category: 'figurines', action: 'text', cover: 'showcase-f9d2d8deaf9b358f' },
  { id: 'productBottle', category: 'productDesign', action: 'text', cover: 'home-preset-glass-bottle-0b6bc9bf22474c2d', featured: true, fit: 'contain' },
  { id: 'productMug', category: 'productDesign', action: 'text', cover: 'multiview-mug-still-0103049bc7b17b3e', featured: true, fit: 'contain' },
  { id: 'productCan', category: 'productDesign', action: 'text', cover: 'home-preset-soda-can-5a1b3a44af7a30b6', fit: 'contain' },
  { id: 'productSpeaker', category: 'productDesign', action: 'text', cover: 'home-preset-speaker-91fd5386a3fd2e6b', fit: 'contain' },
  { id: 'printRobot', category: 'printing', action: 'text', cover: 'feature-cover-3d-printing-e5a095d59cd691b9', featured: true },
  { id: 'printPet', category: 'printing', action: 'photo', cover: 'product-card-figure-pet-a10d1f20e3a59934' },
  { id: 'printCouple', category: 'printing', action: 'photo', cover: 'figure-hero-wedding-12f1127476187864' },
  { id: 'catLamp', category: 'printing', action: 'text', cover: 'lamp_header_1-3340552d870fb8a2' },
] as const satisfies readonly Preset[]

export type PresetId = (typeof PRESETS)[number]['id']

/** "All" shows the featured examples; a trade shows every one of its own. */
export function filterPresets<P extends { category: PresetCategory; featured?: boolean }>(presets: readonly P[], filter: PresetFilter): P[] {
  return filter === 'all' ? presets.filter((p) => p.featured) : presets.filter((p) => p.category === filter)
}

/**
 * The cards under the heading, the ChatGPT app's: "What can I make?" plays its video, a photo one
 * asks for photos, the rest open a session with their request (two of them a preset's).
 */
export const SUGGESTIONS = [
  { id: 'whatCanIMake', cover: 'home-batch-models-cover-188be3680695da1f' },
  { id: 'lowPoly', cover: 'home-preset-low-poly-tree-aa84d8f2a929e52e' },
  { id: 'rigAnimate', cover: 'home-capability-animate-1-110f7030c2915aa1' },
  { id: 'photoTo3d', cover: 'home-image-to-3d-cover-bbcf90d8860850ea' },
  { id: 'textTo3d', cover: 'quick-start-1-2ac610b3c47ef9d3' },
] as const satisfies readonly { id: string; cover: string }[]
export type SuggestionId = (typeof SUGGESTIONS)[number]['id']

/** What a new Meshy account starts with, for the credits tip (the ChatGPT app's NEW_ACCOUNT_*). */
export const NEW_ACCOUNT_CREDITS = 100
export const NEW_ACCOUNT_MODELS = 5

/** The picture behind "Meet Meshy 3D". */
export const BANNER_ART = 'quick-start-3-9c837f19517233ee'

/** How a work was made, shown as tags. */
export type WorkTag = 'meshy7' | 'nativeTexture' | 'blender' | 'unreal' | 'bake4k' | 'threejs'

type Work = {
  id: string
  tags: readonly WorkTag[]
  /**
   * The finished still, shown at 4:3 (cropped to fill): a path on Meshy's CDN or a full https URL.
   * Square and tall works are published already framed at 4:3 on their own backdrop, so no crop cuts them.
   * Empty until it is published; the card keeps a box of the same size meanwhile.
   */
  image: string
  /** The light turntable, played over the still while the pointer is on the card and behind its preview while that loads: same form, empty when none. */
  video: string
  /**
   * The turntable in high quality, framed as the light one, for a work without a model: its preview plays it in the
   * browser's own player, as DrawAI shows its films. Empty for a work with a model, whose preview ends on the model.
   */
  film: string
  /**
   * Width over height of its picture, which its still, turntables and model all share: its preview's frame takes
   * this shape, so nothing is boxed in and nothing moves when one gives way to the next.
   */
  aspect: number
  /**
   * Whether its preview shows the model, to turn by dragging. The page asks the host for it by the
   * work's id (`api/meshy.model?work=`), and the host keeps which works have one (lib/tasks.js WORK_MODELS).
   */
  model: boolean
}

const WORK_DIR = 'meshy-connectors/dsh/works'

/** The Showcase tab: the best work made with Meshy (GROW-9505), to show what it can do. Characters, then props and scenes. */
export const WORKS = [
  { id: 'mouseRanger', tags: ['meshy7'], image: `${WORK_DIR}/mouse-ranger/cover.webp`, video: `${WORK_DIR}/mouse-ranger/demo.mp4`, film: '', aspect: 4 / 3, model: true },
  { id: 'iceQueen', tags: ['blender'], image: `${WORK_DIR}/ice-queen/cover.webp`, video: `${WORK_DIR}/ice-queen/demo.mp4`, film: `${WORK_DIR}/ice-queen/demo-hd.mp4`, aspect: 4 / 3, model: false },
  { id: 'ladyM', tags: ['blender'], image: `${WORK_DIR}/lady-m/cover.webp`, video: `${WORK_DIR}/lady-m/demo.mp4`, film: `${WORK_DIR}/lady-m/demo-hd.mp4`, aspect: 16 / 9, model: false },
  { id: 'girlKnight', tags: ['nativeTexture', 'bake4k'], image: `${WORK_DIR}/girl-knight/cover.webp`, video: `${WORK_DIR}/girl-knight/demo.mp4`, film: '', aspect: 4 / 3, model: true },
  { id: 'goblinKid', tags: ['blender'], image: `${WORK_DIR}/goblin-kid/cover.webp`, video: `${WORK_DIR}/goblin-kid/demo.mp4`, film: `${WORK_DIR}/goblin-kid/demo-hd.mp4`, aspect: 4 / 3, model: false },
  { id: 'poetMerman', tags: ['bake4k'], image: `${WORK_DIR}/poet-merman/cover.webp`, video: `${WORK_DIR}/poet-merman/demo.mp4`, film: '', aspect: 4 / 3, model: true },
  { id: 'oldKnight', tags: ['bake4k'], image: `${WORK_DIR}/old-knight/cover.webp`, video: `${WORK_DIR}/old-knight/demo.mp4`, film: '', aspect: 4 / 3, model: true },
  { id: 'oldWoman', tags: ['meshy7'], image: `${WORK_DIR}/old-woman/cover.webp`, video: `${WORK_DIR}/old-woman/demo.mp4`, film: '', aspect: 4 / 3, model: true },
  { id: 'gildedOwl', tags: ['meshy7'], image: `${WORK_DIR}/gilded-owl/cover.webp`, video: `${WORK_DIR}/gilded-owl/demo.mp4`, film: '', aspect: 4 / 3, model: true },
  { id: 'jadeDisc', tags: ['meshy7'], image: `${WORK_DIR}/jade-disc/cover.webp`, video: `${WORK_DIR}/jade-disc/demo.mp4`, film: '', aspect: 4 / 3, model: true },
  { id: 'detectiveRoom', tags: ['unreal'], image: `${WORK_DIR}/detective-room/cover.webp`, video: `${WORK_DIR}/detective-room/demo.mp4`, film: `${WORK_DIR}/detective-room/demo-hd.mp4`, aspect: 3 / 2, model: false },
  { id: 'zenCorner', tags: ['threejs'], image: `${WORK_DIR}/zen-corner/cover.webp`, video: `${WORK_DIR}/zen-corner/demo.mp4`, film: `${WORK_DIR}/zen-corner/demo-hd.mp4`, aspect: 16 / 9, model: false },
] as const satisfies readonly Work[]

export type WorkId = (typeof WORKS)[number]['id']

/** A work's still or turntable: a CDN path on the user's site, or a full URL as it is; null when empty. */
export function workMediaUrl(site: Site, value: string): string | null {
  const v = value.trim()
  if (!v) return null
  return /^https:\/\//.test(v) ? v : `${CDN[site]}/${v.replace(/^\/+/, '')}`
}

/**
 * A use case's opening, naming Meshy: the page has no prompt box of its own, so the request goes to
 * a new session's agent, which would otherwise pick its own tool. Photos come first, as mentions.
 */
function opening(action: UseCaseAction, files: readonly string[], locale: 'en' | 'zh'): string {
  const zh = locale === 'zh'
  if (action === 'text') return zh ? '用 Meshy 生成一个 3D 模型：' : 'Use Meshy to make a 3D model of '
  const lead = files.length > 0 ? `${files.map(mention).join(' ')} ` : ''
  return lead + (files.length > 1
    ? (zh ? '用 Meshy 把这几张图片生成 3D 模型，它们是同一个物体的不同角度。' : 'Use Meshy to make a 3D model from these images. They show the same object from different angles.')
    : (zh ? '用 Meshy 把这张图片生成 3D 模型。' : 'Use Meshy to make a 3D model from this image.'))
}

/** A use case's request: its opening, then the example's own words. */
export function useCaseRequest(action: UseCaseAction, prompt: string, files: readonly string[], locale: 'en' | 'zh'): string {
  const words = prompt.trim()
  if (action === 'photo') return [opening('photo', files, locale), words].filter(Boolean).join(locale === 'zh' ? '' : ' ')
  // "Use Meshy to make a 3D model of " runs into the description, which starts a sentence of its own.
  return opening('text', [], locale) + (locale === 'zh' ? words : words.charAt(0).toLowerCase() + words.slice(1))
}

