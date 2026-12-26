import * as T from 'three'
import { chassis } from './contact'
import { crew, type Rider } from './crew'
import { deck, grade, spot, type TrackMap } from './maps'
import {
  batch,
  box,
  disk,
  flat,
  front,
  glow,
  glowTex,
  matte,
  mesh,
  plane,
  shadow,
  texture,
  vehicle,
} from './models'
import { clamp, lane } from './simulation'
import { during, mix } from './tow'
import type { Look, PlayerCar } from './world'

// What happens after the finish line depends on the place: the highway police with a
// helicopter, the state police, the town guard on horses or an old lady in the same car.
// Everything faces -z, like the cars of the race.
type Point = [number, number, number]
const { sin, cos, PI } = Math

const spriteLook = { transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false }
function sprite(parent: T.Object3D, color: number, size: number, x: number, y: number, z: number) {
  const light = new T.Sprite(new T.SpriteMaterial({ ...spriteLook, map: glowTex, color }))
  light.position.set(x, y, z)
  light.scale.set(size, size, 1)
  parent.add(light)
  return light
}
// Beacons swap sides about 1.4 times a second, well under the rate that can trigger seizures.
const beat = (time: number, i: number) => Math.max(0.05, sin(time * 9 + i * PI))

const label = (w: number, h: number, bg: string, paint: (c: CanvasRenderingContext2D) => void) =>
  new T.MeshBasicMaterial({
    map: texture(w, h, (c) => {
      c.fillStyle = bg
      c.fillRect(0, 0, w, h)
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      paint(c)
    }),
  })
function write(
  c: CanvasRenderingContext2D,
  text: string,
  y: number,
  size: number,
  color: string,
  width = c.canvas.width * 0.94,
) {
  c.font = `italic 900 ${size}px 'Barlow Condensed', Barlow, sans-serif`
  c.fillStyle = color
  c.fillText(text, c.canvas.width / 2, y, width)
}
function limb(p: T.Object3D, mat: T.Material, from: Point, to: Point, r: number, r2 = r) {
  const a = new T.Vector3(...from)
  const span = new T.Vector3(...to).sub(a)
  const bone = mesh(p, new T.CylinderGeometry(r2, r, span.length(), 10), mat)
  bone.position.copy(a).addScaledVector(span, 0.5)
  bone.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), span.normalize())
  for (const [at, size] of [
    [from, r],
    [to, r2],
  ] as const)
    mesh(p, new T.SphereGeometry(size, 10, 8), mat, ...at)
}
const ball = (p: T.Object3D, mat: T.Material, at: Point, size: Point) =>
  mesh(p, new T.SphereGeometry(1, 18, 12), mat, ...at).scale.set(...size)

type Force = {
  paint: string
  ink: string
  band: string
  trim: string
  name: [string, string]
  hood: string
  beacons: [number, number]
}
const federal: Force = {
  paint: '#123f94',
  ink: '#ffffff',
  band: '#ffc912',
  trim: '#ffffff',
  name: ['POLÍCIA RODOVIÁRIA', 'FEDERAL'],
  hood: 'PRF',
  beacons: [0xff2030, 0x2f6bff],
}
const military: Force = {
  paint: '#e6e4df',
  ink: '#15131a',
  band: '#d0202c',
  trim: '#15131a',
  name: ['POLÍCIA MILITAR', 'SÃO PAULO · 190'],
  hood: 'PM',
  beacons: [0xff2030, 0xff2030],
}

type Actor = {
  node: T.Object3D
  // Metres behind the player's car and position across the road.
  behind: number
  x: number
  weave: number
  y?: number
  act?: (time: number, travelled: number) => void
}

