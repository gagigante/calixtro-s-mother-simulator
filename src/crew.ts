import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

type Point = [number, number, number]
type Legs = 'hanging' | 'crossed' | 'astride'
type Look = {
  skin: number
  shirt: number
  shorts: number
  hair: number
  cut: 'short' | 'long' | 'bun' | 'curls'
  cap?: { color: number; back?: boolean }
  beard?: 'full' | 'moustache' | 'goatee'
  glasses?: boolean
  print?: number
  stripes?: number
  pose: 'thumbs' | 'crossed' | 'rest' | 'wave'
}
// Cartoon passengers: caps, hair and shirts set them apart from the race camera.
const looks = {
  bluecap: {
    skin: 0xd9a07c,
    shirt: 0xf1f0f4,
    shorts: 0x23222d,
    hair: 0x2a1c18,
    cut: 'short',
    cap: { color: 0x6fa8e6, back: true },
    beard: 'moustache',
    pose: 'crossed',
  },
  whitecap: {
    skin: 0xe2b08e,
    shirt: 0x1b1a22,
    shorts: 0x1b1a22,
    hair: 0x3a2620,
    cut: 'short',
    cap: { color: 0xf3e4e2 },
    glasses: true,
    print: 0xf1f0f4,
    pose: 'rest',
  },
  thumbs: {
    skin: 0xc68a62,
    shirt: 0x1d1c25,
    shorts: 0xe9e7ee,
    hair: 0x17110f,
    cut: 'short',
    print: 0xff5b86,
    pose: 'thumbs',
  },
  longhair: {
    skin: 0xd8a27d,
    shirt: 0x474b5a,
    shorts: 0xe2dccd,
    hair: 0x1b1312,
    cut: 'long',
    beard: 'goatee',
    print: 0x9a7f5c,
    pose: 'wave',
  },
  bun: {
    skin: 0xd6a077,
    shirt: 0x2a2933,
    shorts: 0x201f29,
    hair: 0x120e10,
    cut: 'bun',
    beard: 'goatee',
    pose: 'thumbs',
  },
  beard: {
    skin: 0xb67c58,
    shirt: 0x15141c,
    shorts: 0x15141c,
    hair: 0x120d0d,
    cut: 'short',
    beard: 'full',
    stripes: 0xf4f2f6,
    pose: 'wave',
  },
  navy: {
    skin: 0xb98059,
    shirt: 0x1f2f5e,
    shorts: 0x2b2a35,
    hair: 0x130f10,
    cut: 'short',
    beard: 'moustache',
    print: 0x63c98b,
    pose: 'rest',
  },
  blackcap: {
    skin: 0x9a6444,
    shirt: 0xe9e8ee,
    shorts: 0x1a1922,
    hair: 0x120d0d,
    cut: 'short',
    cap: { color: 0x1b1a22 },
    pose: 'thumbs',
  },
  // Cast of the quarter-mile endings.
  guard: {
    skin: 0xb98059,
    shirt: 0x27468f,
    shorts: 0x18233f,
    hair: 0x1a1312,
    cut: 'short',
    cap: { color: 0x18233f },
    beard: 'moustache',
    print: 0xffd257,
    pose: 'rest',
  },
  guardShouting: {
    skin: 0xd6a077,
    shirt: 0x27468f,
    shorts: 0x18233f,
    hair: 0x2a1c18,
    cut: 'short',
    cap: { color: 0x18233f },
    print: 0xffd257,
    pose: 'wave',
  },
  granny: {
    skin: 0xe8bc9f,
    shirt: 0xb25a9c,
    shorts: 0x6f3f78,
    hair: 0xeceaf0,
    cut: 'curls',
    glasses: true,
    stripes: 0xffe3f1,
    pose: 'wave',
  },
} satisfies Record<string, Look>
export type Rider = keyof typeof looks

const finish = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
const up = new T.Vector3(0, 1, 0)

