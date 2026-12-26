import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export function texture(
  w: number,
  h: number,
  draw: (c: CanvasRenderingContext2D) => void,
  pending?: (() => void)[],
) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const paint = () => draw(canvas.getContext('2d')!)
  if (pending) pending.push(paint)
  else paint()
  const t = new T.CanvasTexture(canvas)
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 4
  return t
}
type Brush = CanvasRenderingContext2D

export function gradient(c: Brush, x: number, y: number, x2: number, y2: number, colors: string[]) {
  const g = c.createLinearGradient(x, y, x2, y2)
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
  c.fillStyle = g
}

export function halo(c: Brush, x: number, y: number, w: number, h: number, color: string) {
  c.save()
  c.translate(x, y)
  c.scale(w, h)
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1)
  g.addColorStop(0, color)
  g.addColorStop(1, color.slice(0, 7) + '00')
  c.fillStyle = g
  c.fillRect(-1, -1, 2, 2)
  c.restore()
}

export const flat = (color: T.ColorRepresentation) =>
  new T.MeshBasicMaterial({ color, side: T.DoubleSide })
export const matte = (color: T.ColorRepresentation) =>
  new T.MeshLambertMaterial({ color, side: T.DoubleSide })
export function mesh(parent: T.Object3D, geo: T.BufferGeometry, mat: T.Material, x = 0, y = 0, z = 0) {
  const obj = new T.Mesh(geo, mat)
  obj.position.set(x, y, z)
  parent.add(obj)
  return obj
}
export function box(
  parent: T.Object3D,
  mat: T.Material,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
) {
  return mesh(parent, new T.BoxGeometry(w, h, d), mat, x, y, z)
}
// Combine fixed pieces that share a finish into a single draw call.
export function batch(group: T.Group) {
  const batches = new Map<T.Material, T.BufferGeometry[]>()
  for (const o of group.children) {
    if (!(o instanceof T.Mesh)) continue
    o.updateMatrix()
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()
    g.applyMatrix4(o.matrix)
    if (!batches.has(o.material)) batches.set(o.material, [])
    batches.get(o.material)!.push(g)
  }
  group.clear()
  for (const [mat, list] of batches) mesh(group, mergeGeometries(list), mat)
  return group
}
export const glowTex = texture(128, 128, (c) => {
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
  g.addColorStop(0, '#fff')
  g.addColorStop(0.23, '#ffffff86')
  g.addColorStop(0.53, '#ffffff24')
  g.addColorStop(1, '#ffffff00')
  c.fillStyle = g
  c.fillRect(0, 0, 128, 128)
})
export const glow = (color: T.ColorRepresentation, opacity = 1) =>
  new T.MeshBasicMaterial({
    map: glowTex,
    color,
    transparent: true,
    opacity,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
    // Flat additive glows need no separate back-face pass for transparency sorting.
    forceSinglePass: true,
    fog: false,
  })
export function plane(
  p: T.Object3D,
  m: T.Material,
  w: number,
  h: number,
  x: number,
  y: number,
  z: number,
  ground = false,
) {
  const o = mesh(p, new T.PlaneGeometry(w, h), m, x, y, z)
  if (ground) o.rotation.x = -Math.PI / 2
  return o
}
const dark = matte(0x14111e),
  rubber = matte(0x08070a),
  silver = matte(0x9998ad),
  white = flat(0xfffaf4),
  red = flat(0xff182f)