function patrol(env: T.Texture, force: Force) {
  const { paint, ink, band, trim, name, hood, beacons } = force
  const node = vehicle(env, 1, paint)
  const kit = new T.Group()
  node.add(kit)
  // The wheels stick out of the body, so the lettering fits between them.
  const door = label(768, 236, paint, (c) => {
    write(c, name[0], 88, 118, ink)
    write(c, name[1], 184, 82, band)
  })
  const stripe = label(1024, 48, band, (c) => {
    c.fillStyle = trim
    c.fillRect(0, 34, 1024, 14)
  })
  for (const side of [-1, 1]) {
    plane(kit, door, 2.06, 0.6, side * 1.034, 0.47, 0.01).rotation.y = (side * PI) / 2
    plane(kit, stripe, 4.1, 0.15, side * 1.032, 0.85, 0.03).rotation.y = (side * PI) / 2
  }
  const bonnet = label(512, 200, paint, (c) => write(c, hood, 108, 190, ink))
  // Upside down for the driver, but it reads in the mirror of the car ahead.
  plane(kit, bonnet, 1.4, 0.55, 0, 1.062, -1.62, true).rotation.z = PI
  const dark = matte(0x14131a)
  front(kit)
  for (const side of [-1, 1]) box(kit, dark, 0.07, 0.46, 0.07, side * 0.4, 0.5, -2.4)
  box(kit, dark, 0.87, 0.07, 0.07, 0, 0.73, -2.4)
  box(kit, dark, 1.3, 0.07, 0.3, 0, 1.74, 0.15)
  beacons.forEach((color, i) => box(kit, flat(color), 0.56, 0.13, 0.26, (i ? 1 : -1) * 0.33, 1.83, 0.15))
  batch(kit)
  const lights = beacons.map((color, i) => sprite(node, color, 2.6, (i ? 1 : -1) * 0.42, 1.9, 0.15))
  const pools = beacons.map((color, i) => {
    const pool = glow(color, 0)
    plane(node, pool, 5.5, 7, (i ? 1 : -1) * 1.5, 0.05, -0.6, true)
    return pool
  })
  const beams = glow(0xfff0cf, 0.6)
  for (const side of [-1, 1]) plane(node, beams, 0.95, 0.6, side * 0.75, 0.69, -2.45)
  const act = (time: number) =>
    lights.forEach((light, i) => {
      light.material.opacity = beat(time, i)
      pools[i].opacity = beat(time, i) * 0.34
    })
  return { node, act }
}

