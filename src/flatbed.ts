import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  batch,
  box,
  disk,
  flat,
  glow,
  gradient,
  matte,
  mesh,
  plane,
  plate,
  shadow,
  texture,
} from './models'

// The flatbed of Pedrão Guincho: a white cab-over truck with a blue sliding bed. It faces -z.

// The bed turns on this axle. Slid out and tilted, its tail just touches the road.
export const pivot = { y: 0.92, z: 2.4 }
// Foot and height of the crane column, behind the cab.
export const column = new T.Vector3(0, 2.92, -2.4)
const orange = '#e8611a'

type Point = [z: number, y: number]
// A polygon with its corners cut round.
function rounded(points: Point[], r: number) {
  const shape = new T.Shape()
  const at = points.map(([z, y]) => new T.Vector2(z, y))
  at.forEach((p, i) => {
    const [before, after] = [at.at(i - 1)!, at[(i + 1) % at.length]]
    const from = p.clone().add(before.clone().sub(p).setLength(r))
    const to = p.clone().add(after.clone().sub(p).setLength(r))
    if (i) shape.lineTo(from.x, from.y)
    else shape.moveTo(from.x, from.y)
    shape.quadraticCurveTo(p.x, p.y, to.x, to.y)
  })
  shape.closePath()
  return shape
}
// Turn a side view, drawn as z and y, into a solid across the truck.
function solid(shape: T.Shape, width: number, bevel: number) {
  const geo = new T.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 4,
    curveSegments: 14,
  })
  geo.translate(0, 0, bevel - width / 2)
  return geo.rotateY(-Math.PI / 2)
}
const soft = (w: number, h: number, d: number, r = 0.05) => new RoundedBoxGeometry(w, h, d, 3, r)

// The cab narrows above the waist.
const waist = 1.42
const half = (y: number) => 1.05 - Math.max(0, y - waist) * 0.09

function cabin() {
  const shape = new T.Shape()
  shape.moveTo(-4.8, 0.62)
  shape.lineTo(-4.85, 0.95)
  shape.lineTo(-4.81, waist)
  shape.lineTo(-4.44, 2.34)
  shape.quadraticCurveTo(-4.36, 2.55, -4.14, 2.58)
  shape.quadraticCurveTo(-3.6, 2.66, -3.02, 2.62)
  shape.quadraticCurveTo(-2.76, 2.6, -2.75, 2.34)
  shape.lineTo(-2.73, 0.62)
  shape.lineTo(-3.151, 0.62)
  shape.absarc(-3.75, 0.46, 0.62, 0.261, Math.PI - 0.261, false)
  shape.closePath()
  const geo = solid(shape, 2.1, 0.09)
  const at = geo.attributes.position
  for (let i = 0; i < at.count; i++) at.setX(i, (at.getX(i) * half(at.getY(i))) / 1.05)
  return toCreasedNormals(geo, 0.7)
}