const brake = glow(0xff0b20, 0.64)
export const shadow = new T.MeshBasicMaterial({
  map: glowTex,
  color: 0,
  transparent: true,
  depthWrite: false,
})
export const plate = new T.MeshBasicMaterial({
  map: texture(256, 88, (c) => {
    c.fillStyle = '#e5dfd3'
    c.fillRect(0, 0, 256, 88)
    c.fillStyle = '#19339a'
    c.fillRect(0, 0, 256, 15)
    c.fillStyle = 'white'
    c.textAlign = 'center'
    c.font = 'bold 13px sans-serif'
    c.fillText('BRASIL', 128, 12)
    c.fillStyle = '#0d0b19'
    c.font = '900 70px monospace'
    c.fillText('CALIX', 128, 79)
  }),
})
export const trafficPaints = [
  '#ed1232',
  '#1963ef',
  '#e8eaf3',
  '#efac15',
  '#7728bf',
  '#09c89e',
  '#282436',
]
// Horizontal chamfered sections: height, half-width, nose, tail, corner radius.
function shell(p: T.Group, mat: T.Material, sections: number[][]) {
  const pos: number[] = [],
    uv: number[] = [],
    idx: number[] = []
  for (const [i, [y, w, f, b, r]] of sections.entries()) {
    const pts = [
      [w - r, f],
      [w, f + r],
      [w, b - r],
      [w - r, b],
      [-w + r, b],
      [-w, b - r],
      [-w, f + r],
      [-w + r, f],
    ]
    for (const [j, [x, z]] of pts.entries()) {
      pos.push(x, y, z)
      uv.push(x, z)
      const a = i * 8 + j,
        n = i * 8 + ((j + 1) % 8)
      if (i > 0) idx.push(a - 8, a, n - 8, n - 8, a, n)
    }
  }
  const last = pos.length / 3 - 8
  for (let i = 1; i < 7; i++) idx.push(last, last + i + 1, last + i)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  mesh(p, g, mat)
}
export function disk(
  p: T.Group,
  m: T.Material,
  r: number,
  h: number,
  x: number,
  y: number,
  z: number,
  wheel = false,
  segments = 24,
) {
  const o = mesh(p, new T.CylinderGeometry(r, r, h, segments), m, x, y, z)
  if (wheel) o.rotation.z = Math.PI / 2
  else o.rotation.x = Math.PI / 2
  return o
}
function buildVehicle(env: T.Texture, model: number, paint: string, distant = false) {
  const node = new T.Group(),
    body = new T.Group()
  node.add(body)
  const finish = new T.MeshPhongMaterial({
    color: paint,
    specular: 0xe4d4ff,
    shininess: 53,
    envMap: env,
    reflectivity: 0.16,
    combine: T.MixOperation,
    side: T.DoubleSide,
  })
  const glass = new T.MeshPhongMaterial({
    color: 0x0a0c19,
    envMap: env,
    combine: T.MixOperation,
    reflectivity: 0.31,
    side: T.DoubleSide,
  })
  const suv = model === 1,
    hatch = model === 2
  const roof = suv ? 1.7 : hatch ? 1.49 : 1.34,
    back = suv || hatch ? 1.83 : 1.12
  const belt = suv ? 1.04 : 0.91
  shell(body, distant ? dark : rubber, [
    [0.1, 1, -2.27, 2.29, 0.21],
    [0.19, 1.015, -2.29, 2.31, 0.22],
  ])
  shell(body, finish, [
    [0.17, 0.99, -2.24, 2.29, 0.2],
    [0.28, 1.02, -2.27, 2.31, 0.15],
    [0.49, 1.01, -2.25, 2.29, 0.154],
    [0.54, 1.015, -2.23, 2.28, 0.145],
    [0.565, 1.001, -2.23, 2.25, 0.146],
    [0.59, 1.015, -2.22, 2.25, 0.146],
    [belt - 0.108, 0.998, -2.16, 2.24, 0.137],
    [belt - 0.054, 0.972, -2.11, 2.23, 0.144],
    [belt - 0.024, 0.961, -2.07, 2.21, 0.156],
    [belt, 0.923, -1.99, 2.17, 0.181],
    [belt + 0.012, 0.9, -1.97, 2.11, 0.186],
  ])
  shell(body, glass, [
    [belt, 0.91, -1.31, back + 0.35, 0.18],
    [roof - 0.08, 0.747, -0.61, back - 0.19, 0.14],
    [roof - 0.025, 0.705, -0.5, back - 0.28, 0.12],
  ])
  shell(body, finish, [
    [roof - 0.065, 0.76, -0.54, back - 0.18, 0.13],
    [roof, 0.697, -0.47, back - 0.29, 0.12],
  ])
  for (const side of [-1, 1]) {
    const pillar = box(
      body,
      finish,
      0.147,
      Math.hypot(roof - belt, 0.56),
      0.076,
      side * 0.728,
      (belt + roof) / 2,
      back + 0.057,
    )
    pillar.rotation.order = 'ZXY'
    pillar.rotation.x = -Math.atan(0.56 / (roof - belt))
    pillar.rotation.z = side * 0.37
    const front = box(
      body,
      finish,
      0.084,
      Math.hypot(roof - belt, 0.77),
      0.08,
      side * 0.731,
      (belt + roof) / 2,
      -0.927,
    )
    front.rotation.order = 'ZXY'
    front.rotation.x = Math.atan(0.77 / (roof - belt))
    front.rotation.z = side * 0.41
    box(body, dark, 0.024, roof - belt, 0.11, side * 0.813, (belt + roof) / 2, 0.05).rotation.z =
      side * 0.42
    box(body, finish, 0.22, 0.115, 0.19, side * 1.005, belt + 0.055, -0.92)
    box(body, glass, 0.18, 0.082, 0.02, side * 1.03, belt + 0.055, -0.82)
    box(body, dark, 0.015, 0.012, 3.93, side * 1.005, 0.566, 0.01)
    box(body, finish, 0.125, 0.15, 2.5, side * 0.979, 0.205, 0)
    if (distant) {
      // Keep the silhouette and lights. Rims and trim occupy only a few pixels.
      for (const z of [-1.45, 1.47]) disk(body, dark, 0.381, 0.3, 0.9 * side, 0.38, z, true, 10)
      box(body, white, 0.58, 0.126, 0.03, 0.6 * side, 0.65, -2.218)
      box(body, red, 0.56, 0.14, 0.07, 0.617 * side, belt - 0.2, 2.269)
      continue
    }
    for (const z of [-1.45, 1.47]) {
      disk(body, rubber, 0.381, 0.285, 0.9 * side, 0.38, z, true)
      disk(body, silver, 0.301, 0.04, 1.04 * side, 0.38, z, true)
      disk(body, dark, 0.26, 0.05, 1.05 * side, 0.38, z, true)
      disk(body, silver, 0.077, 0.045, 1.075 * side, 0.38, z, true)
    }
    box(body, white, 0.58, 0.126, 0.03, 0.6 * side, 0.65, -2.218)
    if (model === 0) {
      for (const x of [0.51, 0.806]) {
        const r = x > 0.7 ? 0.125 : 0.109
        disk(body, dark, r + 0.023, 0.045, x * side, 0.714, 2.245)
        disk(body, red, r, 0.048, x * side, 0.714, 2.257)
        disk(body, flatRing, r * 0.68, 0.05, x * side, 0.714, 2.267)
        disk(body, red, r * 0.51, 0.05, x * side, 0.714, 2.27)
      }
    } else {
      box(body, dark, 0.65, 0.205, 0.06, 0.617 * side, belt - 0.22, 2.252)
      for (let k = 0; k < 2; k++)
        box(body, red, 0.574, 0.061, 0.07, 0.617 * side, belt - 0.26 + k * 0.085, 2.269)
    }
    box(body, red, 0.22, 0.036, 0.034, 0.79 * side, 0.38, 2.302)
    box(body, dark, 0.16, 0.072, 0.02, 0.76 * side, 0.295, 2.317)
    disk(body, silver, 0.095, 0.16, 0.604 * side, 0.19, 2.31)
    disk(body, rubber, 0.074, 0.163, 0.604 * side, 0.19, 2.315)
  }
  box(body, dark, 0.83, 0.304, 0.05, 0, 0.438, 2.304)
  if (distant) {
    plane(body, white, 0.57, 0.186, 0, 0.454, 2.335)
    plane(body, shadow, 5.5, 9, 0, 0.018, 0, true)
    batch(body)
    return { node, finish }
  }
  plane(body, plate, 0.57, 0.186, 0, 0.454, 2.335)
  box(body, dark, 0.99, 0.097, 0.04, 0, 0.197, 2.311)
  disk(body, silver, 0.047, 0.02, 0, 0.751, 2.255)
  disk(body, dark, 0.032, 0.023, 0, 0.751, 2.257)
  box(body, silver, 0.083, 0.015, 0.029, 0, 0.751, 2.26)
  batch(body)
  const fx = new T.Group()
  node.add(fx)
  plane(fx, shadow, 5.5, 9, 0, 0.018, 0, true)
  plane(fx, shadow, 4, 7, 0, 0.019, 0, true)
  const lamps = glow(0xff1020, 0.8)
  for (const side of [-1, 1]) {
    plane(fx, lamps, 1.15, 0.71, side * 0.677, belt - 0.2, 2.32)
    plane(fx, brake, 1.53, 5, side * 0.67, 0.036, 2.61, true)
  }
  batch(fx)
  return { node, finish }
}

