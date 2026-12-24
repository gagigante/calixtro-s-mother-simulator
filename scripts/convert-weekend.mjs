import * as T from 'three'
import { MeshoptSimplifier } from 'meshoptimizer'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { convertCar } from './convert-car.mjs'

// The source is one seamless grey shell facing +Z. A Palio Weekend is 4.13 m long.
const scale = 0.04134
const axes = new T.Matrix4()
  .makeScale(scale, scale, scale)
  .multiply(new T.Matrix4().makeRotationY(Math.PI))
  .multiply(new T.Matrix4().makeTranslation(-152.35, 0, 122.4))
const wheels = { y: 0.293, front: -1.306, back: 1.155 }

// Outlines traced along the grooves of the shell, in metres.
// Side views use [z, y]. Front and rear views use [|x|, y], so both halves match.
const mirrored = (half) => [...half, ...half.map(([x, y]) => [-x, y]).reverse()]
const frontDoor = [
  [-0.6, 0.914],
  [-0.577, 1.092],
  [-0.461, 1.184],
  [-0.338, 1.261],
  [-0.23, 1.309],
  [-0.123, 1.327],
  [0.115, 1.333],
  [0.04, 0.945],
]
const rearDoor = [
  [0.249, 1.334],
  [0.584, 1.333],
  [0.658, 1.321],
  [0.7236, 1.287],
  [0.789, 1.23],
  [0.875, 1.147],
  [0.852, 0.982],
  [0.185, 0.947],
]
const quarter = [
  [0.974, 1.357],
  [0.928, 1.349],
  [0.906, 1.327],
  [0.918, 1.294],
  [1.011, 1.197],
  [1.132, 1.039],
  [1.188, 0.999],
  [1.271, 0.982],
  [1.606, 0.989],
  [1.646, 1.004],
  [1.655, 1.034],
  [1.624, 1.086],
  [1.494, 1.234],
  [1.42, 1.309],
  [1.364, 1.34],
  [1.271, 1.352],
]
const rearGlass = mirrored([
  [0.273, 1.362],
  [0.46, 1.343],
  [0.489, 1.32],
  [0.55, 1.2],
  [0.588, 1.1],
  [0.609, 1.03],
  [0.601, 1.004],
  [0.58, 0.996],
])
const windscreen = mirrored([
  [0.25, 1.35],
  [0.45, 1.337],
  [0.503, 1.322],
  [0.545, 1.245],
  [0.6, 1.118],
  [0.637, 0.978],
])
const tailgate = mirrored([
  [0.3, 1.381],
  [0.49, 1.36],
  [0.527, 1.318],
  [0.587, 1.2],
  [0.627, 1.07],
  [0.642, 1],
  [0.637, 0.965],
  [0.6165, 0.836],
  [0.597, 0.68],
  [0.565, 0.613],
])
const rearLamp = [
  [0.637, 0.962],
  [0.69, 0.957],
  [0.85, 0.93],
  [0.85, 0.687],
  [0.597, 0.687],
  [0.6165, 0.836],
]
const headlamp = [
  [0.455, 0.73],
  [0.85, 0.73],
  [0.85, 0.624],
  [0.296, 0.624],
  [0.327, 0.669],
  [0.382, 0.7145],
]
const grille = mirrored([
  [0.262, 0.706],
  [0.23, 0.651],
])
const platePocket = mirrored([
  [0.255, 0.556],
  [0.24, 0.412],
])
const intake = mirrored([
  [0.43, 0.388],
  [0.42, 0.337],
])
const circle = (x, y, r) =>
  Array.from({ length: 20 }, (_, i) => [
    x + Math.cos((i * Math.PI) / 10) * r,
    y + Math.sin((i * Math.PI) / 10) * r,
  ])
const rect = (a, b, c, d) => [
  [a, b],
  [c, b],
  [c, d],
  [a, d],
]
const handle = (z, y, w) => [
  [z - w, y - 0.012],
  [z - w + 0.012, y - 0.027],
  [z + w - 0.014, y - 0.022],
  [z + w, y - 0.004],
  [z + w - 0.006, y + 0.02],
  [z + w - 0.03, y + 0.029],
  [z - w + 0.022, y + 0.026],
  [z - w, y + 0.01],
]

