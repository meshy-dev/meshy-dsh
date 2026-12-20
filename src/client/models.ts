// Turns model bytes into a three.js scene: GLB, FBX, OBJ (with its MTL and textures), STL and
// 3MF, told apart by their bytes. FBX and OBJ materials come out PBR like a GLB's. Part of the
// viewer chunk; kept apart from the rendering so it can be tested on its own.
import {
  Group, LoadingManager, Mesh, MeshStandardMaterial, Texture,
  type AnimationClip, type Material, type MeshBasicMaterial, type MeshPhongMaterial, type Object3D,
} from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { mtlTextureRefs, objMaterialLibs, sniffModel, type ModelFormat } from './formats.ts'
import { parseThreeMf } from './threemf.ts'

// Mid grey so the form reads against both the light and the dark stage.
export const CLAY = { color: 0xbdbdbd, roughness: 0.8, metalness: 0 }

/** Reads a file an OBJ or MTL names, relative to the model's own file; null when it cannot. */
export type RelatedReader = (ref: string) => Promise<Uint8Array | null>

/** Check GLB JSON chunk header for Draco compression before handing to GLTFLoader. */
export function assertNotDraco(data: Uint8Array): void {
  if (data.byteLength < 20) return
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  // glTF binary magic 'glTF' (0x46546C67)
  if (view.getUint32(0, true) !== 0x46546c67) return
  const chunkLen = view.getUint32(12, true)
  const chunkType = view.getUint32(16, true)
  // JSON chunk type 0x4E4F534A
  if (chunkType !== 0x4e4f534a || 20 + chunkLen > data.byteLength) return
  try {
    const text = new TextDecoder().decode(data.subarray(20, 20 + chunkLen))
    const json = JSON.parse(text) as { extensionsRequired?: unknown }
    if (Array.isArray(json.extensionsRequired) && json.extensionsRequired.includes('KHR_draco_mesh_compression')) {
      throw new Error('Draco-compressed GLB is not supported in this preview')
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('Draco')) throw err
  }
}

type LoadedModel = {
  format: ModelFormat
  root: Object3D
  animations: AnimationClip[]
  colored: boolean
  /** The loader has already turned a Z-up model Y-up (3MF does), so Z-up is its rest pose. */
  zUpBaked: boolean
}

/** What embeddedPictures uses of GLTFLoader's parser (GLTFParser in three/examples/jsm/loaders/GLTFLoader.js). */
type GltfParser = {
  textureLoader: {
    isImageBitmapLoader?: boolean
    load(url: string, onLoad: (bitmap: ImageBitmap) => void, onProgress?: unknown, onError?: (error: unknown) => void): void
  }
}

/** A picture's type from its first bytes (JPEG, PNG, WebP or AVIF), for the browser to decode it as; '' when unknown. */
export function pictureType(bytes: Uint8Array): string {
  const has = (at: number, text: string) => [...text].every((c, i) => bytes[at + i] === c.charCodeAt(0))
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes[0] === 0x89 && has(1, 'PNG')) return 'image/png'
  if (has(0, 'RIFF') && has(8, 'WEBP')) return 'image/webp'
  if (has(4, 'ftypavif') || has(4, 'ftypavis')) return 'image/avif'
  return ''
}

const textureOf = (bitmap: ImageBitmap) => {
  const texture = new Texture(bitmap)
  texture.needsUpdate = true
  return texture
}

/**
 * A GLTFLoader plugin that has a GLB's embedded pictures decoded from their bytes, as GLTFLoader's own
 * ImageBitmapLoader decodes them (createImageBitmap, no premultiplied alpha, no colour conversion), rather than through
 * an object URL it then fetches: Chrome keeps what is fetched from an object URL in its main process for as long as it
 * runs, so every GLB opened left its pictures' size there (65 MB for an 8K and two 4K JPEGs, measured). It swaps the
 * parser's picture loader, which every texture goes through (plain, WebP and AVIF alike); GLTFLoader still sets each
 * texture up (sampler, flip, name). Pictures named by URL are loaded as before, and where GLTFLoader decodes another way
 * (TextureLoader, on older Safari and Firefox) nothing changes.
 */
