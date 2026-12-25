import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { blockBatch } from '../src/blocks.ts'

test('opening geometry preserves material order and exact transformed vertex buffers', () => {
  const a = new T.MeshBasicMaterial()
  const b = a.clone()
  const blocks = blockBatch()
  const expected = new Map()
  function append(geometry, mat, x, y, z, floor = false) {
    const mesh = new T.Mesh(geometry, mat)
    mesh.position.set(x, y, z)
    if (floor) mesh.rotation.x = -Math.PI / 2
    mesh.updateMatrix()
    if (!expected.has(mat)) expected.set(mat, [])
    expected.get(mat).push(geometry.toNonIndexed().applyMatrix4(mesh.matrix))
  }

  for (const [w, h, d, x, y, z] of [
    [64, 84, 18, 0, 28, -9],
    [0.077, 64, 0.12, -32.04, 36, 0.07],
    [3.17, 2.37, 0.49, -1.58, 0, 0.245],
  ]) {
    blocks.box(a, w, h, d, x, y, z)
    append(new T.BoxGeometry(w, h, d), a, x, y, z)
    blocks.plane(b, w, h, x, y, z, true)
    append(new T.PlaneGeometry(w, h), b, x, y, z, true)
    blocks.plane(a, w, h, x, y, z)
    append(new T.PlaneGeometry(w, h), a, x, y, z)
  }
  const meshes = blocks.finish().children
  assert.equal(meshes.length, 2)
  assert.equal(meshes[0].material, a)
  assert.equal(meshes[1].material, b)
  for (const { material, geometry } of meshes) {
    const reference = mergeGeometries(expected.get(material))
    assert.equal(geometry.index, null)
    for (const name of ['position', 'normal', 'uv']) {
      const attr = geometry.getAttribute(name)
      assert.equal(attr.itemSize, reference.getAttribute(name).itemSize)
      assert.deepEqual(attr.array, reference.getAttribute(name).array)
    }
  }
})
