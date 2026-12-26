// Build two lightweight levels from the published garage models. No runtime
// simplification, image decoding or extra copies for different paint colours.
import { mkdir } from 'node:fs/promises'
import { Document, NodeIO, VertexLayout } from '@gltf-transform/core'
import { MeshoptSimplifier } from 'meshoptimizer'
import { Color } from 'three'

const sources = {
  fluence: 'renault_fluence',
  palio: 'palio',
  argo: 'fiat_argo',
  hb20: 'hyundai_hb20',
  golf: 'vw_golf',
  gol: 'vw_gol',
  creta: 'hyundai_creta',
  weekend: 'palio_weekend',
  cruze: 'chevrolet_cruze',
}

// Keep the garage paint material. Its vertex colours carry only the original shading.
// Opaque windows hide the cabin. Approximate textured details at racing scale.
const colors = {
  paint: 0xffffff,
  lens: 0xe2e8f4,
  glass: 0x17223b,
  tail: 0xff1231,
  tire: 0x191821,
  sidewall: 0x191821,
  wheel: 0x575360,
  rim: 0xc3c2ce,
  grille: 0x21202a,
  trim: 0x262531,
  lights: 0xbec4db,
  caliper: 0xab2834,
}
// Cars whose finish differs from the shared one.
const own = { fluence: { rim: 0x1d1c22 } }

function reduce(part, far, wheels) {
  const name = part.getMaterial().getName()
  const pos = part.getAttribute('POSITION').getArray()
  const normal = part.getAttribute('NORMAL').getArray()
  const indices = Uint32Array.from(part.getIndices().getArray())
  // Spend most of the triangles on the silhouette. Keep enough edges on
  // small panes and light lenses even when they start with very few faces.
  const limit = wheels ? 100 : name === 'paint' ? 3200 : name === 'glass' ? 500 : 370
  const ratio = name === 'paint' || name === 'glass' ? 0.42 : wheels ? 0.08 : 0.17
  const goal = Math.min(indices.length / 3, limit, Math.max(60, (indices.length / 3) * ratio))
  const [faces] = MeshoptSimplifier.simplifyWithAttributes(
    indices,
    pos,
    3,
    normal,
    3,
    [0.021, 0.021, 0.021],
    null,
    3 * Math.floor(goal * (far ? 0.22 : 1)),
    far ? 0.16 : 0.07,
    ['Permissive', 'Prune', 'RegularizeLight'],
  )
  return faces
}

function combine(doc, mesh, material, parts, far) {
  const tail = new Color(colors.tail).toArray()
  const palette = { ...colors, ...own[doc.getRoot().getDefaultScene().getName()] }
  const positions = [],
    normals = [],
    rgb = [],
    indices = []
  for (const [node, part] of parts) {
    const mat = part.getMaterial()
    const name = mat.getName()
    const color =
      palette[name] !== undefined ? new Color(palette[name]).toArray() : mat.getBaseColorFactor()
    const pos = part.getAttribute('POSITION').getArray()
    const normal = part.getAttribute('NORMAL').getArray()
    const ao = part.getAttribute('COLOR_0')?.getArray()
    const offset = far ? node.getTranslation() : [0, 0, 0]
    const faces = reduce(part, far, node.getName() !== 'body')
    const remap = new Map()
    for (const v of faces) {
      if (!remap.has(v)) {
        remap.set(v, positions.length / 3)
        // The Golf uses the same clear lens for headlights and taillights.
        const tint = name === 'lens' && pos[3 * v + 2] > 1.6 ? tail : color
        for (let k = 0; k < 3; k++) {
          positions.push(pos[3 * v + k] + offset[k])
          normals.push(normal[3 * v + k])
          rgb.push(Math.round(tint[k] * (ao?.[3 * v + k] ?? 255)))
        }
      }
      indices.push(remap.get(v))
    }
  }
  const attr = (data, type = 'VEC3') =>
    doc.createAccessor().setType(type).setArray(data).setBuffer(doc.getRoot().listBuffers()[0])
  mesh.addPrimitive(
    doc
      .createPrimitive()
      .setMaterial(material)
      .setAttribute('POSITION', attr(Float32Array.from(positions)))
      .setAttribute('NORMAL', attr(Float32Array.from(normals)))
      .setAttribute('COLOR_0', attr(Uint8Array.from(rgb)).setNormalized(true))
      .setIndices(attr(Uint16Array.from(indices), 'SCALAR')),
  )
  return indices.length / 3
}

const io = new NodeIO().setVertexLayout(VertexLayout.SEPARATE)
await MeshoptSimplifier.ready
await mkdir('public/models/rivals', { recursive: true })
for (const [id, file] of Object.entries(sources)) {
  const source = (await io.read('public/models/' + file + '.glb')).getRoot()
  const doc = new Document()
  const scene = doc.createScene(id)
  doc.getRoot().setDefaultScene(scene)
  doc.getRoot().getAsset().extras = {
    ...source.getAsset().extras,
    source: file + '.glb',
    adaptation:
      'Two simplified levels, opaque glass, vertex colours and original paint for street racing.',
  }
  doc.createBuffer()
  const original = source.listMaterials().find((m) => m.getName() === 'paint')
  const paint = doc
    .createMaterial('paint')
    .setBaseColorFactor(original.getBaseColorFactor())
    .setMetallicFactor(original.getMetallicFactor())
    .setRoughnessFactor(original.getRoughnessFactor())
    .setDoubleSided(original.getDoubleSided())
  const trim = doc.createMaterial('trim')
  const nodes = source.listNodes()
  function level(far) {
    const group = doc.createNode(far ? 'far' : 'near')
    scene.addChild(group)
    const body = doc.createMesh()
    group.setMesh(body)
    const painted = [],
      parts = []
    let count = 0
    for (const node of nodes) {
      const wheel = []
      for (const part of node.getMesh().listPrimitives()) {
        const name = part.getMaterial().getName()
        if (['interior', 'cloth', 'brakedisk', 'disc'].includes(name)) continue
        if (name === 'paint') painted.push([node, part])
        else if (!far && node.getName() !== 'body') wheel.push([node, part])
        else parts.push([node, part])
      }
      if (wheel.length) {
        const mesh = doc.createMesh()
        group.addChild(
          doc.createNode(node.getName()).setMesh(mesh).setTranslation(node.getTranslation()),
        )
        count += combine(doc, mesh, trim, wheel, false)
      }
    }
    return count + combine(doc, body, paint, painted, far) + combine(doc, body, trim, parts, far)
  }
  console.log(id, level(false), level(true), 'triangles (near, far)')
  await io.write('public/models/rivals/' + id + '.glb', doc)
}