// The badge of the company, drawn from the sticker on its doors.
const badge = () =>
  texture(640, 640, (c) => {
    const outline = (inset: number) => {
      const [l, r, t, b] = [14 + inset, 626 - inset, 12 + inset, 628 - inset]
      c.beginPath()
      c.moveTo(l + 60, t + 34)
      c.quadraticCurveTo(320, t - 18, r - 60, t + 34)
      c.quadraticCurveTo(r - 14, t + 60, r - 14, t + 120)
      c.lineTo(r, 262)
      c.lineTo(r - 18, 470)
      c.quadraticCurveTo(r - 26, 520, r - 90, 540)
      c.lineTo(386, b - 14)
      c.quadraticCurveTo(320, b + 6, 254, b - 14)
      c.lineTo(l + 90, 540)
      c.quadraticCurveTo(l + 26, 520, l + 18, 470)
      c.lineTo(l, 262)
      c.lineTo(l + 14, t + 120)
      c.quadraticCurveTo(l + 14, t + 60, l + 60, t + 34)
      c.closePath()
    }
    for (const [inset, color] of [
      [0, '#6e6f73'],
      [9, '#0c0c0e'],
      [17, orange],
      [25, '#0f0f12'],
    ] as const) {
      outline(inset)
      c.fillStyle = color
      c.fill()
    }
    c.save()
    outline(25)
    c.clip()
    // Sparks of paint behind the truck.
    c.globalAlpha = 0.55
    for (let i = 0; i < 46; i++) {
      c.fillStyle = i % 3 ? orange : '#7a2c0a'
      const x = 330 + ((i * 97) % 270),
        y = 60 + ((i * 53) % 120)
      c.beginPath()
      c.ellipse(x, y, 30 + ((i * 31) % 40), 3 + (i % 4), -0.5, 0, 7)
      c.fill()
    }
    c.globalAlpha = 1
    // The truck itself, carrying a car.
    const shape = (color: string, points: number[][]) => {
      c.fillStyle = color
      c.beginPath()
      points.forEach(([x, y]) => c.lineTo(x, y))
      c.fill()
    }
    const wheel = (x: number, y: number, r: number) => {
      for (const [k, color] of [
        [1, '#17171a'],
        [0.62, '#b9bcc2'],
        [0.24, '#4a4c52'],
      ] as const) {
        c.fillStyle = color
        c.beginPath()
        c.arc(x, y, r * k, 0, 7)
        c.fill()
      }
    }
    c.fillStyle = '#2b2c31'
    c.fillRect(110, 236, 400, 16)
    c.fillStyle = '#1d4c9e'
    c.fillRect(82, 212, 330, 22)
    for (let x = 92; x < 400; x += 34) {
      c.fillStyle = '#e9e9ec'
      c.fillRect(x, 219, 9, 8)
      c.fillStyle = '#d92b20'
      c.fillRect(x + 9, 219, 9, 8)
    }
    shape('#eceef0', [
      [372, 212],
      [400, 212],
      [380, 92],
      [364, 92],
    ])
    shape('#f3f4f5', [
      [414, 246],
      [414, 96],
      [424, 84],
      [508, 84],
      [522, 96],
      [548, 168],
      [552, 246],
    ])
    shape('#1a2026', [
      [448, 100],
      [502, 100],
      [524, 160],
      [448, 160],
    ])
    c.fillStyle = '#8b8f95'
    c.fillRect(412, 232, 146, 26)
    c.fillStyle = '#ffa51e'
    c.fillRect(440, 72, 52, 12)
    shape('#26272c', [
      [112, 196],
      [112, 160],
      [160, 152],
      [184, 118],
      [262, 118],
      [288, 154],
      [342, 164],
      [346, 196],
    ])
    shape('#7d8790', [
      [172, 152],
      [192, 126],
      [256, 126],
      [272, 152],
    ])
    for (const x of [158, 300]) wheel(x, 192, 22)
    for (const x of [168, 212, 470]) wheel(x, 258, 30)
    c.restore()

    c.textAlign = 'center'
    c.lineJoin = 'round'
    const word = (text: string, y: number, px: number, width: number, colors: string[]) => {
      c.font = `italic 900 ${px}px 'Barlow Condensed', Barlow, sans-serif`
      c.strokeStyle = '#08080a'
      c.lineWidth = px * 0.2
      c.strokeText(text, 320, y, width)
      gradient(c, 0, y - px * 0.8, 0, y, colors)
      c.fillText(text, 320, y, width)
    }
    word('PEDRÃO', 400, 178, 590, ['#ffffff', '#d3d6da', '#f6f7f8', '#9ea3aa'])
    word('GUINCHO', 492, 112, 420, ['#ff8a3c', orange, '#b8430c'])
    word('24 HORAS', 552, 46, 240, ['#ffffff', '#d9dce0'])
    c.fillStyle = orange
    for (let i = -2; i <= 2; i++) {
      c.beginPath()
      for (let k = 0; k < 10; k++) {
        const a = (k * Math.PI) / 5 - Math.PI / 2,
          r = k % 2 ? 4.5 : 11
        c.lineTo(320 + i * 32 + Math.cos(a) * r, 582 + Math.abs(i) * -4 + Math.sin(a) * r)
      }
      c.fill()
    }
  })

