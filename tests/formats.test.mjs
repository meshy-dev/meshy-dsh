// Model formats: which bytes the viewer takes for which format, the files an OBJ set names, and
// where those files are looked for. Then the viewer's own loading of OBJ (with its MTL) and STL.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  defaultZUp, extensionOf, MODEL_EXTENSIONS, mtlTextureRefs, objMaterialLibs, relatedPath, sniffModel,
} from '../src/client/formats.ts'

const text = (s) => new TextEncoder().encode(s)

function binaryStl(triangles) {
  const out = new Uint8Array(84 + 50 * triangles)
  out.set(text('solid but binary'), 0)
  new DataView(out.buffer).setUint32(80, triangles, true)
  const view = new DataView(out.buffer)
  for (let t = 0; t < triangles; t++) {
    const at = 84 + 50 * t
    const verts = [[0, 0, 0], [1, 0, 0], [0, 1, t + 1]]
    verts.forEach((v, i) => v.forEach((c, j) => view.setFloat32(at + 12 + i * 12 + j * 4, c, true)))
  }
  return out
}

const ASCII_STL = 'solid cube\n facet normal 0 0 1\n  outer loop\n   vertex 0 0 0\n   vertex 1 0 0\n   vertex 0 1 0\n  endloop\n endfacet\nendsolid cube\n'
const OBJ = '# exported\nmtllib model.mtl\no part\nv 0 0 0\nv 1 0 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 0 1\nusemtl skin\nf 1/1 2/2 3/3\n'

test('sniffModel: tells the formats apart by their bytes, not their names', () => {
  assert.equal(sniffModel(text('glTF\u0002\u0000\u0000\u0000')), 'glb')
  assert.equal(sniffModel(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0])), '3mf')
  assert.equal(sniffModel(text('Kaydara FBX Binary  \u0000')), 'fbx')
  assert.equal(sniffModel(text('; FBX 7.4.0 project file\n')), 'fbx')
  // A binary STL whose header starts with "solid" is still binary.
  assert.equal(sniffModel(binaryStl(2)), 'stl')
  assert.equal(sniffModel(text(ASCII_STL)), 'stl')
  assert.equal(sniffModel(text('\uFEFF' + OBJ)), 'obj')
  assert.equal(sniffModel(text('# Blender 4.4.0\n# www.blender.org\no geometry_0\nv 1 2 3\n')), 'obj')
  assert.equal(sniffModel(text('just some notes\n')), null)
  assert.equal(sniffModel(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null)
})

test('formats: extensions, conventions and OBJ set references', () => {
  assert.deepEqual(MODEL_EXTENSIONS, ['glb', '3mf', 'fbx', 'obj', 'stl'])
  assert.equal(extensionOf('meshy_output/a.b/Model.STL'), 'stl')
  assert.equal(extensionOf('meshy_output/noext'), '')
  assert.equal(defaultZUp('stl'), true)
  assert.equal(defaultZUp('3mf'), true)
  assert.equal(defaultZUp('obj'), false)
  assert.equal(defaultZUp('fbx'), false)

  assert.deepEqual(objMaterialLibs('mtllib model.mtl\nmtllib  my parts.mtl \nmtllib model.mtl\n'), ['model.mtl', 'my parts.mtl'])
  // Exactly as MTLLoader will request them: options dropped, the rest joined.
  const mtl = 'newmtl a\nKd 1 1 1\nmap_Kd texture_0_base_color.png\nmap_Bump -bm 0.5 normal map.png\nnorm -s 1 1 1 texture_0_normal.png\nmap_Pr rough.png\nMAP_KD texture_0_base_color.png\n'
  assert.deepEqual(mtlTextureRefs(mtl), ['texture_0_base_color.png', 'normal map.png', 'texture_0_normal.png'])

  assert.equal(relatedPath('meshy_output/fox/model.obj', 'model.mtl'), 'meshy_output/fox/model.mtl')
  assert.equal(relatedPath('meshy_output/fox/model.obj', './tex/a.png'), 'meshy_output/fox/tex/a.png')
  assert.equal(relatedPath('meshy_output/fox/model.obj', '../shared/a.png'), 'meshy_output/shared/a.png')
  assert.equal(relatedPath('meshy_output/fox/model.obj', 'tex\\a.png'), 'meshy_output/fox/tex/a.png')
  // Absolute references, and ones that climb out of the workspace, are looked for beside the model.
  assert.equal(relatedPath('meshy_output/fox/model.obj', 'C:\\Users\\me\\a.png'), 'meshy_output/fox/a.png')
  assert.equal(relatedPath('meshy_output/fox/model.obj', '/tmp/a.png'), 'meshy_output/fox/a.png')
  assert.equal(relatedPath('model.obj', '../../etc/a.png'), 'a.png')
})