function embeddedPictures(parser: GltfParser) {
  const bitmaps = parser.textureLoader
  if (bitmaps.isImageBitmapLoader) {
    parser.textureLoader = {
      // GLTFLoader hands a picture's bytes, not a URL, to a loader marked so (the way it feeds KTX2Loader).
      isKTX2Loader: true,
      parse(bytes: ArrayBuffer, onLoad: (texture: Texture) => void, onError: (error: unknown) => void) {
        // Typed as the object URL's fetch typed it, so no browser has to tell the format itself.
        createImageBitmap(new Blob([bytes], { type: pictureType(new Uint8Array(bytes)) }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
          .then((bitmap) => onLoad(textureOf(bitmap)), onError)
      },
      load(url: string, onLoad: (texture: Texture) => void, onProgress: unknown, onError: (error: unknown) => void) {
        bitmaps.load(url, (bitmap) => onLoad(textureOf(bitmap)), onProgress, onError)
      },
    } as GltfParser['textureLoader']
  }
  return { name: 'meshy_embedded_pictures' }
}

/** The GLTFLoader every GLB is read with: the model, and the other GLBs a model's animations come in (viewer.ts addClips). */
export const gltfLoader = () => new GLTFLoader().register((parser) => embeddedPictures(parser as unknown as GltfParser))

const MAX_TEXTURES = 32
/** An image URL that fails at once, for texture files that could not be read. */
const MISSING = 'data:,'
const arrayBuffer = (data: Uint8Array) => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer

/** Wait for whatever `manager` started loading (textures), at most `ms`. */
function settled(manager: LoadingManager, started: () => boolean, ms = 20_000): Promise<void> {
  if (!started()) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    manager.onLoad = () => {
      clearTimeout(timer)
      resolve()
    }
  })
}

/** A manager that serves `urls` from blobs and fails every other URL without a request. */
function localManager(blobs: Map<string, string>): { manager: LoadingManager; started: () => boolean } {
  let any = false
  const manager = new LoadingManager()
  manager.onStart = () => { any = true }
  manager.setURLModifier((url) => (url.startsWith('blob:') || url.startsWith('data:') ? url : blobs.get(url) ?? MISSING))
  return { manager, started: () => any }
}

const TEXTURE_SLOTS = ['map', 'normalMap', 'bumpMap', 'emissiveMap', 'aoMap', 'alphaMap', 'roughnessMap', 'metalnessMap', 'specularMap', 'displacementMap', 'lightMap'] as const

/**
 * FBX and OBJ materials are Phong or Lambert; the viewer's lighting and channel views are PBR. A
 * like-for-like standard material keeps the colour, maps and transparency, and drops any texture
 * whose image never arrived (an external file next to an FBX, a missing MTL texture).
 */
function toStandard(mat: Material): Material {
  const record = mat as unknown as Record<string, Texture | null | undefined>
  for (const slot of TEXTURE_SLOTS) {
    const tex = record[slot]
    const image = tex?.image as { width?: number } | undefined
    if (tex && !(image && (image.width ?? 0) > 0)) {
      tex.dispose()
      record[slot] = null
    }
  }
  if ((mat as MeshStandardMaterial).isMeshStandardMaterial || (mat as MeshBasicMaterial).isMeshBasicMaterial) return mat
  const old = mat as MeshPhongMaterial
  const shininess = typeof old.shininess === 'number' ? old.shininess : 30
  const next = new MeshStandardMaterial({
    name: old.name,
    color: old.color,
    map: old.map ?? null,
    normalMap: old.normalMap ?? null,
    bumpMap: old.bumpMap ?? null,
    bumpScale: old.bumpScale ?? 1,
    emissive: old.emissive,
    emissiveMap: old.emissiveMap ?? null,
    aoMap: old.aoMap ?? null,
    alphaMap: old.alphaMap ?? null,
    transparent: old.transparent,
    opacity: old.opacity,
    alphaTest: old.alphaTest,
    side: old.side,
    vertexColors: old.vertexColors,
    flatShading: old.flatShading,
    roughness: Math.min(1, Math.max(0.2, Math.sqrt(2 / (shininess + 2)))),
    metalness: 0,
  })
  old.specularMap?.dispose()
  old.dispose()
  return next
}