const banner = () =>
  texture(1536, 232, (c) => {
    gradient(c, 0, 0, 0, 232, ['#1d1d21', '#0e0e11'])
    c.fillRect(0, 0, 1536, 232)
    c.fillStyle = orange
    c.fillRect(0, 0, 1536, 10)
    c.fillRect(0, 222, 1536, 10)
    c.textBaseline = 'middle'
    c.font = "italic 900 172px 'Barlow Condensed', Barlow, sans-serif"
    // A wider fallback font must not run into the text on the right.
    const [first, whole] = ['PEDRÃO ', 'PEDRÃO GUINCHO'].map((text) => c.measureText(text).width)
    c.save()
    c.translate(46, 124)
    c.scale(Math.min(1, 1090 / whole), 1)
    c.fillStyle = '#f4f5f6'
    c.fillText('PEDRÃO', 0, 0)
    c.fillStyle = '#ff7a26'
    c.fillText('GUINCHO', first, 0)
    c.restore()
    c.textAlign = 'right'
    c.font = "italic 900 76px 'Barlow Condensed', Barlow, sans-serif"
    c.fillStyle = '#ffb066'
    c.fillText('24 HORAS', 1494, 78, 320)
    c.fillStyle = '#d9dce0'
    c.font = "italic 800 54px 'Barlow Condensed', Barlow, sans-serif"
    c.fillText('TODA A REGIÃO', 1494, 158, 320)
  })
const print = (w: number, h: number, px: number, text: string, color: string, stacked = false) =>
  new T.MeshBasicMaterial({
    map: texture(w, h, (c) => {
      c.fillStyle = color
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.font = `900 ${px}px 'Barlow Condensed', Barlow, sans-serif`
      if (stacked) [...text].forEach((l, i) => c.fillText(l, w / 2, ((i + 0.55) * h) / text.length))
      else c.fillText(text, w / 2, h * 0.54, w * 0.98)
    }),
    transparent: true,
    side: T.DoubleSide,
    depthWrite: false,
  })
// Blue rail with the reflective red and white tape of every Brazilian truck.
const tape = () =>
  texture(1024, 40, (c) => {
    c.fillStyle = '#2c69d0'
    c.fillRect(0, 0, 1024, 40)
    c.fillStyle = '#ffffff24'
    c.fillRect(0, 0, 1024, 4)
    for (let x = 30; x < 1000; x += 92) {
      c.fillStyle = '#e22a1f'
      c.fillRect(x, 11, 24, 18)
      c.fillStyle = '#f5f5f5'
      c.fillRect(x + 24, 11, 24, 18)
    }
  })
const treadplate = () => {
  const map = texture(128, 128, (c) => {
    c.fillStyle = '#7f858d'
    c.fillRect(0, 0, 128, 128)
    c.lineCap = 'round'
    c.lineWidth = 5
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const [cx, cy, way] = [x * 32 + 16, y * 32 + 16, (x + y) % 2 ? 1 : -1]
        for (const [shift, color] of [
          [2, '#5d636b'],
          [0, '#a5abb3'],
        ] as const) {
          c.strokeStyle = color
          c.beginPath()
          c.moveTo(cx - 8, cy - 8 * way + shift)
          c.lineTo(cx + 8, cy + 8 * way + shift)
          c.stroke()
        }
      }
  })
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.repeat.set(3, 8)
  return map
}