test('loadModel: an OBJ takes its MTL through the reader and comes out PBR; STL and unknown bytes', async () => {
  const { loadModel } = await import('../src/client/models.ts')
  const asked = []
  const related = async (ref) => {
    asked.push(ref)
    return ref === 'model.mtl' ? text('newmtl skin\nKd 0.2 0.4 0.6\nNs 10\n') : null
  }
  const obj = await loadModel(text(OBJ), related)
  assert.equal(obj.format, 'obj')
  assert.deepEqual(asked, ['model.mtl'])
  let mesh
  obj.root.traverse((n) => { if (n.isMesh) mesh = n })
  assert.ok(mesh.material.isMeshStandardMaterial)
  assert.equal(mesh.material.name, 'skin')
  assert.equal(mesh.material.color.getHexString(), '336699')

  // Without a reader (or an MTL), the OBJ still opens.
  const bare = await loadModel(text(OBJ))
  assert.equal(bare.format, 'obj')

  for (const data of [text(ASCII_STL), binaryStl(3)]) {
    const stl = await loadModel(data)
    assert.equal(stl.format, 'stl')
    let m
    stl.root.traverse((n) => { if (n.isMesh) m = n })
    assert.ok(m.geometry.attributes.position.count >= 3)
  }

  await assert.rejects(loadModel(text('not a model')), /Unsupported model format/)
})

/**
 * A GLB of one triangle whose material's colour map is a picture embedded in the file (its bytes are not decoded here),
 * as a plain texture or through EXT_texture_webp.
 */
function glbWithPicture(picture, mimeType, { webp = false } = {}) {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
  const pad = (n) => (n + 3) & ~3
  const bin = new Uint8Array(pad(positions.byteLength) + pad(picture.byteLength))
  bin.set(new Uint8Array(positions.buffer), 0)
  bin.set(picture, pad(positions.byteLength))
  const json = text(JSON.stringify({
    asset: { version: '2.0' },
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.byteLength }, { buffer: 0, byteOffset: pad(positions.byteLength), byteLength: picture.byteLength }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
    images: [{ bufferView: 1, mimeType }],
    textures: [webp ? { extensions: { EXT_texture_webp: { source: 0 } } } : { source: 0 }],
    ...(webp ? { extensionsUsed: ['EXT_texture_webp'] } : {}),
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  }))
  const jsonChunk = new Uint8Array(pad(json.byteLength)).fill(0x20)
  jsonChunk.set(json)
  const out = new Uint8Array(12 + 8 + jsonChunk.byteLength + 8 + bin.byteLength)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, out.byteLength, true)
  view.setUint32(12, jsonChunk.byteLength, true)
  view.setUint32(16, 0x4e4f534a, true)
  out.set(jsonChunk, 20)
  view.setUint32(20 + jsonChunk.byteLength, bin.byteLength, true)
  view.setUint32(24 + jsonChunk.byteLength, 0x004e4942, true)
  out.set(bin, 28 + jsonChunk.byteLength)
  return out
}

