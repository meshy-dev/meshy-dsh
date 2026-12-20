// Textures brought down to a size before they reach the GPU (viewer.ts mountViewer's textureLimit): the Showcase's
// models carry 8K and 4K maps, each several hundred MB once decoded and uploaded, more than a preview needs.

/** A decoded picture as a texture holds it: an ImageBitmap (closed to let it go), or an image or canvas. */
export type Picture = { readonly width: number; readonly height: number; close?(): void }

type Source = { data: unknown; needsUpdate?: boolean }
type Node = { material?: unknown }
type Root = { traverse(visit: (node: Node) => void): void }

/** The size that fits within `max` on both sides at the same proportions; null when it fits already. */
export function cappedSize(width: number, height: number, max: number): [number, number] | null {
  if (width <= max && height <= max) return null
  const scale = max / Math.max(width, height)
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))]
}

const isPicture = (value: unknown): value is Picture =>
  typeof value === 'object' && value !== null && typeof (value as Picture).width === 'number' && typeof (value as Picture).height === 'number'

/**
 * A smaller copy of `picture`, decoded as GLTFLoader decodes its own (no premultiplied alpha, no colour conversion);
 * rejects where this browser has no createImageBitmap or refuses to resize. One that ignores the size would hand back a
 * full-size copy instead, drawn as the original would be.
 */
const shrink = async (picture: Picture, width: number, height: number): Promise<Picture> =>
  createImageBitmap(picture as ImageBitmapSource, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })

/** The picture sources of `root`'s material textures, each once (textures can share one). */
const sourcesOf = (root: Root): Set<Source> => {
  const sources = new Set<Source>()
  root.traverse((node) => {
    for (const material of [node.material].flat()) {
      if (!material || typeof material !== 'object') continue
      for (const value of Object.values(material)) {
        const texture = value as { isTexture?: boolean; source?: Source } | null
        if (texture && typeof texture === 'object' && texture.isTexture && texture.source) sources.add(texture.source)
      }
    }
  })
  return sources
}

/** The pictures `root`'s textures hold now, each once: for the viewer to close when the model goes. */
export function picturesOf(root: Root): Picture[] {
  return [...sourcesOf(root)].map((source) => source.data).filter(isPicture)
}

/**
 * Brings each texture of `root` larger than `max` on a side down to fit, keeping its proportions, before anything is
 * drawn; the full-size picture is closed at once. Textures sharing a picture share the smaller one. A picture this
 * browser cannot bring down (`resize` rejects) is drawn full size, as before. Returns every
 * picture its textures hold now, for the viewer to close when it goes: an ImageBitmap stays in memory until closed.
 */
export async function capTextures(root: Root, max: number, resize = shrink): Promise<Picture[]> {
  const kept: Picture[] = []
  for (const source of sourcesOf(root)) {
    const picture = source.data
    if (!isPicture(picture)) continue
    const size = cappedSize(picture.width, picture.height, max)
    const smaller = size ? await resize(picture, size[0], size[1]).catch(() => null) : null
    if (!smaller) {
      kept.push(picture)
      continue
    }
    picture.close?.()
    source.data = smaller
    source.needsUpdate = true
    kept.push(smaller)
  }
  return kept
}