function helicopter() {
  const node = new T.Group()
  const hull = new T.Group()
  node.add(hull)
  const blue = matte(0x174aa8),
    gold = matte(0xffc912),
    glass = matte(0x16222c),
    steel = matte(0x34343c)
  ball(hull, blue, [0, 0, 0], [0.98, 1.02, 1.95])
  ball(hull, glass, [0, 0.1, -0.52], [0.9, 0.84, 1.52])
  box(hull, blue, 0.6, 0.42, 1.7, 0, 1.02, 0.3)
  limb(hull, blue, [0, 0.36, 1.3], [0, 0.62, 5.1], 0.42, 0.15)
  box(hull, gold, 0.07, 1.35, 0.62, 0, 1.12, 5.15).rotation.x = -0.35
  box(hull, blue, 1.7, 0.06, 0.42, 0, 0.62, 4.3)
  box(hull, gold, 0.33, 0.12, 2.6, 0, 0.3, 3)
  limb(hull, steel, [0, 1.15, 0.2], [0, 1.62, 0.2], 0.09)
  for (const side of [-1, 1]) {
    limb(hull, steel, [side * 0.95, -1.42, -1.6], [side * 0.95, -1.42, 1.5], 0.055)
    for (const z of [-0.8, 0.8])
      limb(hull, steel, [side * 0.45, -0.75, z], [side * 0.95, -1.42, z], 0.045)
  }
  batch(hull)
  const badge = label(512, 200, '#174aa8', (c) => {
    write(c, 'PRF', 104, 190, '#ffffff')
    c.fillStyle = '#ffc912'
    c.fillRect(0, 178, 512, 22)
  })
  for (const side of [-1, 1]) {
    const panel = plane(node, badge, 1.55, 0.6, side * 0.97, -0.06, 0.95)
    panel.rotation.y = side * (PI / 2 - 0.2)
  }
  const blur = new T.MeshBasicMaterial({
    color: 0x2a2830,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    side: T.DoubleSide,
  })
  const rotor = new T.Group()
  rotor.position.set(0, 1.66, 0.2)
  for (let i = 0; i < 2; i++) box(rotor, steel, 9.4, 0.035, 0.24, 0, 0, 0).rotation.y = (i * PI) / 2
  mesh(rotor, new T.CircleGeometry(4.7, 40), blur).rotation.x = -PI / 2
  const tail = new T.Group()
  tail.position.set(0.16, 1.05, 5.25)
  box(tail, steel, 0.03, 1.5, 0.12, 0, 0, 0)
  mesh(tail, new T.CircleGeometry(0.75, 24), blur).rotation.y = PI / 2
  node.add(rotor, tail)
  const lights = [0xff2030, 0x2f6bff].map((color, i) => sprite(node, color, 2.2, 0, -1, i ? 1 : -0.6))
  const lamp = sprite(node, 0xfff2cf, 2.4, 0, -0.95, -1.5)
  // The searchlight fades towards the ground, where it opens into a pool.
  const beam = new T.Mesh(
    new T.CylinderGeometry(0.12, 1, 1, 28, 1, true).translate(0, -0.5, 0),
    new T.MeshBasicMaterial({
      ...spriteLook,
      side: T.DoubleSide,
      color: 0xfff0c8,
      opacity: 0.2,
      map: texture(4, 128, (c) => {
        const g = c.createLinearGradient(0, 0, 0, 128)
        g.addColorStop(0, '#ffffff')
        g.addColorStop(1, '#000000')
        c.fillStyle = g
        c.fillRect(0, 0, 4, 128)
      }),
    }),
  )
  const pool = new T.Mesh(new T.PlaneGeometry(8, 8), glow(0xfff0c8, 0.55))
  pool.rotation.x = -PI / 2
  const act = (time: number) => {
    rotor.rotation.y = time * 23
    tail.rotation.x = time * 31
    lights.forEach((light, i) => (light.material.opacity = beat(time, i)))
    // Nose down, as it has to keep up.
    node.rotation.x = -0.13 + sin(time * 0.9) * 0.03
    node.rotation.z = sin(time * 0.7) * 0.07
  }
  const down = new T.Vector3(0, -1, 0)
  // Both ends are world positions. The light and its pool live outside the helicopter.
  function aim(target: T.Vector3) {
    node.updateMatrixWorld()
    const from = lamp.getWorldPosition(new T.Vector3())
    const span = target.clone().sub(from)
    const length = span.length()
    beam.position.copy(from)
    beam.scale.set(3.1, length, 3.1)
    beam.quaternion.setFromUnitVectors(down, span.divideScalar(length))
    pool.position.copy(target).setY(target.y - 0.33)
  }
  return { node, act, aim, light: [beam, pool] }
}