const side = ([x, y, z]) => [z, y]
const ends = ([x, y]) => [Math.abs(x), y]
const across = ([x, y]) => [x, y]
// Everything behind the tailgate seam, seen from the side.
const behind = [
  [1.385, 1.5],
  [1.385, 1.35],
  [1.42, 1.3],
  [1.5, 1.25],
  [1.56, 1.2],
  [1.63, 1.15],
  [1.7, 1.1],
  [1.755, 1.05],
  [1.8, 1],
  [1.83, 0.965],
  [1.86, 0.9],
  [1.87, 0.6],
  [3, 0.6],
  [3, 1.5],
]
const rear = (p) => inside(side(p), behind)
// Later entries win where outlines overlap.
const areas = [
  {
    finish: 'trim',
    view: side,
    on: (p, n) => Math.abs(n[0]) > 0.25 && Math.abs(p[0]) > 0.7,
    shape: [
      [-0.82, 0.545],
      [0.72, 0.565],
      [0.83, 0.612],
      [-0.82, 0.588],
    ],
  },
  {
    finish: 'trim',
    view: side,
    on: (p) => p[2] > 1.15,
    shape: [
      [1.16, 0.627],
      [2.2, 0.627],
      [2.2, 0.6885],
      [1.23, 0.663],
    ],
    only: (p) => Math.abs(p[0]) > 0.585,
    end: { view: ends, shape: rect(0.585, 0.5, 2, 0.8) },
  },
  { finish: 'trim', view: side, on: (p) => p[2] < -1.6, shape: rect(-2.2, 0.524, -1.64, 0.561) },
  {
    finish: 'clear',
    view: side,
    on: (p, n) => Math.abs(p[0]) > 0.45 && Math.abs(n[0]) > 0.5,
    shape: rearDoor,
  },
  {
    finish: 'clear',
    view: side,
    on: (p, n) => Math.abs(p[0]) > 0.45 && Math.abs(n[0]) > 0.35,
    shape: quarter,
  },
  {
    finish: 'glass',
    view: side,
    on: (p, n) => Math.abs(p[0]) > 0.45 && Math.abs(p[0]) < 0.74 && Math.abs(n[0]) > 0.5,
    shape: frontDoor,
  },
  { finish: 'glass', view: across, on: (p) => p[2] < -0.3 && p[2] > -1.05, shape: windscreen },
  { finish: 'clear', view: across, on: rear, shape: rearGlass },
  {
    finish: 'tail',
    view: ends,
    on: (p) => p[2] > 1.74,
    only: (p) => p[2] > 1.79,
    end: { view: side, shape: rect(1.79, 0.5, 3, 1.2) },
    shape: rearLamp,
  },
  {
    finish: 'amber',
    view: ends,
    on: (p) => p[2] > 1.74,
    only: (p) => p[2] > 1.79,
    end: { view: side, shape: rect(1.79, 0.5, 3, 1.2) },
    shape: [
      [0.61, 0.792],
      [0.85, 0.792],
      [0.85, 0.838],
      [0.6165, 0.838],
    ],
  },
  {
    finish: 'headlamp',
    view: ends,
    on: (p) => p[2] < -1.55,
    only: (p) => p[2] < -1.632,
    end: { view: side, shape: rect(-3, 0.5, -1.632, 1) },
    shape: headlamp,
  },
  { finish: 'black', view: across, on: (p) => p[2] < -1.6, shape: grille },
  { finish: 'black', view: across, on: (p) => p[2] < -1.6, shape: platePocket },
  { finish: 'black', view: across, on: (p) => p[2] < -1.6, shape: intake },
  { finish: 'black', view: ends, on: (p) => p[2] < -1.6, shape: circle(0.588, 0.367, 0.052) },
  { finish: 'reflector', view: ends, on: (p) => p[2] < -1.6, shape: circle(0.588, 0.367, 0.034) },
  { finish: 'chrome', view: across, on: (p) => p[2] < -1.6, shape: circle(0, 0.685, 0.047) },
  { finish: 'chrome', view: across, on: (p) => p[2] > 1.6, shape: circle(0, 0.905, 0.041) },
  { finish: 'black', view: across, on: (p) => p[2] > 1.8, shape: rect(-0.49, 0.968, 0.028, 0.994) },
  { finish: 'black', view: side, on: (p) => Math.abs(p[0]) > 0.7, shape: handle(-0.046, 0.808, 0.092) },
  { finish: 'black', view: side, on: (p) => Math.abs(p[0]) > 0.7, shape: handle(0.887, 0.855, 0.092) },
]