// The traffic is mostly seen from behind, so whoever comes the other way needs a face.
export function front(kit: T.Group) {
  const trim = matte(0x14131a),
    chrome = matte(0xc9cdd2),
    bulb = flat(0xfff6df)
  box(kit, trim, 1.06, 0.2, 0.06, 0, 0.67, -2.27)
  for (const y of [0.63, 0.71]) box(kit, chrome, 1, 0.022, 0.03, 0, y, -2.31)
  box(kit, trim, 1.84, 0.26, 0.16, 0, 0.33, -2.27)
  box(kit, chrome, 0.62, 0.05, 0.05, 0, 0.5, -2.34)
  plane(kit, plate, 0.42, 0.14, 0, 0.36, -2.36).rotation.y = Math.PI
  for (const side of [-1, 1]) {
    box(kit, trim, 0.4, 0.2, 0.05, side * 0.75, 0.68, -2.25)
    box(kit, bulb, 0.3, 0.12, 0.05, side * 0.75, 0.69, -2.275)
  }
  return kit
}

export function vehicle(env: T.Texture, model: number, paint: string, distant = false) {
  return buildVehicle(env, model, paint, distant).node
}

function paintedCopy(node: T.Group, finish: T.MeshPhongMaterial, paint: string) {
  const car = node.clone()
  const painted = finish.clone()
  painted.color.set(paint)
  car.traverse((part) => {
    if (part instanceof T.Mesh && part.material === finish) part.material = painted
  })
  return car
}

// Keep a pristine template separate from each sedan's lights and transform.
export function vehicleFactory(env: T.Texture, model: number) {
  const { node, finish } = buildVehicle(env, model, trafficPaints[0])
  return (paint: string) => paintedCopy(node, finish, paint)
}

export function trafficTemplates(env: T.Texture) {
  // Each model has the same tires, rims, underbody and trim. Share those
  // batches within this race, separate from the disposable opening scene.
  const shared = new Map<T.Material, T.BufferGeometry>()
  const models = [0, 1, 2].map((model) => {
    const car = buildVehicle(env, model, trafficPaints[0])
    car.node.traverse((o) => {
      if (!(o instanceof T.Mesh) || (o.material !== rubber && o.material !== silver)) return
      const geometry = shared.get(o.material)
      if (geometry) o.geometry = geometry
      else shared.set(o.material, o.geometry)
    })
    return car
  })
  // World indexes by color first, then model. Clones keep the geometry and
  // non-paint materials while each finish gets its own color.
  return trafficPaints.flatMap((paint, index) =>
    models.map(({ node, finish }) => {
      if (index === 0) return node
      return paintedCopy(node, finish, paint)
    }),
  )
}

const flatRing = flat(0xffdfaf)
