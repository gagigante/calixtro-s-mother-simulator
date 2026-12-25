import { mkdir } from 'node:fs/promises'
import { Document, NodeIO, VertexLayout } from '@gltf-transform/core'
import { MeshoptSimplifier } from 'meshoptimizer'
import * as T from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { bakeOcclusion } from './occlusion.mjs'

// Convert a Sketchfab GLB into the five rigid groups used by playerCar.
export async function convertCar({
  file,
  title,
  axes,
  finishes,
  groupFor,
  ratios,
  configure,
  changes,
  splitFinish,
  editPart,
  finishGeometry,
  prepare,
}) {
  // Keep byte colors separate from float positions and normals. Three otherwise
  // uploads the same interleaved vertex data once per component type.
  const io = new NodeIO().setVertexLayout(VertexLayout.SEPARATE)
  const original = await io.read(file)
  const source = original.getRoot()
  // Lets a converter straighten or cut the source before its faces are grouped.
  await prepare?.(original)
  const doc = new Document()
  const scene = doc.createScene(title)
  doc.getRoot().setDefaultScene(scene)
  doc.getRoot().getAsset().extras = {
    ...source.getAsset().extras,
    changes:
      changes ??
      'Rescaled, simplified, regrouped wheels, adapted materials, baked occlusion and removed original plates.',
  }
  const buffer = doc.createBuffer()
  const materials = new Map()
  function material(name, color, metal, rough, alpha = 1) {
    const mat = doc
      .createMaterial(name)
      .setBaseColorFactor([...new T.Color(color).toArray(), alpha])
      .setMetallicFactor(metal)
      .setRoughnessFactor(rough)
      .setDoubleSided(true)
    if (alpha < 1) mat.setAlphaMode('BLEND')
    materials.set(name, mat)
    return mat
  }

  function withTexture(mat, original) {
    const tex = source
      .listMaterials()
      .find((m) => m.getName() === original)
      .getBaseColorTexture()
    mat.setBaseColorTexture(doc.createTexture().setImage(tex.getImage()).setMimeType(tex.getMimeType()))
  }
  configure(material, withTexture)
  const groups = new Map()
  for (const node of source.listNodes()) {
    if (!node.getMesh()) continue
    const matrix = axes.clone().multiply(new T.Matrix4().fromArray(node.getWorldMatrix()))
    for (const prim of node.getMesh().listPrimitives()) {
      const label = prim.getMaterial().getName()
      const finish = finishes(label)
      if (finish === null) continue
      const position = new T.BufferAttribute(
        prim.getAttribute('POSITION').getArray().slice(),
        3,
      ).applyMatrix4(matrix)
      const normal = new T.BufferAttribute(
        prim.getAttribute('NORMAL').getArray().slice(),
        3,
      ).applyNormalMatrix(new T.Matrix3().getNormalMatrix(matrix))
      const indices = prim.getIndices().getArray()
      const classify = splitFinish?.(finish, position, indices)
      const parts = new Map()
      for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i],
          b = indices[i + 1],
          c = indices[i + 2]
        const x = position.getX(a),
          y = position.getY(a),
          z = position.getZ(a)
        // Some source materials cover distinct surfaces, e.g. windows and headlight lenses.
        const key = classify ? classify(a) : typeof finish === 'function' ? finish(x, y, z) : finish
        const name = groupFor(key, x, y, z)
        const id = name + ':' + key
        if (!parts.has(id)) {
          if (!materials.has(key)) throw new Error('Unknown finish ' + key + ' for ' + label)
          parts.set(id, { name, key, faces: [] })
        }
        parts.get(id).faces.push(a, b, c)
      }
      for (const { name, key, faces } of parts.values()) {
        const geo = new T.BufferGeometry()
          .setAttribute('position', position)
          .setAttribute('normal', normal)
          .setIndex(faces)
        if (materials.get(key).getBaseColorTexture()) {
          geo.setAttribute('uv', new T.BufferAttribute(prim.getAttribute('TEXCOORD_0').getArray(), 2))
        }
        editPart?.(geo, key, node.getName())
        if (!groups.has(name)) groups.set(name, new Map())
        const finishes = groups.get(name)
        if (!finishes.has(key)) finishes.set(key, [])
        finishes.get(key).push(geo)
      }
    }
  }

  // Keep the silhouette, panel gaps and original normals. Prioritize visible bodywork over the cabin.
  await MeshoptSimplifier.ready
  for (const finishes of groups.values()) {
    for (const [key, pieces] of finishes) {
      const g = mergeVertices(mergeGeometries(pieces), 1e-5)
      const [indices] = MeshoptSimplifier.simplifyWithAttributes(
        Uint32Array.from(g.index.array),
        g.attributes.position.array,
        3,
        g.attributes.normal.array,
        3,
        [0.012, 0.012, 0.012],
        null,
        3 * Math.floor((g.index.count / 3) * (ratios[key] ?? 0.19)),
        0.009,
        ['Permissive'],
      )
      g.setIndex(new T.BufferAttribute(indices, 1))
      finishes.set(key, [mergeVertices(g, 1e-5)])
    }
  }

  const attr = (arr, type) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer)
  const occlusion = bakeOcclusion(groups, materials)
  let triangles = 0
  for (const [name, parts] of groups) {
    const mesh = doc.createMesh(name)
    const node = doc.createNode(name).setMesh(mesh)
    scene.addChild(node)
    const pivot = new T.Vector3()
    if (name !== 'body') {
      const [tire] = parts.get('tire')
      tire.computeBoundingBox()
      tire.boundingBox.getCenter(pivot)
      node.setTranslation(pivot.toArray())
    }
    for (const [key, [geo]] of parts) {
      finishGeometry?.(geo, materials.get(key), doc)
      geo.translate(-pivot.x, -pivot.y, -pivot.z)
      const prim = doc
        .createPrimitive()
        .setMaterial(materials.get(key))
        .setAttribute('POSITION', attr(geo.attributes.position.array, 'VEC3'))
        .setAttribute('NORMAL', attr(geo.attributes.normal.array, 'VEC3'))
        .setIndices(attr(geo.index.array, 'SCALAR'))
      if (materials.get(key).getAlphaMode() === 'OPAQUE')
        prim.setAttribute('COLOR_0', attr(occlusion(geo, pivot, key), 'VEC3').setNormalized(true))
      if (geo.attributes.uv) prim.setAttribute('TEXCOORD_0', attr(geo.attributes.uv.array, 'VEC2'))
      mesh.addPrimitive(prim)
      triangles += geo.index.count / 3
    }
  }
  await mkdir('public/models', { recursive: true })
  await io.write('public/models/' + file, doc)
  console.log(triangles, 'triangles,', groups.size, 'groups')
}