function horse(coat: number, mane: number) {
  const node = new T.Group()
  const body = new T.Group()
  node.add(body)
  const hide = matte(coat),
    hair = matte(mane),
    hoof = matte(0x1b1512)
  const trunk = new T.Group()
  body.add(trunk)
  ball(trunk, hide, [0, 1.2, 0.05], [0.29, 0.33, 0.78])
  ball(trunk, hide, [0, 1.25, 0.52], [0.29, 0.33, 0.36])
  ball(trunk, hide, [0, 1.22, -0.5], [0.26, 0.33, 0.34])
  limb(trunk, hide, [0, 1.32, -0.6], [0, 1.86, -1.08], 0.22, 0.13)
  limb(trunk, hide, [0, 1.88, -1.08], [0, 1.66, -1.5], 0.135, 0.085)
  limb(trunk, hair, [0, 1.52, -0.58], [0, 2.02, -1.0], 0.07, 0.06)
  for (const side of [-1, 1]) {
    limb(trunk, hide, [side * 0.07, 1.98, -1.04], [side * 0.08, 2.12, -1.03], 0.035, 0.012)
    ball(trunk, hoof, [side * 0.105, 1.85, -1.22], [0.02, 0.026, 0.03])
  }
  batch(trunk)
  const tail = new T.Group()
  tail.position.set(0, 1.4, 0.84)
  limb(tail, hair, [0, 0, 0], [0, -0.22, 0.42], 0.06, 0.09)
  limb(tail, hair, [0, -0.22, 0.42], [0, -0.62, 0.6], 0.09, 0.03)
  body.add(tail)
  const legs = [-0.52, 0.55].flatMap((z) =>
    [-1, 1].map((side) => {
      const hip = new T.Group()
      hip.position.set(side * 0.16, 1.05, z)
      limb(hip, hide, [0, 0, 0], [0, -0.5, 0], 0.12, 0.07)
      const knee = new T.Group()
      knee.position.y = -0.5
      limb(knee, hide, [0, 0, 0], [0, -0.44, 0], 0.062, 0.045)
      box(knee, hoof, 0.11, 0.1, 0.15, 0, -0.5, -0.02)
      batch(knee)
      hip.add(knee)
      body.add(hip)
      return { hip, knee, front: z < 0, late: side > 0 ? 0.7 : 0 }
    }),
  )
  plane(node, shadow, 1.7, 3.2, 0, 0.03, 0, true)
  // Two strides a second. The hind legs push while the front ones reach.
  const act = (time: number) => {
    const beat = time * 4 * PI
    for (const { hip, knee, front, late } of legs) {
      const phase = beat + late + (front ? 0 : 2.4)
      hip.rotation.x = sin(phase) * 0.78
      knee.rotation.x = (front ? 1 : -1) * -Math.max(0, cos(phase)) * 1.25
    }
    body.position.y = 0.06 + sin(beat + 0.6) * 0.07
    body.rotation.x = sin(beat) * 0.075
    tail.rotation.x = 0.5 + sin(beat - 0.8) * 0.22
  }
  act(0)
  return { node, body, act }
}

const seated = 1.18
function people(
  parent: T.Object3D,
  seats: { who: Rider; at: Point; turn?: number }[],
  legs?: 'hanging' | 'astride',
) {
  const group = crew(
    seats.map(({ who, at, turn = 0 }) => ({
      who,
      at: at.map((v) => v / seated) as Point,
      turn: PI + turn,
      legs,
    })),
  )
  group.node.scale.setScalar(seated)
  parent.add(group.node)
  return group
}

function mounted() {
  const { node, body, act } = horse(0xd9d2c6, 0x8b8378)
  box(body, matte(0x27468f), 0.64, 0.05, 0.66, 0, 1.53, 0.02)
  const rider = people(body, [{ who: 'guardShouting', at: [0, 1.58, 0.05] }], 'astride')
  const light = sprite(body, 0x2f7bff, 1.1, 0, 2.18, -1)
  return {
    node,
    act(time: number) {
      act(time)
      rider.sway(time * 2)
      light.material.opacity = beat(time, 1)
    },
  }
}