const inside = ([u, v], shape) => {
  let hit = false
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [a, b] = shape[i],
      [c, d] = shape[j]
    if (b > v !== d > v && u < ((c - a) * (v - b)) / (d - b) + a) hit = !hit
  }
  return hit
}
const mid = (tri, k) => [0, 1, 2].map((i) => (tri[0][k + i] + tri[1][k + i] + tri[2][k + i]) / 3)
const blend = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)

// Split the triangles that cross an outline, so every border is a clean line. A corner is [x, y, z, nx, ny, nz].
function cut(triangles, { view, on, shape }) {
  let list = triangles
  shape.forEach((p, i) => {
    const q = shape[(i + 1) % shape.length]
    const len = Math.hypot(q[0] - p[0], q[1] - p[1])
    const low = [Math.min(p[0], q[0]) - 1e-4, Math.min(p[1], q[1]) - 1e-4],
      high = [Math.max(p[0], q[0]) + 1e-4, Math.max(p[1], q[1]) + 1e-4]
    const next = []
    for (const tri of list) {
      const flat = tri.map(view)
      const apart = [0, 1].some(
        (k) =>
          Math.max(...flat.map((f) => f[k])) < low[k] || Math.min(...flat.map((f) => f[k])) > high[k],
      )
      if (apart || !on(mid(tri, 0), mid(tri, 3))) {
        next.push(tri)
        continue
      }
      const d = flat.map(([u, v]) => ((q[0] - p[0]) * (v - p[1]) - (q[1] - p[1]) * (u - p[0])) / len)
      const sides = d.map((v) => (Math.abs(v) < 2e-4 ? 0 : Math.sign(v)))
      if (!sides.includes(1) || !sides.includes(-1)) {
        next.push(tri)
        continue
      }
      const above = [],
        below = []
      for (let k = 0; k < 3; k++) {
        const m = (k + 1) % 3
        if (sides[k] >= 0) above.push(tri[k])
        if (sides[k] <= 0) below.push(tri[k])
        if (sides[k] * sides[m] < 0) {
          const point = blend(tri[k], tri[m], d[k] / (d[k] - d[m]))
          above.push(point)
          below.push(point)
        }
      }
      for (const ring of [above, below])
        for (let k = 1; k + 1 < ring.length; k++) next.push([ring[0], ring[k], ring[k + 1]])
    }
    list = next
  })
  return list
}

// Least squares height map, used to tell raised parts such as rails and wipers from the panel below.
function surface(points, terms) {
  const n = terms(0, 0).length
  const m = Array.from({ length: n }, () => new Float64Array(n + 1))
  for (const [u, v, h] of points) {
    const t = terms(u, v)
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) m[i][j] += t[i] * t[j]
      m[i][n] += t[i] * h
    }
  }
  for (let i = 0; i < n; i++) {
    let best = i
    for (let r = i; r < n; r++) if (Math.abs(m[r][i]) > Math.abs(m[best][i])) best = r
    ;[m[i], m[best]] = [m[best], m[i]]
    for (let r = 0; r < n; r++) {
      if (r === i) continue
      const f = m[r][i] / m[i][i]
      for (let c = i; c <= n; c++) m[r][c] -= f * m[i][c]
    }
  }
  const k = m.map((row, i) => row[n] / row[i])
  return (u, v) => terms(u, v).reduce((sum, t, i) => sum + t * k[i], 0)
}
const terms = (u, v) => [1, u * u, v, v * v, v ** 3, u * u * v, u ** 4]