// The hips sit at the origin and the rider faces +Z, about 0.8 m tall when seated.
function rider(look: Look, legs?: Legs) {
  const parts: T.BufferGeometry[] = []
  const add = (geo: T.BufferGeometry, color: number, matrix = new T.Matrix4()) => {
    const g = geo.index ? geo.toNonIndexed() : geo
    g.applyMatrix4(matrix)
    const c = new T.Color(color),
      colors = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i)
    g.setAttribute('color', new T.BufferAttribute(colors, 3))
    parts.push(g)
  }
  const place = ([x, y, z]: Point, scale: Point = [1, 1, 1], turn: Point = [0, 0, 0]) =>
    new T.Matrix4().compose(
      new T.Vector3(x, y, z),
      new T.Quaternion().setFromEuler(new T.Euler(...turn)),
      new T.Vector3(...scale),
    )
  const ball = (color: number, at: Point, size: Point, turn?: Point) =>
    add(
      new T.SphereGeometry(1, ...(Math.max(...size) > 0.07 ? [14, 10] : [8, 6])),
      color,
      place(at, size, turn),
    )
  const limb = (color: number, from: Point, to: Point, r: number, r2 = r) => {
    const a = new T.Vector3(...from),
      d = new T.Vector3(...to).sub(a)
    const turn = new T.Quaternion().setFromUnitVectors(up, d.clone().normalize())
    add(
      new T.CylinderGeometry(r2, r, d.length(), 8, 1),
      color,
      new T.Matrix4().compose(a.addScaledVector(d, 0.5), turn, new T.Vector3(1, 1, 1)),
    )
    ball(color, from, [r, r, r])
    ball(color, to, [r2, r2, r2])
  }
  const { skin, shirt, shorts, hair, cap } = look
  // Torso
  ball(shorts, [0, 0.05, 0], [0.155, 0.09, 0.115])
  add(new T.CylinderGeometry(0.15, 0.14, 0.3, 16, 1), shirt, place([0, 0.2, 0], [1, 1, 0.7]))
  ball(shirt, [0, 0.345, 0], [0.165, 0.065, 0.104])
  limb(skin, [0, 0.35, 0], [0, 0.45, 0.01], 0.05)
  if (look.print) add(new T.BoxGeometry(0.13, 0.07, 0.012), look.print, place([0, 0.265, 0.103]))
  // Head
  const y = 0.55
  ball(skin, [0, y, 0.015], [0.105, 0.128, 0.112])
  ball(skin, [0, y - 0.012, 0.128], [0.017, 0.022, 0.02])
  for (const side of [-1, 1]) {
    ball(skin, [side * 0.105, y - 0.005, 0.01], [0.018, 0.03, 0.022])
    ball(0xfdfbff, [side * 0.04, y + 0.022, 0.108], [0.019, 0.017, 0.012])
    ball(0x17121a, [side * 0.04, y + 0.021, 0.118], [0.01, 0.012, 0.006])
    add(
      new T.BoxGeometry(0.044, 0.011, 0.012),
      hair,
      place([side * 0.041, y + 0.053, 0.112], undefined, [0, side * 0.3, side * -0.1]),
    )
    if (look.glasses)
      add(
        new T.TorusGeometry(0.03, 0.0045, 6, 16),
        0x26222c,
        place([side * 0.041, y + 0.02, 0.127], undefined, [0, side * 0.22, 0]),
      )
  }
  if (look.glasses) add(new T.BoxGeometry(0.024, 0.006, 0.006), 0x26222c, place([0, y + 0.024, 0.132]))
  const full = look.beard === 'full'
  if (full)
    add(
      new T.SphereGeometry(1, 16, 8, 0, Math.PI, Math.PI * 0.57, Math.PI * 0.43),
      hair,
      place([0, y, 0.012], [0.111, 0.135, 0.12]),
    )
  if (look.beard === 'goatee') ball(hair, [0, y - 0.103, 0.076], [0.028, 0.026, 0.028])
  if (look.beard) ball(hair, [0, y - 0.041, 0.115], [0.038, 0.01, 0.014])
  // A wide smile stays readable from the race camera.
  add(
    new T.CircleGeometry(0.034, 12, Math.PI, Math.PI),
    0xfdfbff,
    place([0, y - 0.053, 0.1285], undefined, [0.3, 0, 0]),
  )
  // Hair and cap
  if (!cap)
    add(
      new T.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.47),
      hair,
      place([0, y + 0.03, -0.012], [0.119, 0.122, 0.128], [-0.42, 0, 0]),
    )
  else ball(hair, [0, y + 0.005, -0.028], [0.108, 0.09, 0.09])
  if (look.cut === 'long')
    for (const side of [-1, 1])
      limb(hair, [side * 0.092, y + 0.055, -0.02], [side * 0.108, y - 0.13, 0.0], 0.034, 0.026)
  if (look.cut === 'curls') {
    for (let i = 0; i < 9; i++) {
      const a = (i / 8) * Math.PI
      ball(hair, [Math.cos(a) * 0.112, y + 0.03 + Math.sin(a) * 0.09, -0.01], [0.042, 0.042, 0.05])
    }
    ball(hair, [0, y + 0.165, -0.045], [0.062, 0.055, 0.062])
    ball(hair, [0, y, -0.07], [0.1, 0.1, 0.06])
  } else if (look.cut !== 'short')
    ball(hair, [0, y - 0.03, -0.075], [0.09, look.cut === 'long' ? 0.14 : 0.09, 0.05])
  if (look.cut === 'bun') limb(hair, [0, y + 0.02, -0.12], [0.03, y - 0.15, -0.12], 0.032, 0.02)
  if (cap) {
    const way = cap.back ? -1 : 1
    add(
      new T.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      cap.color,
      place([0, y + 0.05, 0.004], [0.12, 0.105, 0.125]),
    )
    add(
      new T.CylinderGeometry(0.095, 0.095, 0.012, 18, 1, false, -Math.PI / 2, Math.PI),
      cap.color,
      place([0, y + 0.054, way * 0.085], [1, 1, 1.05], [way * 0.16, way < 0 ? Math.PI : 0, 0]),
    )
  }
  // Arms, from the shoulders to the hands
  const hands: Record<Look['pose'], [Point, Point][]> = {
    rest: [
      [
        [-0.215, 0.18, 0.06],
        [-0.1, 0.1, 0.21],
      ],
      [
        [0.215, 0.18, 0.06],
        [0.1, 0.1, 0.21],
      ],
    ],
    crossed: [
      [
        [-0.21, 0.2, 0.09],
        [0.07, 0.235, 0.155],
      ],
      [
        [0.21, 0.19, 0.09],
        [-0.07, 0.205, 0.165],
      ],
    ],
    thumbs: [
      [
        [-0.225, 0.19, 0.08],
        [-0.17, 0.33, 0.23],
      ],
      [
        [0.225, 0.19, 0.08],
        [0.17, 0.33, 0.23],
      ],
    ],
    wave: [
      [
        [-0.225, 0.19, 0.06],
        [-0.11, 0.1, 0.2],
      ],
      [
        [0.27, 0.39, 0.05],
        [0.29, 0.62, 0.09],
      ],
    ],
  }
  hands[look.pose].forEach(([elbow, hand], i) => {
    const side = i ? 1 : -1,
      shoulder: Point = [side * 0.15, 0.335, 0]
    const sleeve = shoulder.map((v, k) => v + (elbow[k] - v) * 0.68) as Point
    limb(skin, shoulder, elbow, 0.036, 0.032)
    limb(shirt, shoulder, sleeve, 0.052, 0.05)
    if (look.stripes)
      limb(
        look.stripes,
        [side * 0.1, 0.392, 0],
        [sleeve[0] + side * 0.03, sleeve[1] + 0.036, sleeve[2]],
        0.007,
      )
    limb(skin, elbow, hand, 0.032, 0.026)
    ball(skin, hand, [0.035, 0.035, 0.035])
    if (look.pose === 'thumbs') limb(skin, hand, [hand[0], hand[1] + 0.068, hand[2]], 0.015, 0.013)
    if (look.pose === 'wave' && i)
      for (const spread of [-1.5, -0.5, 0.5, 1.5])
        limb(skin, hand, [hand[0] + spread * 0.018, hand[1] + 0.07, hand[2]], 0.01, 0.009)
  })
  // Legs that nobody can see are left out.
  for (const side of legs ? [-1, 1] : []) {
    if (legs === 'crossed') {
      const foot = side * 0.03
      limb(shorts, [side * 0.075, 0.045, 0.02], [side * 0.2, 0.04, 0.17], 0.066, 0.058)
      limb(skin, [side * 0.2, 0.035, 0.17], [-side * 0.06, 0.005, 0.24 + foot], 0.045, 0.034)
      ball(0xefedf4, [-side * 0.11, 0, 0.25 + foot], [0.07, 0.034, 0.042])
      continue
    }
    if (legs === 'astride') {
      limb(shorts, [side * 0.09, 0.045, 0.02], [side * 0.29, -0.06, 0.16], 0.066, 0.058)
      limb(shorts, [side * 0.29, -0.06, 0.16], [side * 0.3, -0.34, 0.04], 0.056, 0.044)
      ball(0x14100e, [side * 0.3, -0.38, 0.08], [0.045, 0.045, 0.09])
      continue
    }
    limb(shorts, [side * 0.075, 0.045, 0.02], [side * 0.09, 0.055, 0.24], 0.066, 0.06)
    limb(shorts, [side * 0.09, 0.055, 0.24], [side * 0.09, 0.005, 0.262], 0.06, 0.056)
    limb(skin, [side * 0.09, 0, 0.262], [side * 0.09, -0.2, 0.29], 0.043, 0.033)
    ball(0xefedf4, [side * 0.09, -0.23, 0.325], [0.04, 0.034, 0.075])
  }
  return new T.Mesh(mergeGeometries(parts), finish)
}

export function crew(seats: { who: Rider; at: Point; turn?: number; legs?: Legs }[]) {
  const node = new T.Group()
  node.name = 'crew'
  const riders = seats.map(({ who, at, turn = 0, legs }) => {
    const body = rider(looks[who], legs)
    body.position.set(...at)
    body.rotation.y = turn
    node.add(body)
    return body
  })
  // Everyone bounces with the road, a little out of step with the others.
  function sway(time: number, steering = 0) {
    riders.forEach((body, i) => {
      body.position.y = seats[i].at[1] + Math.abs(Math.sin(time * 5.2 + i * 1.7)) * 0.012
      body.rotation.z = Math.sin(time * 2.6 + i * 2.1) * 0.035 + steering * 0.6
    })
  }
  sway(0)
  return { node, sway }
}
