// Offline conversion only. Group names and material assignments belong to palio.skp.
import { bakeOcclusion } from './occlusion.mjs'
import { SkpFile, worldPositions } from 'openskp'
import { Document, NodeIO, VertexLayout } from '@gltf-transform/core'
import * as T from 'three'
import {
  mergeGeometries,
  mergeVertices,
  toCreasedNormals,
} from 'three/addons/utils/BufferGeometryUtils.js'
import { TGALoader } from 'three/addons/loaders/TGALoader.js'
import { PNG } from 'pngjs'
import { mkdir } from 'node:fs/promises'

const source = SkpFile.open('palio.skp').buildScene({
  frontSideOnly: true,
  originalTextures: true,
  includeCurveSets: false,
})
const [cx, , cz] = source.bounds.center
const doc = new Document()
const buffer = doc.createBuffer()
const scene = doc.createScene('Palio Fire')
doc.getRoot().setDefaultScene(scene)
const tga = source.textures.find((t) => t.mimeType === 'image/x-tga')
const { width, height, data } = new TGALoader().parse(tga.data.slice().buffer)
const wheelTexture = doc
  .createTexture('wheel0')
  .setImage(PNG.sync.write({ width, height, data: Buffer.from(data) }))
  .setMimeType('image/png')

const materials = new Map()
function material(name, color, metal = 0, rough = 0.62, alpha = 1) {
  const rgb = new T.Color(color).toArray()
  const mat = doc
    .createMaterial(name)
    .setBaseColorFactor([...rgb, alpha])
    .setMetallicFactor(metal)
    .setRoughnessFactor(rough)
    .setDoubleSided(true)
  if (alpha < 1) mat.setAlphaMode('BLEND')
  materials.set(name, mat)
  return mat
}
material('paint', 0xb9bdc3, 0.4, 0.23)
material('rubber', 0x16141a, 0, 0.91)
material('trim', 0x1f1e26)
material('interior', 0x403e47)
material('cloth', 0x746f6d)
material('chrome', 0xe1e3ea, 0.62, 0.28)
material('rim', 0xd9dbe1, 0.48, 0.25)
material('wheel', 0xffffff, 0.2, 0.46).setBaseColorTexture(wheelTexture).setAlphaMode('MASK')
material('badge', 0x990c21, 0.35, 0.22)
material('glass', 0x0b1126, 0.38, 0.13, 0.72)
material('lens', 0x505978, 0.3, 0.12, 0.31)
material('tail', 0x98040c, 0.27, 0.18, 0.87).setEmissiveFactor([0.24, 0.001, 0.003])
material('reflector', 0xf12716, 0.12, 0.22).setEmissiveFactor([0.46, 0.005, 0.002])
material('reverse', 0x878993, 0.45, 0.21, 0.78)
material('headlight', 0xe1ebff, 0.26, 0.13).setEmissiveFactor([0.3, 0.32, 0.36])
material('housing', 0x353545, 0.35, 0.26)

function finish(group, name) {
  if (group.includes('Agrupar#33')) return name === '[Color A07]' ? 'badge' : 'chrome'
  if (group.includes('Agrupar#21')) {
    if (name === 'Material#10') return 'lens'
    if (name === '[Color B01]') return 'chrome'
    if (name === 'Material#17') return 'headlight'
    return 'housing'
  }
  if (group.includes('Agrupar#14')) {
    if (name === 'Material#27') return 'tail'
    if (name === '[Color A05]') return 'reflector'
    if (name === '[Translucent Glass Dark Green]' || name === '[Color M00]') return 'reverse'
  }
  if (name === '[Translucent Glass Gray]') return 'glass'
  if (name === 'Material#26') return 'lens'
  if (name === 'Material#17') return 'headlight'
  if (name === '[Color A06]') return 'reflector'
  if (name === 'w1') return 'wheel'
  if (name === 'w2' || !name) return 'rim'
  if (name === 'tire1') return 'rubber'
  if (name === '[0037_SandyBrown]') return 'cloth'
  if (group.startsWith('painel') || group === 'bancos' || group === 'int2') return 'interior'
  if (group === 'chassis#1' || group === 'motor') return 'trim'
  if (name === 'Material#2') return 'paint'
  if (name === '[0131_Silver]') return 'chrome'
  return 'trim'
}
const groups = new Map()
for (const p of source.glbPrimitives) {
  const part = p.geomName.split('__Agrupar#36__')[1].split('_Layer')[0]
  const key = finish(part, source.gltfMaterials[p.materialIndex].name)
  const pos = Float32Array.from(worldPositions(p))
  // Rotate from the source's +Z heading to the game's -Z and centre on the road.
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] = cx - pos[i]
    pos[i + 2] = cz - pos[i + 2]
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(pos, 3))
  geo.setIndex(new T.BufferAttribute(p.indices, 1))
  if (key === 'wheel') geo.setAttribute('uv', new T.BufferAttribute(p.uvs, 2))
  let parent = 'body'
  if (part.endsWith('Agrupar#34')) {
    const c = new T.Box3().setFromArray(pos).getCenter(new T.Vector3())
    parent = 'wheel_' + (c.z < 0 ? 'front' : 'back') + (c.x < 0 ? 'L' : 'R')
  }
  if (!groups.has(parent)) groups.set(parent, new Map())
  const sub = groups.get(parent)
  if (!sub.has(key)) sub.set(key, [])
  sub.get(key).push(geo)
}
const attr = (arr, type) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer)
const occlusion = bakeOcclusion(groups, materials)
let triangles = 0
for (const [name, parts] of groups) {
  const model = doc.createMesh(name)
  const node = doc.createNode(name).setMesh(model)
  scene.addChild(node)
  const pivot = new T.Vector3()
  if (name !== 'body') {
    const tire = parts.get('rubber')[0]
    tire.computeBoundingBox()
    tire.boundingBox.getCenter(pivot)
    node.setTranslation(pivot.toArray())
  }
  for (const [key, meshes] of parts) {
    const combined = mergeGeometries(meshes).translate(-pivot.x, -pivot.y, -pivot.z)
    const geo = mergeVertices(
      toCreasedNormals(combined, ((key === 'paint' ? 50 : 35) * Math.PI) / 180),
      1e-5,
    )
    const prim = doc
      .createPrimitive()
      .setMaterial(materials.get(key))
      .setAttribute('POSITION', attr(geo.attributes.position.array, 'VEC3'))
      .setAttribute('NORMAL', attr(geo.attributes.normal.array, 'VEC3'))
      .setIndices(attr(geo.index.array, 'SCALAR'))
    if (materials.get(key).getAlphaMode() === 'OPAQUE')
      prim.setAttribute('COLOR_0', attr(occlusion(geo, pivot, key), 'VEC3').setNormalized(true))
    if (geo.attributes.uv) prim.setAttribute('TEXCOORD_0', attr(geo.attributes.uv.array, 'VEC2'))
    model.addPrimitive(prim)
    triangles += geo.index.count / 3
  }
}
await mkdir('public/models', { recursive: true })
await new NodeIO().setVertexLayout(VertexLayout.SEPARATE).write('public/models/palio.glb', doc)
console.log(triangles, 'triangles,', groups.size, 'groups')