async function prepare(document) {
  const root = document.getRoot()
  const pieces = []
  for (const node of root.listNodes()) {
    if (!node.getMesh()) continue
    const world = axes.clone().multiply(new T.Matrix4().fromArray(node.getWorldMatrix()))
    for (const prim of node.getMesh().listPrimitives()) {
      const attribute = (name) => new T.BufferAttribute(prim.getAttribute(name).getArray().slice(), 3)
      pieces.push(
        new T.BufferGeometry()
          .setAttribute('position', attribute('POSITION').applyMatrix4(world))
          .setAttribute(
            'normal',
            attribute('NORMAL').applyNormalMatrix(new T.Matrix3().getNormalMatrix(world)),
          )
          .setIndex([...prim.getIndices().getArray()]),
      )
    }
    node.setMesh(null)
  }
  // Simplify the shell in one go, before any cut, so neighbouring parts keep sharing their borders.
  const shell = mergeVertices(mergeGeometries(pieces), 2e-5)
  const P = shell.attributes.position.array,
    N = shell.attributes.normal.array
  await MeshoptSimplifier.ready
  const [index, error] = MeshoptSimplifier.simplifyWithAttributes(
    Uint32Array.from(shell.index.array),
    P,
    3,
    N,
    3,
    [0.02, 0.02, 0.02],
    null,
    3 * 74000,
    0.01,
    [],
  )
  console.log('shell:', index.length / 3, 'triangles, error', error.toFixed(5))
  const corner = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]
  let body = []
  const parts = new Map()
  const keep = (finish, tri) => {
    if (!parts.has(finish)) parts.set(finish, [])
    parts.get(finish).push(tri)
  }
  const roofPoints = [],
    screenPoints = []
  for (let i = 0; i < P.length; i += 3) {
    const [x, y, z] = [P[i], P[i + 1], P[i + 2]]
    if (y > 1.3 && Math.abs(x) < 0.36 && Math.abs(x) > 0.05 && z > -0.3 && z < 1.4)
      roofPoints.push([x, z, y])
    if (Math.abs(x) < 0.55 && y > 1.06 && y < 1.3 && z < -0.35 && z > -1) screenPoints.push([x, y, z])
  }
  const roof = surface(roofPoints, terms),
    screen = surface(screenPoints, terms)

  for (let i = 0; i < index.length; i += 3) {
    const tri = [corner(index[i]), corner(index[i + 1]), corner(index[i + 2])]
    const [x, y, z] = mid(tri, 0)
    const centre = z < 0 ? wheels.front : wheels.back
    const r = Math.hypot(z - centre, y - wheels.y),
      out = Math.abs(x)
    const reach = Math.max(...tri.map((c) => Math.hypot(c[2] - centre, c[1] - wheels.y)))
    if (out > 0.555 && out < 0.77 && r < 0.2965) {
      if (reach > 0.3) continue
      keep(r > 0.196 || out < 0.66 ? 'tire' : 'rim', tri)
      continue
    }
    // Pegs that joined the wheels to the arches of the printed model.
    if (out > 0.555 && out < 0.77 && Math.abs(z - centre) < 0.052 && y > 0.55 && y < 0.635 && r < 0.345)
      continue
    body.push(tri)
  }
  for (const z of [wheels.front, wheels.back])
    for (const x of [-0.665, 0.665]) {
      const [a, b, c, d] = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([u, w]) => [x + u * 0.105, 0.634, z + w * 0.075, 0, -1, 0])
      keep('black', [a, b, c])
      keep('black', [a, c, d])
    }
  for (const area of areas) {
    body = cut(body, area)
    // Some areas also end at a plane that runs across their outline.
    if (area.end) body = cut(body, { ...area.end, on: area.on })
  }
  body = cut(body, { view: across, on: (p) => p[2] > 1.3, shape: tailgate })
  body = cut(body, { view: side, on: (p) => inside(across(p), tailgate), shape: behind })

  const hinge = new T.Vector3(0, 1.384, 1.43)
  const open = new T.Matrix4()
    .makeTranslation(hinge)
    .multiply(new T.Matrix4().makeRotationX(-1.45))
    .multiply(new T.Matrix4().makeTranslation(hinge.clone().negate()))
  const v = new T.Vector3()
  const lift = (tri) =>
    tri.map((c) => [
      ...v.fromArray(c, 0).applyMatrix4(open).toArray(),
      ...v.fromArray(c, 3).transformDirection(open).toArray(),
    ])
  for (const tri of body) {
    const p = mid(tri, 0),
      n = mid(tri, 3)
    const [x, y, z] = p,
      out = Math.abs(x)
    let finish = 'paint'
    for (const area of areas)
      if (area.on(p, n) && (area.only?.(p) ?? true) && inside(area.view(p), area.shape))
        finish = area.finish
    if (out > 0.735 && y > 0.88 && y < 1.08 && z > -0.8 && z < -0.48)
      finish = n[2] > 0.75 && y > 0.945 ? 'mirror' : 'black'
    else if (y > 1.36 && z < 1.42 && z > -0.45 && out < 0.05 && y > roof(x, z) + 0.004) finish = 'black'
    else if (z > -0.1 && z < 1.5 && out > 0.36 && out < 0.485 && y > 1.36 && y > roof(x, z) + 0.004)
      finish = 'trim'
    else if (z < -0.6 && z > -1.12 && y > 0.98 && y < 1.07 && out < 0.62 && z < screen(x, y) - 0.007)
      finish = 'black'
    else if (z > 1.74 && Math.abs(x + 0.35) < 0.07 && y < 0.345 && y > 0.23) finish = 'metal'
    else if (
      finish === 'paint' &&
      out < 0.752 &&
      Math.hypot(z - (z < 0 ? wheels.front : wheels.back), y - wheels.y) < 0.352
    )
      finish = 'black'
    else if (y < 0.285 || (out < 0.55 && y < 0.36 && Math.abs(z) < 1.9)) finish = 'black'
    const door = rear(p) && inside(across(p), tailgate)
    keep(finish, door ? lift(tri) : tri)
    // A dark lining hides the paint on the inside of the thin shell.
    if (['paint', 'chrome', 'tail', 'amber'].includes(finish) && y > 0.18 && z > -0.95) {
      const inner = tri.map((c) => [
        c[0] - c[3] * 0.008,
        c[1] - c[4] * 0.008,
        c[2] - c[5] * 0.008,
        -c[3],
        -c[4],
        -c[5],
      ])
      keep('interior', door ? lift(inner) : inner)
    }
  }

  const scene = root.getDefaultScene() ?? root.listScenes()[0]
  const back = axes.clone().invert()
  const mesh = document.createMesh('weekend')
  scene.addChild(document.createNode('weekend').setMesh(mesh).setMatrix(back.toArray()))
  for (const [finish, triangles] of parts) {
    const position = new Float32Array(triangles.length * 9),
      normal = new Float32Array(triangles.length * 9)
    triangles.flat().forEach((c, i) => {
      position.set(c.slice(0, 3), i * 3)
      normal.set(v.fromArray(c, 3).normalize().toArray(), i * 3)
    })
    const accessor = (array, type) => document.createAccessor().setType(type).setArray(array)
    mesh.addPrimitive(
      document
        .createPrimitive()
        .setMaterial(document.createMaterial(finish))
        .setAttribute('POSITION', accessor(position, 'VEC3'))
        .setAttribute('NORMAL', accessor(normal, 'VEC3'))
        .setIndices(
          accessor(
            Uint32Array.from({ length: triangles.length * 3 }, (_, i) => i),
            'SCALAR',
          ),
        ),
    )
    console.log(finish, triangles.length)
  }
}

