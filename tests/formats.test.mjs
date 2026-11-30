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
