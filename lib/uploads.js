// The composer handoff's host route: an image the user picks from a Meshy entry (the Studio's New
// menu, the /meshy command, the Meshy page), or a video picked in the Studio to take a character's
// motion from, is saved as picked under `meshy_input/` in the chat's workspace, so the message the
// composer gets can name it and the agent can hand that path to the Meshy CLI. The entry says which
// it asked for, and only that is taken: a picture renamed .mp4 is no video. Nothing is generated or
// sent anywhere here.
import { access, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Where picked images and videos are kept in the workspace. */
export const UPLOAD_DIR = 'meshy_input'
/** The largest image saved. */
export const MAX_INPUT = 20 << 20
/** The largest video saved: the most Meshy's video to motion takes (200,000,000 bytes). */
export const MAX_VIDEO = 200_000_000

const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

/** The image type the bytes call for: `png`, `jpg` or `webp`, else null. */
export function sniffImage(bytes) {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png'
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  if (bytes.length > 12 && bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp'
  return null
}

/** File type brands of still images (HEIF, AVIF) in the box layout MP4 and QuickTime use. */
const IMAGE_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1', 'avif', 'avis'])
/** The atoms a QuickTime movie written without a file type box can start with. */
const MOV_ATOMS = new Set(['moov', 'mdat', 'wide', 'free', 'skip'])

/** The video type the bytes call for: `mp4`, `mov` or `avi` (what video to motion takes), else null. */
export function sniffVideo(bytes) {
  const at = (from, to) => bytes.subarray(from, to).toString('latin1')
  if (bytes.length > 12 && at(4, 8) === 'ftyp') {
    const brand = at(8, 12)
    if (IMAGE_BRANDS.has(brand)) return null
    return brand === 'qt  ' ? 'mov' : 'mp4'
  }
  if (bytes.length > 8 && MOV_ATOMS.has(at(4, 8))) return 'mov'
  if (bytes.length > 12 && at(0, 4) === 'RIFF' && at(8, 12) === 'AVI ') return 'avi'
  return null
}

/** A file name stem from the picked file's name: ASCII letters, digits, `-` and `_`, else `fallback`. */
export function uploadStem(name, fallback = 'image') {
  const stem = String(name ?? '').split(/[\\/]/).pop().replace(/\.[^.]*$/, '').normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  return stem || fallback
}

const exists = (path) => access(path).then(() => true, () => false)
const refuse = (message, statusCode) => Object.assign(new Error(message), { statusCode })

/**
 * What each kind of input takes: how its type is told from its bytes, the largest one saved (an
 * image 20 MB, a video the 200 MB video to motion takes), and the words its refusals use.
 */
const KINDS = {
  image: { sniff: sniffImage, max: MAX_INPUT, noun: 'image', size: `${MAX_INPUT >> 20} MB`, types: 'a PNG, JPEG or WebP image' },
  video: { sniff: sniffVideo, max: MAX_VIDEO, noun: 'video', size: `${MAX_VIDEO / 1e6} MB`, types: 'an MP4, MOV or AVI video' },
}
/** A kind's rules, or null for a name that is not one (`toString` and the like included). */
const kindRules = (kind) => Object.hasOwn(KINDS, kind) ? KINDS[kind] : null

/**
 * Save one image (`kind` image, the default) or video (`kind` video) under `meshy_input/`, never
 * over an existing file; resolves to its workspace path. A file of the other kind is refused.
 */
export async function saveInput(workspace, bytes, name, kind = 'image') {
  const k = kindRules(kind)
  if (!k) throw refuse('kind must be image or video', 400)
  const ext = k.sniff(bytes)
  if (!ext) throw refuse(`the file is not ${k.types}`, 400)
  if (bytes.length > k.max) throw refuse(`the ${k.noun} is over ${k.size}`, 413)
  const dir = join(workspace, UPLOAD_DIR)
  await mkdir(dir, { recursive: true })
  const stem = uploadStem(name, k.noun)
  for (let i = 1; i < 1000; i++) {
    const file = `${i === 1 ? stem : `${stem}-${i}`}.${ext}`
    if (await exists(join(dir, file))) continue
    try {
      await writeFile(join(dir, file), bytes, { flag: 'wx', mode: 0o644 })
    } catch (err) {
      if (err?.code === 'EEXIST') continue
      throw err
    }
    return `${UPLOAD_DIR}/${file}`
  }
  throw new Error('too many files with this name')
}

/**
 * `POST /api/meshy.input?session=<id>&name=<file name>&kind=<image|video>` with the file's bytes as
 * the body. Without `kind` it takes an image, as it did before videos. `workspaceOf` resolves a
 * session id to its workspace (null when unknown).
 */
export function createInputRoute({ workspaceOf }) {
  return async function handleInput(request) {
    const url = new URL(request.url)
    const sessionId = url.searchParams.get('session') ?? ''
    if (!sessionId) return json({ error: 'session is required' }, 400)
    const kind = url.searchParams.get('kind') ?? 'image'
    const k = kindRules(kind)
    if (!k) return json({ error: 'kind must be image or video' }, 400)
    const declared = Number(request.headers.get('content-length') ?? 0)
    if (declared > k.max) return json({ error: `the ${k.noun} is over ${k.size}` }, 413)
    const workspace = await workspaceOf(sessionId)
    if (!workspace) return json({ error: 'session workspace not found' }, 404)
    let bytes
    try {
      bytes = Buffer.from(await request.arrayBuffer())
    } catch {
      return json({ error: `could not read the ${k.noun}` }, 400)
    }
    if (bytes.length === 0) return json({ error: `${kind === 'video' ? 'a video' : 'an image'} is required` }, 400)
    if (bytes.length > k.max) return json({ error: `the ${k.noun} is over ${k.size}` }, 413)
    try {
      return json({ file: await saveInput(workspace, bytes, url.searchParams.get('name'), kind) })
    } catch (err) {
      return json({ error: String(err?.message ?? err) }, err?.statusCode ?? 500)
    }
  }
}