test('loadModel: a GLB\'s embedded pictures are decoded from their bytes, never through an object URL', async () => {
  const { loadModel } = await import('../src/client/models.ts')
  // What a browser gives GLTFLoader: `self`, createImageBitmap (here a stand-in that records what it decodes).
  const decoded = []
  const urls = []
  const saved = { self: globalThis.self, createImageBitmap: globalThis.createImageBitmap, createObjectURL: URL.createObjectURL }
  globalThis.self = globalThis
  globalThis.createImageBitmap = async (blob, options) => {
    decoded.push({ type: blob.type, size: blob.size, options })
    return { width: 4, height: 4, close() {} }
  }
  URL.createObjectURL = (blob) => { urls.push(blob); return saved.createObjectURL(blob) }
  try {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5])
    const webpBytes = new Uint8Array([...text('RIFF'), 9, 0, 0, 0, ...text('WEBPVP8 ')])
    // A plain texture, and one through EXT_texture_webp (whose own plugin comes before any other).
    for (const [mimeType, picture, webp] of [['image/jpeg', jpeg, false], ['image/webp', webpBytes, true]]) {
      decoded.length = 0
      const model = await loadModel(glbWithPicture(picture, mimeType, { webp }))
      let mesh
      model.root.traverse((n) => { if (n.isMesh) mesh = n })
      const map = mesh.material.map
      assert.ok(map, `the ${mimeType} colour map is there`)
      assert.deepEqual([map.image.width, map.flipY], [4, false], 'the decoded picture, set up as GLTFLoader sets up its own')
      assert.equal(map.userData.mimeType, mimeType)
      // Typed from its first bytes, as the object URL's fetch typed it.
      assert.deepEqual(decoded, [{ type: mimeType, size: picture.byteLength, options: { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } }])
    }
    assert.equal(urls.length, 0, 'no object URL: Chrome would keep what is fetched from it in its main process')
  } finally {
    globalThis.self = saved.self
    globalThis.createImageBitmap = saved.createImageBitmap
    URL.createObjectURL = saved.createObjectURL
  }
})

test('loadModel: the GLBs a model\'s animations come in are read the same way, their pictures closed, and none plays once the viewer is gone', async () => {
  const { readFileSync } = await import('node:fs')
  const viewer = readFileSync(new URL('../src/client/viewer.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(viewer, /new GLTFLoader\(/, 'every GLB goes through models.ts gltfLoader()')
  assert.match(viewer, /const other = await gltfLoader\(\)\.parseAsync\(buf, ''\)/)
  assert.match(viewer, /for \(const picture of picturesOf\(other\.scene\)\) picture\.close\?\.\(\)/)
  // A clip read in after the viewer was disposed starts no playing (and so no drawing) on it.
  const clips = viewer.slice(viewer.indexOf('async addClips('))
  assert.ok(clips.indexOf('if (disposed) return []') < clips.indexOf('addClipList(other.animations'), 'checked before the clips are added')
  assert.ok(clips.indexOf('if (disposed) return []') > clips.indexOf('picturesOf(other.scene)'), 'and after the other model is read and let go')
  assert.match(viewer, /dispose\(\) \{\n\s+disposed = true/)
})

test('pictureType: JPEG, PNG, WebP and AVIF told from their first bytes; anything else left untyped', async () => {
  const { pictureType } = await import('../src/client/models.ts')
  const bytes = (...parts) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...text(p)] : [p])))
  assert.equal(pictureType(bytes(0xff, 0xd8, 0xff, 0xdb)), 'image/jpeg')
  assert.equal(pictureType(bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a)), 'image/png')
  assert.equal(pictureType(bytes('RIFF', 1, 2, 3, 4, 'WEBPVP8 ')), 'image/webp')
  assert.equal(pictureType(bytes(0, 0, 0, 0x20, 'ftypavif')), 'image/avif')
  assert.equal(pictureType(bytes(0, 0, 0, 0x20, 'ftypavis')), 'image/avif')
  assert.equal(pictureType(bytes('GIF89a')), '')
  assert.equal(pictureType(new Uint8Array(0)), '')
})