export function flatbed(env: T.Texture) {
  const shiny = (color: number, reflectivity: number, shininess = 60, specular = 0xffffff) =>
    new T.MeshPhongMaterial({
      color,
      specular,
      shininess,
      envMap: env,
      reflectivity,
      combine: T.MixOperation,
      side: T.DoubleSide,
    })
  const white = shiny(0xeef0f1, 0.1),
    blue = shiny(0x2c69d0, 0.12),
    chrome = shiny(0xc6cad0, 0.35, 90),
    glass = shiny(0x0b1116, 0.15, 90),
    boom = shiny(0xe8611a, 0.05, 30, 0x4a2a18),
    grey = matte(0x6d7278),
    dark = matte(0x1b1c20),
    steel = matte(0x3b3d42),
    rubber = matte(0x141416),
    seam = matte(0xa3a8ad),
    lamp = flat(0xfffbef),
    amber = flat(0xff9a1f),
    red = flat(0xe0201a)
  const logo = new T.MeshBasicMaterial({ map: badge(), transparent: true, alphaTest: 0.4 })

  const node = new T.Group()
  const frame = new T.Group()
  node.add(frame)
  // A flat piece on both flanks of the cab, following its slope.
  const flank = (shape: T.Shape, mat: T.Material, out: number) => {
    for (const side of [-1, 1]) {
      const geo = new T.ShapeGeometry(shape, 6).rotateY(-Math.PI / 2)
      const at = geo.attributes.position
      for (let i = 0; i < at.count; i++) at.setX(i, side * (half(at.getY(i)) + out))
      geo.computeVertexNormals()
      mesh(frame, geo, mat)
    }
  }
  const line = ([z, y]: Point, [z2, y2]: Point, wide = 0.016) => {
    const [dz, dy] = [z2 - z, y2 - y]
    const k = wide / 2 / Math.hypot(dz, dy)
    flank(
      new T.Shape(
        (
          [
            [z - dy * k, y + dz * k],
            [z2 - dy * k, y2 + dz * k],
            [z2 + dy * k, y2 - dz * k],
            [z + dy * k, y - dz * k],
          ] as Point[]
        ).map((p) => new T.Vector2(...p)),
      ),
      seam,
      0.004,
    )
  }

  // Cab.
  mesh(frame, cabin(), white)
  mesh(frame, soft(1.98, 0.09, 0.34, 0.04), white, 0, 2.47, -4.5).rotation.x = 0.12
  const pane: Point[] = [
    [-4.6, 1.5],
    [-4.27, 2.3],
    [-3.2, 2.33],
    [-3.2, 1.5],
  ]
  flank(rounded(pane, 0.09), dark, 0.008)
  flank(
    rounded(
      [
        [-4.53, 1.54],
        [-4.25, 2.26],
        [-3.24, 2.29],
        [-3.24, 1.54],
      ],
      0.07,
    ),
    glass,
    0.016,
  )
  line([-3.13, 2.42], [-3.13, 1.08])
  line([-4.6, 1.44], [-4.42, 1])
  line([-4.6, 1.44], [-3.13, 1.44], 0.012)
  flank(
    rounded(
      [
        [-3.42, 1.3],
        [-3.42, 1.36],
        [-3.2, 1.36],
        [-3.2, 1.3],
      ],
      0.02,
    ),
    dark,
    0.018,
  )
  // Windscreen on its slope, with the wipers parked.
  const screen = new T.Group()
  const up = new T.Vector3(0, 0.92, 0.37).normalize()
  const right = new T.Vector3(-1, 0, 0)
  const slope = new T.Matrix4()
    .makeBasis(right, up, right.clone().cross(up))
    .setPosition(0, 1.88, -4.633)
  const sheet = (w: number, h: number, mat: T.Material, out: number) => {
    const top = w * 0.945
    const shape = rounded(
      [
        [-w / 2, -h / 2],
        [-top / 2, h / 2],
        [top / 2, h / 2],
        [w / 2, -h / 2],
      ],
      0.09,
    )
    mesh(screen, new T.ShapeGeometry(shape, 8), mat, 0, 0, out)
  }
  sheet(1.92, 0.94, dark, 0.012)
  sheet(1.82, 0.83, glass, 0.018)
  for (const x of [-0.5, 0.28]) {
    const arm = box(screen, rubber, 0.62, 0.02, 0.02, x + 0.12, -0.36, 0.035)
    arm.rotation.z = 0.12
  }
  for (const part of [...screen.children] as T.Mesh[]) {
    part.updateMatrix()
    mesh(frame, part.geometry.applyMatrix4(part.matrix).applyMatrix4(slope), part.material as T.Material)
  }
  // Face: grille, round lamps in grey housings and the wrap-around bumper.
  mesh(frame, soft(2.24, 0.42, 0.66, 0.08), grey, 0, 0.6, -4.7)
  box(frame, dark, 1.5, 0.05, 0.05, 0, 0.85, -4.85)
  box(frame, dark, 1.1, 0.1, 0.04, 0, 0.55, -5.03)
  for (const y of [1, 1.14])
    for (const side of [-1, 1]) box(frame, dark, 0.46, 0.055, 0.04, side * 0.35, y, -4.845)
  disk(frame, chrome, 0.115, 0.03, 0, 1.07, -4.865)
  disk(frame, dark, 0.092, 0.034, 0, 1.07, -4.867)
  plane(frame, plate, 0.46, 0.158, 0, 0.6, -5.056).rotation.y = Math.PI
  for (const side of [-1, 1]) {
    mesh(frame, soft(0.38, 0.4, 0.1, 0.04), grey, side * 0.82, 1.09, -4.83)
    disk(frame, chrome, 0.142, 0.03, side * 0.82, 1.1, -4.89)
    disk(frame, lamp, 0.118, 0.034, side * 0.82, 1.1, -4.893)
    mesh(frame, soft(0.3, 0.085, 0.05, 0.02), amber, side * 0.84, 0.845, -4.85)
    // Fenders and the lower edge of the cab share the grey of the bumper.
    const arch = new T.Shape()
    arch.absarc(-3.75, 0.46, 0.76, -0.1, Math.PI + 0.1, false)
    arch.absarc(-3.75, 0.46, 0.6, Math.PI + 0.1, -0.1, true)
    arch.closePath()
    mesh(frame, solid(arch, 0.14, 0.03), grey, side * 1.03)
    mesh(frame, soft(0.1, 0.34, 0.36, 0.03), grey, side * 1.03, 0.68, -2.9)
    // Mirrors on their arms.
    mesh(frame, soft(0.12, 0.44, 0.22, 0.045), dark, side * 1.27, 1.98, -4.5)
    for (const y of [1.84, 2.14]) box(frame, dark, 0.3, 0.025, 0.025, side * 1.12, y, -4.45)
    disk(frame, amber, 0.035, 0.03, side * 0.7, 2.6, -4.3).rotation.x = 0
  }
  disk(frame, amber, 0.035, 0.03, 0, 2.62, -4.3).rotation.x = 0
  plane(
    frame,
    print(1024, 96, 92, 'PEDRÃO GUINCHO', '#1a1b1f'),
    1.36,
    0.128,
    0,
    1.3,
    -4.862,
  ).rotation.y = Math.PI
  // Low light bar on the roof.
  mesh(frame, soft(1.3, 0.07, 0.3, 0.03), dark, 0, 2.68, -3.6)
  const beacons = [-0.4, 0.4].map((x) => {
    mesh(frame, soft(0.46, 0.15, 0.24, 0.06), amber, x, 2.78, -3.6)
    const light = new T.Sprite(
      new T.SpriteMaterial({
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        fog: false,
        color: 0xffa51e,
      }),
    )
    light.position.set(x, 2.8, -3.6)
    light.scale.set(1.5, 1.5, 1)
    node.add(light)
    return light
  })

  // Chassis, with the tool box and the sign between the axles.
  for (const side of [-1, 1]) {
    box(frame, steel, 0.09, 0.2, 7.9, side * 0.42, 0.76, -0.6)
    mesh(frame, soft(0.34, 0.42, 1.5, 0.04), dark, side * 0.92, 0.66, -0.3)
    // The bed closes the top of the rear wheels, so only the ends need a mudguard.
    for (const from of [0.1, Math.PI - 0.95]) {
      const mudguard = new T.Shape()
      mudguard.absarc(2, 0.47, 0.56, from, from + 0.85, false)
      mudguard.absarc(2, 0.47, 0.53, from + 0.85, from, true)
      mudguard.closePath()
      mesh(frame, solid(mudguard, 0.5, 0.008), dark, side * 0.84)
    }
    box(frame, rubber, 0.46, 0.44, 0.02, side * 0.84, 0.42, 2.64)
    mesh(frame, soft(0.42, 0.13, 0.07, 0.02), dark, side * 0.84, 0.72, 3.38)
    box(frame, red, 0.2, 0.09, 0.02, side * 0.93, 0.72, 3.425)
    box(frame, amber, 0.13, 0.09, 0.02, side * 0.74, 0.72, 3.425)
    box(frame, steel, 0.07, 0.36, 0.07, side * 0.5, 0.56, 3.3)
  }
  for (const z of [-1.8, 0.8, 3.2]) box(frame, steel, 0.8, 0.12, 0.1, 0, 0.76, z)
  mesh(frame, soft(2.2, 0.12, 0.1, 0.03), steel, 0, 0.42, 3.34)
  plane(frame, plate, 0.46, 0.158, 0, 0.62, 3.4)
  disk(frame, chrome, 0.23, 0.72, 0.86, 0.66, -1.9)
  batch(frame)
  const board = new T.MeshBasicMaterial({ map: banner() })
  const lean = print(128, 768, 116, 'PEDRÃO', '#17181c', true)
  for (const side of [-1, 1]) {
    const facing = (side * Math.PI) / 2
    plane(node, board, 2.95, 0.445, side * 1.165, 0.68, -0.45).rotation.y = facing
  }
  plane(node, shadow, 6, 12.5, 0, 0.018, -0.6, true)
  const beams = glow(0xffe9b8, 0.85)
  for (const side of [-1, 1]) plane(node, beams, 1.3, 0.9, side * 0.82, 1.1, -4.96)

  // Tyres with round shoulders on pressed-steel rims. The rear axle has two on each side.
  const lathe = (points: Point[]) =>
    new T.LatheGeometry(
      points.map(([r, x]) => new T.Vector2(r, x)),
      36,
    ).rotateZ(-Math.PI / 2)
  const wheels = [-1, 1].flatMap((side) =>
    [-3.75, 2].map((z) => {
      const wheel = new T.Group()
      const tyre = (x: number) =>
        mesh(
          wheel,
          lathe([
            [0.29, -0.12],
            [0.41, -0.135],
            [0.455, -0.11],
            [0.468, -0.06],
            [0.47, 0.06],
            [0.455, 0.11],
            [0.41, 0.135],
            [0.29, 0.12],
          ]),
          rubber,
          x,
        )
      tyre(0)
      if (z > 0) tyre(-0.28)
      const rear = z > 0
      const dish = rear ? -0.07 : 0.05
      const rim = lathe([
        [0, dish + 0.05],
        [0.1, dish + 0.05],
        [0.115, dish],
        [0.215, dish - 0.01],
        [0.245, dish + 0.03],
        [0.275, 0.105],
        [0.3, 0.125],
        [0.31, 0.1],
      ])
      mesh(wheel, rim, chrome)
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2
        const hole = disk(wheel, dark, 0.03, 0.012, dish + 0.002, 0, 0, true, 12)
        hole.position.set(dish + 0.002, Math.cos(a) * 0.172, Math.sin(a) * 0.172)
        const nut = disk(wheel, steel, 0.013, 0.03, 0, 0, 0, true, 6)
        nut.position.set(dish + 0.055, Math.cos(a + 0.4) * 0.075, Math.sin(a + 0.4) * 0.075)
      }
      disk(wheel, dark, 0.04, 0.05, dish + 0.06, 0, 0, true, 16)
      batch(wheel)
      // The dish faces outwards on both sides.
      const hub = new T.Group()
      hub.position.set(side * 0.93, 0.47, z)
      if (side < 0) hub.rotation.y = Math.PI
      hub.add(wheel)
      node.add(hub)
      return { wheel, side }
    }),
  )

  const hinge = new T.Group()
  hinge.position.set(0, pivot.y, pivot.z)
  hinge.rotation.order = 'YXZ'
  const bed = new T.Group()
  hinge.add(bed)
  node.add(hinge)
  const planks = new T.Group()
  bed.add(planks)
  box(planks, blue, 2.2, 0.07, 6.4, 0, 0.05, -1.4)
  for (let z = -4.3; z < 1.7; z += 0.75) box(planks, steel, 2.1, 0.08, 0.07, 0, -0.02, z)
  // The tail thins out so a wheel can climb it.
  const lip = new T.Shape(
    (
      [
        [1.72, 0.01],
        [1.72, 0.125],
        [2.02, 0.02],
      ] as Point[]
    ).map((p) => new T.Vector2(...p)),
  )
  mesh(planks, solid(lip, 2.36, 0.004), steel)
  disk(planks, dark, 0.12, 0.62, 0, 0.3, -4.12, true)
  for (const side of [-1, 1]) {
    mesh(planks, soft(0.1, 0.24, 6.4, 0.03), blue, side * 1.15, 0.08, -1.4)
    box(planks, dark, 0.05, 0.3, 0.3, side * 0.34, 0.26, -4.12)
    // The white mast leans over the cab.
    const mast = rounded(
      [
        [-4.16, 0.12],
        [-4.64, 1.86],
        [-4.4, 1.86],
        [-3.74, 0.12],
      ],
      0.05,
    )
    mesh(planks, solid(mast, 0.12, 0.025), white, side * 1.05)
  }
  mesh(planks, soft(2.2, 0.13, 0.16, 0.04), white, 0, 1.8, -4.51)
  mesh(planks, soft(2.1, 0.09, 0.1, 0.03), white, 0, 0.72, -4.17)
  for (let x = -0.75; x <= 0.76; x += 0.5) {
    const bar = box(planks, white, 0.035, 1.14, 0.035, x, 1.26, -4.35)
    bar.rotation.x = -0.32
  }
  batch(planks)
  plane(bed, new T.MeshLambertMaterial({ map: treadplate() }), 2.18, 6.3, 0, 0.09, -1.42, true)
  const rail = new T.MeshLambertMaterial({ map: tape() })
  for (const side of [-1, 1]) {
    plane(bed, rail, 6.3, 0.19, side * 1.214, 0.08, -1.4).rotation.y = (side * Math.PI) / 2
    const label = plane(bed, lean, 0.26, 1.5, side * 1.13, 1, -4.24)
    label.rotation.order = 'YXZ'
    label.rotation.set(0, (side * Math.PI) / 2, -side * 0.317)
  }
  // The company sign faces whoever is being towed.
  plane(bed, logo, 1.24, 1.24, 0, 1.24, -4.24).rotation.x = -0.32

  const bar = (mat: T.Material) => mesh(node, new T.BoxGeometry(1, 1, 1), mat)
  // The crane only comes along when the car is off the road.
  const post = new T.Group()
  mesh(post, soft(0.62, 0.5, 0.5, 0.06), dark, 0, 1.1, column.z)
  mesh(post, soft(0.3, 1.8, 0.3, 0.06), boom, 0, 2.02, column.z)
  disk(post, dark, 0.11, 0.42, 0, column.y, column.z, true)
  batch(post)
  node.add(post)
  const hook = new T.Group()
  mesh(hook, soft(0.2, 0.26, 0.16, 0.05), boom, 0, 0.12)
  const claw = mesh(hook, new T.TorusGeometry(0.1, 0.028, 8, 18, 4.4), dark, 0, -0.1)
  claw.rotation.z = 2.4
  node.add(hook)
  return {
    node,
    hinge,
    bed,
    beacons,
    wheels,
    post,
    hook,
    arm: bar(boom),
    boom: bar(boom),
    piston: bar(chrome),
    cable: bar(dark),
    slings: [0, 1, 2, 3].map(() => bar(amber)),
    rams: [0, 1].map(() => bar(chrome)),
  }
}
