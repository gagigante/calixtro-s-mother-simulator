import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export function bakeOcclusion(groups, materials) {
  // Bake short-range occlusion around the door gaps, wheel wells and cabin once,
  // rather than casting rays in the browser on every frame.
  const solids = []
  for (const parts of groups.values())
    for (const [key, meshes] of parts) {
      if (materials.get(key).getAlphaMode() !== 'OPAQUE') continue
      for (const g of meshes) {
        const shell = new T.BufferGeometry()
        shell.setAttribute('position', g.attributes.position)
        shell.setIndex(g.index)
        solids.push(shell)
      }
    }
  const tree = new MeshBVH(mergeGeometries(solids))
  const samples = 32
  const hemisphere = Array.from({ length: samples }, (_, i) => {
    const t = (i + 0.5) / samples
    return new T.Vector3(
      Math.cos(i * 2.4) * Math.sqrt(t),
      Math.sin(i * 2.4) * Math.sqrt(t),
      Math.sqrt(1 - t),
    )
  })
  return function occlusion(geo, pivot, key) {
    const { position, normal } = geo.attributes
    const colors = new Uint8Array(position.count * 3)
    const ray = new T.Ray(),
      rotation = new T.Quaternion(),
      n = new T.Vector3(),
      axis = new T.Vector3(0, 0, 1)
    for (let i = 0; i < position.count; i++) {
      n.fromBufferAttribute(normal, i)
      ray.origin.fromBufferAttribute(position, i).add(pivot).addScaledVector(n, 0.002)
      rotation.setFromUnitVectors(axis, n)
      let occ = 0
      for (const dir of hemisphere) {
        ray.direction.copy(dir).applyQuaternion(rotation)
        const hit = tree.raycastFirst(ray, T.DoubleSide, 0.001, 0.26)
        if (hit) occ += 1 - hit.distance / 0.26
      }
      // Keep broad painted panels smooth where very long triangles meet the door handles.
      const strength = key === 'paint' && Math.abs(ray.origin.x) > 0.59 ? 0.39 : 1.19
      const light =
        Math.max(0.12, 1 - (occ / samples) * strength) * (0.62 + 0.38 * Math.min(1, ray.origin.y / 0.64))
      colors.fill(Math.round(light * 255), i * 3, i * 3 + 3)
    }
    return colors
  }
}