function configure(material) {
  material('paint', 0xb10d17, 0.24, 0.27)
  material('interior', 0x211f29, 0, 0.88)
  material('trim', 0x25242c, 0.08, 0.55)
  material('black', 0x17161d, 0.06, 0.6)
  material('chrome', 0xf5f7ff, 0.78, 0.17)
  material('metal', 0x9a9ca5, 0.7, 0.3)
  material('mirror', 0xc6d7f4, 0.88, 0.08)
  material('headlamp', 0xdfe8f7, 0.45, 0.14)
  material('reflector', 0xe9ecf8, 0.5, 0.2)
  material('amber', 0xf08413, 0.25, 0.16)
  material('tail', 0x980016, 0.18, 0.16).setEmissiveFactor([0.21, 0.001, 0.005])
  material('glass', 0x10192b, 0.31, 0.12, 0.72)
  // Lighter glass from the rear doors back, so the passengers can be seen.
  material('clear', 0x26364a, 0.2, 0.1, 0.24)
  material('rim', 0xb4b6bd, 0.55, 0.3)
  material('tire', 0x1c1b22, 0, 0.86)
}

await convertCar({
  file: 'palio_weekend.glb',
  title: 'Fiat Palio Weekend 1998',
  changes:
    'Rescaled, reoriented and simplified, cut into windows, lamps, trim, wheels and an open tailgate, applied red paint and materials, lined the inside and baked vertex occlusion.',
  axes,
  prepare,
  finishes: (name) => name,
  groupFor: (key, x, y, z) =>
    key === 'rim' || key === 'tire'
      ? 'wheel_' + (z < 0 ? 'front' : 'back') + (x < 0 ? 'L' : 'R')
      : 'body',
  configure,
  ratios: Object.fromEntries(
    [
      'paint',
      'trim',
      'black',
      'chrome',
      'metal',
      'mirror',
      'headlamp',
      'reflector',
      'amber',
      'tail',
      'glass',
      'clear',
      'rim',
      'tire',
    ]
      .map((key) => [key, 1])
      .concat([['interior', 0.5]]),
  ),
})