function cart() {
  const node = new T.Group()
  const { node: pony, act } = horse(0x7a4526, 0x1d1411)
  pony.position.z = -2.35
  node.add(pony)
  const deckAt = 0.86
  const frame = new T.Group()
  const wood = matte(0x7b4b2a),
    navy = matte(0x1d3576),
    iron = matte(0x2b2624)
  box(frame, wood, 1.42, 0.1, 1.5, 0, deckAt, 0.35)
  box(frame, navy, 1.3, 0.34, 0.5, 0, deckAt + 0.2, 0.5)
  box(frame, navy, 1.36, 0.62, 0.09, 0, deckAt + 0.62, 0.86)
  box(frame, wood, 1.42, 0.42, 0.07, 0, deckAt + 0.22, -0.4)
  for (const side of [-1, 1]) {
    limb(frame, wood, [side * 0.44, deckAt, -0.35], [side * 0.4, 1.12, -2.75], 0.045, 0.035)
    limb(frame, iron, [side * 0.12, deckAt + 0.62, -0.05], [side * 0.1, 1.72, -3.62], 0.012)
  }
  limb(frame, iron, [-0.78, 0.66, 0.45], [0.78, 0.66, 0.45], 0.05)
  limb(frame, iron, [0.56, deckAt + 0.5, 0.86], [0.56, 2.55, 0.86], 0.03)
  box(frame, iron, 0.3, 0.06, 0.3, 0.56, 2.56, 0.86)
  box(frame, flat(0x2f7bff), 0.24, 0.2, 0.24, 0.56, 2.68, 0.86)
  batch(frame)
  node.add(frame)
  const back = label(768, 330, '#1d3576', (c) => {
    write(c, 'GUARDA MUNICIPAL', 112, 124, '#ffffff')
    write(c, 'NAZARÉ PAULISTA', 238, 92, '#ffd257')
  })
  plane(node, back, 1.36, 0.58, 0, deckAt + 0.63, 0.94)
  const board = label(1024, 300, '#1d3576', (c) => {
    write(c, 'GUARDA MUNICIPAL', 105, 140, '#ffffff')
    write(c, 'NAZARÉ PAULISTA', 226, 92, '#ffd257')
  })
  for (const side of [-1, 1])
    plane(node, board, 1.5, 0.44, side * 0.74, deckAt + 0.24, 0.35).rotation.y = (side * PI) / 2
  const wheels = [-1, 1].map((side) => {
    const wheel = new T.Group()
    wheel.position.set(side * 0.84, 0.66, 0.45)
    mesh(wheel, new T.TorusGeometry(0.62, 0.04, 8, 32), iron).rotation.y = PI / 2
    disk(wheel, wood, 0.1, 0.14, 0, 0, 0, true)
    for (let i = 0; i < 6; i++) box(wheel, wood, 0.04, 1.22, 0.05, 0, 0, 0).rotation.x = (i * PI) / 6
    node.add(wheel)
    return wheel
  })
  const guards = people(
    node,
    [
      { who: 'guard', at: [-0.32, deckAt + 0.42, 0.42] },
      { who: 'guardShouting', at: [0.32, deckAt + 0.42, 0.42], turn: 0.3 },
    ],
    'hanging',
  )
  const light = sprite(node, 0x2f7bff, 2.6, 0.56, 2.7, 0.86)
  plane(node, shadow, 3, 3.4, 0, 0.03, 0.4, true)
  return {
    node,
    act(time: number, travelled: number) {
      act(time + 0.17)
      guards.sway(time * 1.6)
      frame.rotation.x = sin(time * 4 * PI) * 0.012
      light.material.opacity = beat(time, 0)
      for (const wheel of wheels) wheel.rotation.x = -travelled / 0.62
    },
  }
}

// The same model as the player's, down to the paint.
function granny(player: PlayerCar, model: Look['car']) {
  const node = new T.Group()
  const car = player.node.clone()
  car.position.set(0, 0, 0)
  car.rotation.set(0, 0, 0)
  // The Weekend's passengers stay with its owner.
  car.getObjectByName('crew')?.removeFromParent()
  const flare = player.flare.clone()
  const wheels: T.Object3D[] = []
  car.traverse((o) => {
    if (o.name.startsWith('wheel_') && !(o instanceof T.Mesh)) wheels.push(o)
    if (o instanceof T.Mesh && o.material === player.flare) o.material = flare
  })
  node.add(car)
  // She leans out of the driver's window to say goodbye.
  const seat = new T.Group()
  seat.position.set(0.27 - chassis[model].halfWidth, 0.68, -0.12)
  seat.rotation.z = 0.42
  node.add(seat)
  const body = people(seat, [{ who: 'granny', at: [0, 0, 0], turn: 0.93 }])
  return {
    node,
    act(time: number, travelled: number) {
      body.sway(time * 1.9)
      body.node.rotation.z = sin(time * 5) * 0.07
      for (const wheel of wheels)
        wheel.rotation.set(-travelled / player.radius / car.scale.x, 0, 0, 'YXZ')
    },
    flare,
  }
}