function standardize(root: Object3D): void {
  root.traverse((node) => {
    const mesh = node as Mesh
    if (!mesh.isMesh) return
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(toStandard) : toStandard(mesh.material)
  })
}

/** Whether any mesh under `root` carries vertex colours. */
const hasVertexColors = (root: Object3D) => {
  let found = false
  root.traverse((node) => {
    if ((node as Mesh).isMesh && (node as Mesh).geometry?.attributes.color) found = true
  })
  return found
}

/** An OBJ with the MTL libraries and textures it names, read through `related`. */
async function loadObj(data: Uint8Array, related?: RelatedReader): Promise<Object3D> {
  const text = new TextDecoder().decode(data)
  const loader = new OBJLoader()
  const blobs = new Map<string, string>()
  const { manager, started } = localManager(blobs)
  try {
    const libs = related ? objMaterialLibs(text) : []
    const sources: string[] = []
    for (const lib of libs) {
      const bytes = await related!(lib).catch(() => null)
      if (bytes) sources.push(new TextDecoder().decode(bytes))
    }
    if (sources.length) {
      const mtl = sources.join('\n')
      for (const ref of mtlTextureRefs(mtl).slice(0, MAX_TEXTURES)) {
        const bytes = await related!(ref).catch(() => null)
        if (bytes) blobs.set(ref, URL.createObjectURL(new Blob([arrayBuffer(bytes)])))
      }
      const materials = new MTLLoader(manager).parse(mtl, '')
      materials.preload()
      loader.setMaterials(materials)
    }
    const root = loader.parse(text)
    await settled(manager, started)
    return root
  } finally {
    for (const url of blobs.values()) URL.revokeObjectURL(url)
  }
}

/** An FBX with the textures it embeds; external texture files are left out. */
async function loadFbx(data: Uint8Array): Promise<{ root: Object3D; animations: AnimationClip[] }> {
  const { manager, started } = localManager(new Map())
  const root = new FBXLoader(manager).parse(arrayBuffer(data), '')
  await settled(manager, started)
  return { root, animations: root.animations ?? [] }
}

function loadStl(data: Uint8Array): Object3D {
  const geometry = new STLLoader().parse(arrayBuffer(data))
  // Many exporters write zero normals; the facets themselves give the right ones.
  geometry.computeVertexNormals()
  const colored = Boolean(geometry.attributes.color)
  const material = new MeshStandardMaterial({ ...CLAY, vertexColors: colored })
  const root = new Group()
  root.add(new Mesh(geometry, material))
  return root
}

/** A model as the viewer takes it, by what its bytes are: GLB, FBX, OBJ (with its MTL), STL or 3MF. */
export async function loadModel(data: Uint8Array, related?: RelatedReader): Promise<LoadedModel> {
  const format = sniffModel(data)
  switch (format) {
    case '3mf': {
      const model = parseThreeMf(data)
      return { format, root: model.scene, animations: [], colored: model.colored, zUpBaked: true }
    }
    case 'glb': {
      assertNotDraco(data)
      const gltf = await gltfLoader().parseAsync(arrayBuffer(data), '')
      return { format, root: gltf.scene, animations: gltf.animations, colored: false, zUpBaked: false }
    }
    case 'fbx': {
      const { root, animations } = await loadFbx(data)
      standardize(root)
      return { format, root, animations, colored: hasVertexColors(root), zUpBaked: false }
    }
    case 'obj': {
      const root = await loadObj(data, related)
      standardize(root)
      return { format, root, animations: [], colored: hasVertexColors(root), zUpBaked: false }
    }
    case 'stl': {
      const root = loadStl(data)
      return { format, root, animations: [], colored: hasVertexColors(root), zUpBaked: false }
    }
    default:
      throw new Error('Unsupported model format')
  }
}
