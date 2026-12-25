import * as T from 'three'

// The static buildings and road use axis-aligned boxes and planes. Write them directly into
// one buffer per finish, in the same order as Three's non-indexed triangles.
export function blockBatch() {
  const cube = new T.BoxGeometry().toNonIndexed()
  const face = new T.PlaneGeometry().toNonIndexed()
  const floor = face
    .clone()
    .applyQuaternion(new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 2))
  type Piece = {
    shape: T.BufferGeometry
    w: number
    h: number
    d: number
    x: number
    y: number
    z: number
  }
  const batches = new Map<T.Material, Piece[]>()

  function add(mat: T.Material, piece: Piece) {
    if (!batches.has(mat)) batches.set(mat, [])
    batches.get(mat)!.push(piece)
  }
  function box(mat: T.Material, w: number, h: number, d: number, x: number, y: number, z: number) {
    add(mat, { shape: cube, w, h, d, x, y, z })
  }
  function plane(
    mat: T.Material,
    w: number,
    h: number,
    x: number,
    y: number,
    z: number,
    ground = false,
  ) {
    add(mat, { shape: ground ? floor : face, w, h, d: h, x, y, z })
  }

  function finish() {
    const group = new T.Group()
    for (const [material, pieces] of batches) {
      const count = pieces.reduce((n, p) => n + p.shape.attributes.position.count, 0)
      const positions = new Float32Array(count * 3)
      const normals = new Float32Array(count * 3)
      const uvs = new Float32Array(count * 2)
      let offset = 0
      for (const { shape, w, h, d, x, y, z } of pieces) {
        const { position, normal, uv } = shape.attributes
        normals.set(normal.array, offset * 3)
        uvs.set(uv.array, offset * 2)
        for (let i = 0; i < position.count; i++) {
          // Three stores local coordinates in Float32 before translating them.
          positions[offset * 3] = Math.fround(position.getX(i) * w) + x
          positions[offset * 3 + 1] = Math.fround(position.getY(i) * h) + y
          positions[offset * 3 + 2] = Math.fround(position.getZ(i) * d) + z
          offset++
        }
      }
      const geometry = new T.BufferGeometry()
      geometry.setAttribute('position', new T.BufferAttribute(positions, 3))
      geometry.setAttribute('normal', new T.BufferAttribute(normals, 3))
      geometry.setAttribute('uv', new T.BufferAttribute(uvs, 2))
      group.add(new T.Mesh(geometry, material))
    }
    batches.clear()
    return group
  }
  return { box, plane, finish }
}