// Angle from the nose of the player's car, distance, height, and the point in view.
type Shot = { turn: number; reach: number; up: number; behind: number; y: number; x?: number }
const chasing: Shot[] = [
  { turn: 0.2, reach: 15, up: 2, behind: 4, y: 2.9 },
  { turn: PI - 0.2, reach: 33, up: 5.8, behind: 4, y: 3.3, x: 0.6 },
  { turn: -0.24, reach: 14.5, up: 1.3, behind: 4, y: 2.7, x: 0.7 },
]
const trotting: Shot[] = [
  { turn: 0.3, reach: 10.5, up: 1.9, behind: 3, y: 1.35, x: 0.9 },
  { turn: PI - 0.55, reach: 11.5, up: 2.7, behind: 5.4, y: 1.3 },
  { turn: -0.34, reach: 11.5, up: 1.6, behind: 2.8, y: 1.35, x: 2.3 },
]
const passing: Shot[] = [
  { turn: 0.62, reach: 9.6, up: 1.9, behind: 0, y: 0.95, x: -1.4 },
  { turn: 0.3 - PI, reach: 12.5, up: 2.7, behind: -3, y: 0.9, x: -2.1 },
  { turn: 0.98, reach: 9.4, up: 1.4, behind: -0.4, y: 0.95, x: -1.4 },
]
// Metres per second. Horses set the pace of the third scene.
const paces = [36, 32, 9.5, 19]
const cut = 8
// The player keeps to this lane.
const home = lane(2)

export class Chase {
  node = new T.Group()
  private casts = new Map<number, { actors: Actor[]; flying?: ReturnType<typeof helicopter> }>()
  private ladies = new Map<Look['car'], ReturnType<typeof granny>>()
  private lady?: ReturnType<typeof granny>
  private place = 1
  private s = 0

  constructor(private env: T.Texture) {}
  // Everybody is in view at this point, which makes a good still.
  static settled = 4.6

  start(place: number, player: PlayerCar, model: Look['car']) {
    this.place = Math.min(4, place)
    this.node.clear()
    this.lady = undefined
    if (this.place === 4) {
      this.lady = this.ladies.get(model) ?? granny(player, model)
      this.ladies.set(model, this.lady)
      this.node.add(this.lady.node)
      return
    }
    if (!this.casts.has(this.place)) this.casts.set(this.place, this.hire(this.place))
    const { actors, flying } = this.casts.get(this.place)!
    this.node.add(...actors.map(({ node }) => node), ...(flying?.light ?? []))
  }
  private hire(place: number) {
    const at = (
      { node, act }: Pick<Actor, 'node' | 'act'>,
      behind: number,
      x: number,
      weave = 0.5,
      y = 0,
    ): Actor => ({ node, act, behind, x, weave, y })
    if (place === 3)
      return { actors: [at(cart(), 7.6, lane(2) - 0.9, 0.25), at(mounted(), 6, 5.2, 0.35)] }
    const squad = place === 1 ? federal : military
    const spots: [number, number][] =
      place === 1
        ? [
            [8.5, lane(1)],
            [11, lane(3)],
            [17, lane(2)],
            [23, lane(1) - 1],
          ]
        : [
            [9, lane(1)],
            [13.5, lane(3) - 0.6],
          ]
    const actors = spots.map(([behind, x]) => at(patrol(this.env, squad), behind, x))
    if (place === 2) return { actors }
    const flying = helicopter()
    return { actors: [...actors, at(flying, 15, 3, 1.6, 9)], flying }
  }

