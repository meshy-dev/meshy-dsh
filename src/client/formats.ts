// Model formats the viewer opens, told apart by their bytes rather than their names, plus the
// pieces of an OBJ set (its MTL libraries and their texture maps) the viewer reads beside it.
// No three.js here, so it is cheap to import and to test.

export type ModelFormat = 'glb' | '3mf' | 'fbx' | 'obj' | 'stl'

/** File extensions the preview opens, in the order a task's saved files are preferred. */
export const MODEL_EXTENSIONS: readonly string[] = ['glb', '3mf', 'fbx', 'obj', 'stl']

/** GLB and 3MF can do every Studio step; the others only through the task that made them. */
export const STUDIO_EXTENSIONS: readonly string[] = ['glb', '3mf']

/** The lower-case extension of a path, without the dot. */
export function extensionOf(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? ''
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

const ascii = (data: Uint8Array, from: number, to: number): string => {
  let out = ''
  for (let i = from; i < Math.min(to, data.byteLength); i++) out += String.fromCharCode(data[i])
  return out
}

/** The start of a text file, without a byte-order mark or leading whitespace. */
function textHead(data: Uint8Array, length: number): string {
  return ascii(data, 0, length).replace(/^﻿|^\xEF\xBB\xBF/, '').trimStart()
}

/** Which model `data` holds, or null when it is none the viewer reads. */
export function sniffModel(data: Uint8Array): ModelFormat | null {
  if (data.byteLength >= 4 && ascii(data, 0, 4) === 'glTF') return 'glb'
  if (data.byteLength >= 4 && data[0] === 0x50 && data[1] === 0x4b && data[2] === 0x03 && data[3] === 0x04) return '3mf'
  if (ascii(data, 0, 18) === 'Kaydara FBX Binary') return 'fbx'
  // A binary STL is an 80-byte header, a triangle count and 50 bytes per triangle. Its header
  // may begin with "solid" too, so the size is checked before the ASCII form.
  if (data.byteLength >= 84) {
    const count = new DataView(data.buffer, data.byteOffset + 80, 4).getUint32(0, true)
    if (count > 0 && 84 + 50 * count === data.byteLength) return 'stl'
  }
  const head = textHead(data, 64 << 10)
  if (/^; FBX \d/.test(head)) return 'fbx'
  if (/^solid\b/i.test(head) && /\bfacet\b/.test(head)) return 'stl'
  if (/^(?:v|vt|vn|f|o|g|mtllib|usemtl)\s/m.test(head)) return 'obj'
  return null
}

/** The Z-up formats (3D printing's): STL and 3MF. The others are Y-up, FBX after its own conversion. */
export function defaultZUp(format: ModelFormat): boolean {
  return format === 'stl' || format === '3mf'
}

/** The `mtllib` files an OBJ names, in order, each once. */
export function objMaterialLibs(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/^[ \t]*mtllib[ \t]+(.+?)[ \t]*$/gm)) {
    const name = m[1]
    if (name && !out.includes(name)) out.push(name)
  }
  return out
}

/** The MTL statements three's MTLLoader turns into textures. */
const MAP_KEYS = new Set(['map_kd', 'map_ke', 'map_ks', 'norm', 'map_bump', 'bump', 'disp', 'map_d'])
/** Options MTLLoader drops before the file name, with how many values each takes. */
const MAP_OPTIONS: Record<string, number> = { '-bm': 1, '-s': 3, '-o': 3 }

/**
 * The texture files an MTL names, each once, spelled exactly as MTLLoader will request them: the
 * statement's value without its `-bm`, `-s` and `-o` options, the rest joined by single spaces.
 */
export function mtlTextureRefs(text: string): string[] {
  const out: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const space = line.indexOf(' ')
    if (space < 0 || !MAP_KEYS.has(line.slice(0, space).toLowerCase())) continue
    const items = line.slice(space).trim().split(/\s+/)
    for (const [option, values] of Object.entries(MAP_OPTIONS)) {
      const at = items.indexOf(option)
      if (at >= 0) items.splice(at, values + 1)
    }
    const name = items.join(' ').trim()
    if (name && !out.includes(name)) out.push(name)
  }
  return out
}

/**
 * The workspace path of a file an OBJ or MTL names, next to `base` (a workspace-relative file). A
 * reference that is absolute, or that climbs out of the workspace, is looked for by its name in
 * `base`'s folder instead, as model viewers usually do.
 */
export function relatedPath(base: string, ref: string): string {
  const dir = base.replace(/\\/g, '/').split('/').slice(0, -1)
  const clean = ref.replace(/\\/g, '/').trim()
  const name = clean.split('/').pop() ?? clean
  if (/^(?:[a-z]+:|\/)/i.test(clean)) return [...dir, name].join('/')
  const parts = [...dir]
  for (const part of clean.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (parts.length === 0) return [...dir, name].join('/')
      parts.pop()
    } else {
      parts.push(part)
    }
  }
  return parts.join('/')
}