  // Each cut picks another stretch of the road. Returns how far the player's wheels rolled.
  stage(map: TrackMap, time: number, car: T.Object3D) {
    const pace = paces[this.place - 1]
    const scene = Math.floor(time / cut)
    const t = time - scene * cut
    const { touge } = map
    const from = touge ? touge.stages[scene % touge.stages.length] : 330 + ((scene * 487) % 1200)
    this.s = from + t * pace
    const put = (node: T.Object3D, s: number, x: number, y = 0, yaw = 0) => {
      const p = spot(map, s, x)
      node.position.set(p.x, (deck(map, s) ?? 0) + y, p.z)
      // Whoever is on the ground follows the hill.
      const pitch = touge && y < 1 ? grade(map, s) : node.rotation.x
      node.rotation.set(pitch, p.yaw + yaw, node.rotation.z, 'YXZ')
    }
    const travelled = time * pace
    // Swerving to shake them off, or a Sunday drive.
    const swerve = [1.5, 1.2, 0.5, 0.08][this.place - 1]
    car.rotation.set(0, 0, 0)
    put(
      car,
      this.s,
      home + sin(time * 1.1) * swerve,
      0.005,
      -Math.atan2(cos(time * 1.1) * 1.1 * swerve, pace) * 1.4,
    )
    if (this.lady) {
      const { node, act, flare } = this.lady
      // She catches up, takes a good look and leaves on nitro.
      const gone = Math.max(0, t - 5.4)
      const lead = mix(-17, 0.6, during(t, 0, 3.4)) + 1.5 * during(t, 3.4, 5.4) + 7 * gone * gone
      put(node, this.s + lead, lane(1) + 0.3)
      act(time, travelled + lead)
      flare.opacity = gone ? 0.9 : 0
      return travelled
    }
    const { actors, flying } = this.casts.get(this.place)!
    actors.forEach(({ node, behind, x, weave, y, act }, i) => {
      const rate = 0.8 + i * 0.13
      const phase = time * rate + i * 1.9
      act?.(time + i * 0.21, travelled)
      const yaw = -Math.atan2(cos(phase) * rate * weave, pace) * 1.4
      put(node, this.s - behind + sin(phase * 0.7) * 0.7, x + sin(phase) * weave, y, yaw)
    })
    flying?.aim(car.position.clone().setY(touge ? car.position.y + 0.4 : 0.4))
    return travelled
  }

  film(map: TrackMap, time: number, camera: T.PerspectiveCamera) {
    const list = this.place < 3 ? chasing : this.place === 3 ? trotting : passing
    const scene = Math.floor(time / cut)
    const { turn, reach, up, behind, y, x = 0 } = list[scene % list.length]
    const portrait = innerWidth < innerHeight
    // A slow drift keeps the picture alive.
    const angle = turn - (time - scene * cut - cut / 2) * 0.018
    // A tall screen leaves a short strip above the results, and the helicopter has to fit in it.
    const far = reach * (portrait ? (this.place === 1 ? 1.75 : 1.32) : 1)
    const p = spot(map, this.s, home)
    const place = (x: number, up: number, z: number) => {
      if (map.touge) {
        // Keep to the bends, on the asphalt, or the camera would end up inside the hill.
        const at = spot(map, this.s - z, clamp(home + x, -7.4, 7.4))
        return new T.Vector3(at.x, deck(map, this.s - z)! + up, at.z)
      }
      return new T.Vector3(x, up, z)
        .applyAxisAngle(new T.Vector3(0, 1, 0), p.yaw)
        .add({ x: p.x, y: 0, z: p.z })
    }
    camera.position.copy(place(x - sin(angle) * far, up, behind - cos(angle) * far))
    camera.lookAt(place(x, y, behind))
    camera.aspect = innerWidth / innerHeight
    camera.fov = portrait ? 56 : 46
    // The results cover one side of the screen, so the scene plays on the other.
    const [w, h] = [innerWidth, innerHeight]
    camera.setViewOffset(w, h, portrait ? 0 : -w * 0.25, portrait ? h * 0.31 : 0, w, h)
    camera.updateProjectionMatrix()
  }
  get at() {
    return this.s
  }
}
