import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { Chase } from './chase'
import type { Display } from './display'
import { chassis } from './contact'
import {
  civilianX,
  lorry,
  lorryX,
  underLorry,
  type Bot,
  type Branch,
  type Broken,
  type Civilian,
  type Cones,
  type DragRace,
  type Lorry,
  type Runner,
} from './drag'
import { buildHighway, isHighway } from './highway'
import { brink, curvature, deck, grade, slope, spot, type TrackMap } from './maps'
import {
  batch,
  box,
  disk,
  flat,
  front,
  glow,
  glowTex,
  halo,
  matte,
  mesh,
  plane,
  shadow,
  texture,
  trafficPaints,
  trafficTemplates,
} from './models'
import { Particles } from './particles'
import { RivalCars } from './rival-cars'
import { approach, clamp, lane } from './simulation'
import { marker } from './street-scene'
import { art, buildTouge, isTouge } from './touge'
import { TowTruck, type Scene } from './tow'
import type { Air, Track } from './track-kit'
import type { Look, PlayerCar, Players } from './world'

// Sideways pull of a bend at a given speed, from -1 to 1.
const pull = (map: TrackMap, s: number, speed: number) =>
  clamp((curvature(map, s) * (speed / 3.6) ** 2) / 22, -1, 1)
const smooth = (t: number) => {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}
// Stable per-object variety that survives a replay of the same frame.
const vary = (n: number) => {
  const x = Math.sin(n * 91.7 + 13.1) * 43758.5453
  return x - Math.floor(x)
}

// Sky seen in the paint and the glass, repainted for the light of each map.
function reflect(env: T.CanvasTexture, air: Air) {
  const c = (env.image as HTMLCanvasElement).getContext('2d')!
  const g = c.createLinearGradient(0, 0, 0, 256)
  for (const [at, color] of air.reflection) g.addColorStop(at, color)
  c.fillStyle = g
  c.fillRect(0, 0, 512, 256)
  const u = Math.atan2(air.sun.z, air.sun.x) / (2 * Math.PI) + 0.5
  halo(c, u * 512, 112, 90, 60, air.glare)
  // Dropping the old copy makes the renderer build the reflection again.
  env.dispose()
  env.needsUpdate = true
}

function potholes() {
  return Array.from(
    { length: 3 },
    (_, k) =>
      new T.MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        map: texture(256, 256, (c) => {
          const outline = (cx: number, cy: number, r: number, wobble: number) => {
            c.beginPath()
            for (let i = 0; i <= 26; i++) {
              const a = (i / 26) * Math.PI * 2
              const d = r * (1 - wobble * vary(k * 40 + (i % 26) + r))
              c.lineTo(cx + Math.cos(a) * d * 1.12, cy + Math.sin(a) * d * 0.9)
            }
            c.closePath()
          }
          // Crumbled rim, red earth below and a dark undercut on the near lip.
          for (const [x, y, r] of [
            [118, 122, 98],
            [196, 190, 44],
            [58, 58, 34],
          ]) {
            c.fillStyle = '#6b6156cc'
            outline(x, y, r, 0.24)
            c.fill()
            c.fillStyle = '#120d0a'
            outline(x, y, r * 0.88, 0.26)
            c.fill()
            c.save()
            c.clip()
            c.fillStyle = '#5c3522'
            outline(x + 3, y - r * 0.24, r * 0.76, 0.3)
            c.fill()
            c.restore()
          }
          for (let i = 0; i < 70; i++) {
            c.fillStyle = i % 3 ? '#2a231d' : '#8a7b69'
            c.fillRect(vary(i + k) * 250, vary(i * 3 + k) * 250, 2 + vary(i) * 5, 2 + vary(i) * 4)
          }
        }),
      }),
  )
}

const spokes = () =>
  texture(64, 64, (c) => {
    c.translate(32, 32)
    c.fillStyle = '#cfcac0'
    for (let i = 0; i < 5; i++) {
      c.rotate((Math.PI * 2) / 5)
      c.fillRect(-4, 0, 8, 29)
    }
    c.beginPath()
    c.arc(0, 0, 9, 0, 7)
    c.fill()
  })
// Both hubs of one axle.
const rimPair = () =>
  mergeGeometries(
    [-1, 1].map((side) =>
      new T.PlaneGeometry(0.56, 0.56).rotateY((side * Math.PI) / 2).translate(side * 1.085, 0, 0),
    ),
  )
function coneGeometry() {
  const parts: [T.BufferGeometry, number, number][] = [
    [new T.BoxGeometry(0.46, 0.05, 0.46), 0.025, 0x1b1512],
    [new T.CylinderGeometry(0.135, 0.19, 0.25, 12), 0.17, 0xff5a12],
    [new T.CylinderGeometry(0.09, 0.135, 0.18, 12), 0.385, 0xfff4e2],
    [new T.CylinderGeometry(0.035, 0.09, 0.24, 12), 0.595, 0xff5a12],
  ]
  return mergeGeometries(
    parts.map(([geo, y, hex]) => {
      geo.translate(0, y, 0)
      const color = new T.Color(hex)
      const count = geo.attributes.position.count
      geo.setAttribute(
        'color',
        new T.Float32BufferAttribute(Array(count).fill([color.r, color.g, color.b]).flat(), 3),
      )
      return geo
    }),
  )
}

// Built along x with the tractor at the positive end, matching the collision spans.
function buildLorry(paint: string, name: string) {
  const g = new T.Group()
  const steel = matte(0x2c2622),
    rubber = matte(0x14100e),
    chrome = matte(0xb9b0a2),
    cab = matte(0xe9e1d0),
    glass = matte(0x1d2a33),
    amber = new T.MeshBasicMaterial({ color: 0xffa51e }),
    red = new T.MeshBasicMaterial({ color: 0xff2a1a })
  const { opening, tractor, axles } = lorry
  const tail = -opening - axles
  const side = matte(0xffffff)
  side.map = texture(1024, 180, (c) => {
    c.fillStyle = paint
    c.fillRect(0, 0, 1024, 180)
    for (let x = 0; x < 1024; x += 16) {
      c.fillStyle = '#0003'
      c.fillRect(x, 0, 6, 180)
      c.fillStyle = '#fff2'
      c.fillRect(x + 7, 0, 3, 180)
    }
    c.fillStyle = '#fff3d6'
    c.font = 'italic 900 112px Barlow, sans-serif'
    c.textAlign = 'center'
    c.fillText(name, 512, 129, 900)
  })
  const front = 6.9
  const length = front - tail,
    middle = (front + tail) / 2
  // The sill sits two metres up, so every car in the garage fits below it.
  box(g, matte(paint), length, 2.7, 2.5, middle, 3.66, 0)
  for (const z of [-1, 1]) {
    const panel = plane(g, side, length, 2.7, middle, 3.66, z * 1.262)
    if (z < 0) panel.rotation.y = Math.PI
    box(g, steel, length, 0.26, 0.24, middle, 2.16, z * 1.1)
    for (let x = tail + 0.5; x < front; x += 1.45) box(g, amber, 0.24, 0.09, 0.05, x, 2.14, z * 1.24)
  }
  // Hazard stripes mark where the opening starts and ends.
  const stripes = new T.MeshBasicMaterial({
    map: texture(64, 256, (c) => {
      c.fillStyle = '#ffc21a'
      c.fillRect(0, 0, 64, 256)
      c.strokeStyle = '#17110b'
      c.lineWidth = 26
      for (let y = -64; y < 320; y += 64) {
        c.beginPath()
        c.moveTo(-10, y + 60)
        c.lineTo(74, y)
        c.stroke()
      }
    }),
  })
  for (const x of [-opening - 0.14, opening + 0.14]) box(g, stripes, 0.28, 1.65, 2.44, x, 1.2, 0)
  box(g, steel, axles - 0.5, 0.7, 1.3, tail + axles / 2, 1.55, 0)
  const wheel = (x: number) => {
    for (const z of [-0.98, 0.98]) {
      disk(g, rubber, 0.52, 0.5, x, 0.52, z)
      disk(g, chrome, 0.27, 0.53, x, 0.52, z)
    }
  }
  for (const x of [-5.45, -6.65, -7.85]) wheel(x)
  for (const x of [5.75, 6.95, 9.75]) wheel(x)
  const nose = opening + tractor
  box(g, steel, tractor - 0.5, 0.42, 1.1, opening + tractor / 2, 0.95, 0)
  box(g, cab, 2.9, 1.5, 2.46, nose - 1.5, 1.65, 0)
  box(g, cab, 2.35, 1.35, 2.4, nose - 1.72, 3.05, 0)
  box(g, glass, 0.08, 0.98, 2.1, nose - 0.52, 2.98, 0)
  for (const z of [-1, 1]) {
    box(g, glass, 1.15, 0.8, 0.04, nose - 1.35, 2.95, z * 1.21)
    box(g, chrome, 0.1, 0.3, 0.46, nose - 0.02, 1.32, z * 0.86)
    box(g, chrome, 1.5, 0.62, 0.34, opening + 1.75, 0.92, z * 1.05)
    box(g, red, 0.08, 0.26, 0.5, tail - 0.02, 1.7, z * 0.85)
  }
  box(g, chrome, 0.1, 0.62, 1.2, nose - 0.02, 1.62, 0)
  box(g, steel, 0.24, 0.42, 2.44, nose + 0.02, 0.78, 0)
  batch(g)
  const beams = glow(0xffe9b8, 0.9)
  for (const z of [-0.86, 0.86]) plane(g, beams, 2.2, 1.4, nose + 0.12, 1.32, z).rotation.y = Math.PI / 2
  const flashers = glow(0xffa51e, 0)
  for (const x of [tail, -opening, opening, nose - 2.9])
    for (const z of [-1.3, 1.3]) plane(g, flashers, 1.7, 1.7, x, 2.14, z)
  const under = shadow.clone()
  under.opacity = 0.8
  plane(g, under, length + 5, 5.4, middle + 1.4, 0.03, 0, true)
  return { node: g, flashers }
}

// A broken-down car: bonnet up, engine bay open and all four indicators on.
function breakdown(paint: string, amber: T.Material) {
  const kit = new T.Group()
  const panel = plane(kit, matte(paint), 1.62, 0.98, 0, 1.36, -1.3)
  panel.rotation.x = -0.52
  plane(kit, flat(0x0d0c0f), 1.56, 0.94, 0, 0.99, -1.62, true)
  for (const x of [-0.86, 0.86]) for (const z of [-2.38, 2.36]) plane(kit, amber, 1.7, 1.7, x, 0.74, z)
  return kit
}
// The triangle a driver leaves on the road some metres before the car.
function warning() {
  const g = new T.Group()
  const outline = (r: number) =>
    [0, 1, 2].map(
      (i) => new T.Vector2(Math.sin((i * Math.PI * 2) / 3) * r, Math.cos((i * Math.PI * 2) / 3) * r),
    )
  const shape = new T.Shape(outline(0.52))
  shape.holes.push(new T.Path(outline(0.27).reverse()))
  mesh(g, new T.ShapeGeometry(shape), flat(0xf0231a), 0, 0.29, 0)
  box(g, matte(0x1b1512), 0.5, 0.03, 0.24, 0, 0.02, 0.02)
  return g
}
// A fallen branch across one lane, leaves and all.
function fallen(seed: number, leaves: T.Material) {
  const g = new T.Group()
  const bark = matte(0x5d4631)
  const stick = (from: T.Vector3, to: T.Vector3, r: number) => {
    const span = to.clone().sub(from)
    const o = mesh(g, new T.CylinderGeometry(r * 0.55, r, span.length(), 8), bark)
    o.position.copy(from).addScaledVector(span, 0.5)
    o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), span.normalize())
  }
  const way = seed % 2 ? 1 : -1
  stick(new T.Vector3(-1.9 * way, 0.15, 0.25), new T.Vector3(0.3 * way, 0.22, 0), 0.15)
  stick(new T.Vector3(0.3 * way, 0.22, 0), new T.Vector3(1.8 * way, 0.42, -0.35), 0.1)
  for (let i = 0; i < 6; i++) {
    const x = (-0.9 + i * 0.48) * way
    const tip = new T.Vector3(
      x + 0.55 * way,
      0.45 + vary(seed + i) * 0.6,
      (i % 2 ? 1 : -1) * (0.6 + vary(i) * 0.4),
    )
    stick(new T.Vector3(x, 0.2, 0.05), tip, 0.045)
    for (const turn of [0, 1.4]) {
      const size = 1.25 + vary(seed * 3 + i) * 0.6
      const card = plane(g, leaves, size, size * 0.72, tip.x, tip.y * 0.7 + 0.16, tip.z * 0.8)
      card.rotation.set((vary(i + seed) - 0.5) * 0.7, turn + i, 0)
    }
  }
  return batch(g)
}

type Puff = {
  sprite: T.Sprite
  velocity: T.Vector3
  age: number
  life: number
  growth: number
  opacity: number
  weight: number
}
// A fixed pool of soft sprites for engine smoke, tyres, dust and spray.
class Puffs {
  group = new T.Group()
  private next = 0
  private pool: Puff[] = Array.from({ length: 110 }, () => {
    const sprite = new T.Sprite(
      new T.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false }),
    )
    sprite.visible = false
    this.group.add(sprite)
    return { sprite, velocity: new T.Vector3(), age: 0, life: 1, growth: 1, opacity: 1, weight: 0 }
  })
  emit(
    at: T.Vector3,
    velocity: [number, number, number],
    color: T.ColorRepresentation,
    { size = 1, life = 1, growth = 3, opacity = 0.5, weight = 0 },
  ) {
    const puff = this.pool[this.next++ % this.pool.length]
    puff.sprite.visible = true
    puff.sprite.position.copy(at)
    puff.sprite.scale.set(size, size, 1)
    puff.sprite.material.color.set(color)
    puff.sprite.material.rotation = this.next
    puff.velocity.set(...velocity)
    Object.assign(puff, { age: 0, life, growth, opacity, weight })
  }
  update(dt: number) {
    for (const puff of this.pool) {
      if (!puff.sprite.visible) continue
      puff.age += dt
      const t = puff.age / puff.life
      puff.sprite.visible = t < 1
      puff.velocity.multiplyScalar(Math.exp(-1.1 * dt))
      puff.velocity.y -= puff.weight * dt
      puff.sprite.position.addScaledVector(puff.velocity, dt)
      puff.sprite.scale.addScalar(puff.growth * dt)
      puff.sprite.material.opacity = puff.opacity * Math.min(1, t * 8) * (1 - t)
    }
  }
  clear() {
    for (const puff of this.pool) puff.sprite.visible = false
  }
}

const perRow = 5
export class DragWorld {
  private scene = new T.Scene()
  private camera = new T.PerspectiveCamera(58, 1, 0.2, 1900)
  private driver = new T.Group()
  // Everything that belongs to one particular race.
  private props = new T.Group()
  private puffs = new Puffs()
  private sparks = new Particles()
  private sparksAt = new T.Group()
  private templates: T.Group[]
  private rivals: RivalCars
  private tracks = new Map<TrackMap, Track>()
  private track!: Track
  private air?: Air
  private env: T.CanvasTexture
  private sun = new T.DirectionalLight()
  // Light bounced from the road behind keeps the backlit cars readable.
  private fill = new T.DirectionalLight()
  private sky = new T.HemisphereLight()
  private holes = potholes()
  private cone = coneGeometry()
  private coneSkin = new T.MeshLambertMaterial({ vertexColors: true })
  private lorries = [
    buildLorry('#a5351f', 'CALIXTRÃO CARGAS'),
    buildLorry('#1f5a72', 'REPRESA TRANSPORTES'),
  ]
  private blinker = glow(0xffa21c, 1)
  private race?: DragRace
  private civilians = new Map<Civilian | Broken, { car: T.Group; lamps?: T.Group; axles: T.Mesh[] }>()
  private face = batch(front(new T.Group()))
  private beam = glow(0xfff1d0, 0.95)
  private triangle = warning()
  private triangles = new Map<Broken, T.Group>()
  private leaves = new T.MeshBasicMaterial({
    map: art.canopy(),
    alphaTest: 0.42,
    side: T.DoubleSide,
    color: 0xb9c29a,
  })
  private foliage?: T.Group[]
  private branches = new Map<Branch, T.Group>()
  // The wheels of the traffic are part of one fixed mesh, so these turn in front of them.
  private rims = rimPair()
  private rim = new T.MeshLambertMaterial({ map: spokes(), alphaTest: 0.5, side: T.DoubleSide })
  private crossing = new Map<Lorry, ReturnType<typeof buildLorry>>()
  private pins?: { mesh: T.InstancedMesh; rows: Cones[] }
  private oncoming: T.Group[] = []
  private grid: { bot: Bot; car: ReturnType<RivalCars['get']>; tag: T.Sprite }[] = []
  private splashed = new Set<Runner>()
  private poses = new Map<Runner, { pitch: number; roll: number; grounded: boolean }>()
  private clock = 0
  private budget = 0
  private tow?: TowTruck
  private rescued?: { scene: Scene; time: number; drops: number }
  private chase: Chase
  private chased?: number
  private fov = 58
  private height = 0
  private swing = 0
  // Where the player left the road, and where the camera was then.
  private ledge?: { s: number; side: number; eye: T.Vector3; focus: T.Vector3 }
  private focus = new T.Vector3()
  private sway = 0
  private lean = 0
  private bank = 0
  private squat = 0

  constructor(
    private display: Display,
    private players: Players,
  ) {
    const env = texture(512, 256, () => {})
    env.mapping = T.EquirectangularReflectionMapping
    this.env = env
    this.chase = new Chase(env)
    this.templates = trafficTemplates(env)
    this.rivals = new RivalCars(players, this.templates, env)
    this.fill.position.set(0.5, 0.75, 1)
    this.sparksAt.add(this.sparks.lines)
    this.scene.add(
      this.sky,
      this.sun,
      this.fill,
      this.driver,
      this.props,
      this.puffs.group,
      this.sparksAt,
    )
  }
  prepare(race: DragRace) {
    return this.rivals.prepare(race)
  }

  // Take the light, the haze and the reflections from the map.
  private dress(air: Air) {
    if (this.air === air) return
    this.air = air
    this.scene.fog = new T.FogExp2(air.haze, air.density)
    this.scene.background = air.haze
    this.sun.position.copy(air.sun)
    for (const [light, [color, strength]] of [
      [this.sun, air.key],
      [this.fill, air.fill],
    ] as const) {
      light.color.set(color)
      light.intensity = strength
    }
    this.sky.color.set(air.dome[0])
    this.sky.groundColor.set(air.dome[1])
    this.sky.intensity = air.dome[2]
    reflect(this.env, air)
  }
  // Lay out a new race. Heavy pieces are shared between retries.
  private setup(r: DragRace) {
    this.race = r
    this.props.clear()
    this.civilians.clear()
    this.crossing.clear()
    this.triangles.clear()
    this.branches.clear()
    this.splashed.clear()
    this.poses.clear()
    this.puffs.clear()
    this.height = deck(r.map, r.s) ?? 0
    this.ledge = undefined
    this.shaken = -1
    this.clock = this.swing = this.sway = this.lean = this.squat = this.budget = this.bank = 0
    this.fov = 58
    this.rescued = this.chased = undefined
    this.camera.clearViewOffset()
    let track = this.tracks.get(r.map)
    if (!track) {
      if (isTouge(r.map)) track = buildTouge(r.map)
      else if (isHighway(r.map)) track = buildHighway(r.map)
      else throw new Error('No scenery for ' + r.map.id)
      this.tracks.set(r.map, track)
    }
    this.track = track
    this.dress(track.air)
    this.props.add(track.root)

    const rows: Cones[] = []
    let used = 0
    for (const o of r.obstacles) {
      if (o.kind === 'hole') {
        const size = 2.5 + vary(o.id) * 0.5
        const p = spot(r.map, o.s, lane(o.lane))
        const y = 0.014 + (deck(r.map, o.s) ?? 0)
        const hole = plane(this.props, this.holes[o.id % 3], size, size * 0.95, p.x, y, p.z, true)
        hole.rotation.z = p.yaw + Math.floor(vary(o.id + 5) * 4) * (Math.PI / 2)
      } else if (o.kind === 'cones') rows.push(o)
      else if (o.kind === 'lorry') {
        const truck = this.lorries[used++ % this.lorries.length]
        truck.node.rotation.y = spot(r.map, o.s).yaw + (o.dir > 0 ? 0 : Math.PI)
        this.crossing.set(o, truck)
        this.props.add(truck.node)
      } else if (o.kind === 'branch') {
        this.foliage ??= [1, 2, 3].map((seed) => fallen(seed, this.leaves))
        const branch = this.foliage[o.id % 3].clone()
        this.branches.set(o, branch)
        this.props.add(branch)
      } else {
        const car = this.templates[o.color * 3 + o.model].clone()
        let lamps: T.Group | undefined
        if (o.kind === 'broken') {
          car.add(breakdown(trafficPaints[o.color], this.blinker), this.face.clone())
          const triangle = this.triangle.clone()
          this.triangles.set(o, triangle)
          this.props.add(triangle)
        } else if (o.oncoming) {
          car.add(this.face.clone())
          for (const side of [-1, 1]) plane(car, this.beam, 1.5, 1.05, side * 0.74, 0.7, -2.44)
        } else if (o.swerve !== undefined) {
          lamps = new T.Group()
          const side = Math.sign(lane(o.swerve) - o.x)
          plane(lamps, this.blinker, 1.9, 1.9, side * 0.88, 0.76, 2.36)
          plane(lamps, this.blinker, 1.3, 1.3, side * 1.06, 0.7, 0).rotation.y = Math.PI / 2
          car.add(lamps)
        }
        const axles = [-1.45, 1.47].map((z) => mesh(car, this.rims, this.rim, 0, 0.38, z))
        this.civilians.set(o, { car, lamps, axles })
        this.props.add(car)
      }
    }
    this.pins?.mesh.dispose()
    const pins = new T.InstancedMesh(this.cone, this.coneSkin, Math.max(1, rows.length * perRow))
    pins.count = rows.length * perRow
    pins.frustumCulled = false
    this.pins = { mesh: pins, rows }
    rows.forEach((_, i) => this.standCones(i))
    this.props.add(pins)

    // Traffic on the other carriageway turns around before the broken bridge.
    this.oncoming = Array.from({ length: 7 }, (_, i) => {
      const car = this.templates[(i % 7) * 3 + (i % 3)].clone()
      car.visible = !!r.map.jump
      this.props.add(car)
      return car
    })
    this.grid = r.bots.map((bot) => {
      const car = this.rivals.get(bot.model)
      // The low sun would pick out every facet of the simplified bodywork.
      car.node.traverse((o) => {
        if (o instanceof T.Mesh && o.material.name === 'paint') {
          o.material.roughness = 0.55
          o.material.metalness = 0.32
        }
      })
      const tag = marker(bot.name.toUpperCase(), bot.marker)
      this.props.add(car.node, tag)
      return { bot, car, tag }
    })
  }

  private pose = new T.Object3D()
  private standCones(row: number, time = 0) {
    const { mesh: pins, rows } = this.pins!
    const o = rows[row]
    const r = this.race!
    const struck = o.hit.size ? Math.min(...o.hit.values()) : undefined
    const age = struck === undefined ? 0 : Math.max(0, time - struck)
    for (let i = 0; i < perRow; i++) {
      const seed = o.id * 7 + i
      const offset = (i - (perRow - 1) / 2) * 0.68
      const { position, rotation } = this.pose
      let along = o.s - (i % 2) * 0.5,
        across = lane(o.lane) + offset
      const floor = r.map.touge ? deck(r.map, along)! : 0
      position.y = floor
      rotation.set(0, vary(seed), 0)
      if (age) {
        // Ballistic flight, then a short roll along the asphalt.
        const vy = 5 + vary(seed) * 5
        const airtime = (2 * vy) / 9.81
        const t = Math.min(age, airtime)
        const slide = 1 - Math.exp(-Math.max(0, age - airtime) * 2.4)
        const ahead = 17 + vary(seed + 1) * 15
        across += (offset + vary(seed + 2) - 0.5) * 4.2 * (t + slide * 0.35)
        along += ahead * (t + slide * 0.35)
        position.y = floor + Math.max(0.12, vy * t - 4.905 * t * t)
        const spin = (t + slide * 0.5) * (7 + vary(seed + 3) * 9)
        rotation.set(age > airtime ? Math.PI / 2 : spin, spin * 0.7, age > airtime ? 0 : spin * 0.4)
      }
      const p = spot(r.map, along, across)
      position.x = p.x
      position.z = p.z
      this.pose.updateMatrix()
      pins.setMatrixAt(row * perRow + i, this.pose.matrix)
    }
    pins.instanceMatrix.needsUpdate = true
  }

  private obstacles(r: DragRace) {
    const time = r.time
    const blink = Math.floor(time * 6.4) % 2 === 0
    this.blinker.opacity = blink ? 1 : 0.04
    for (const [o, { car, lamps, axles }] of this.civilians) {
      const ahead = o.s - r.s
      car.visible = ahead > -30 && ahead < 900
      if (!car.visible) continue
      const parked = o.kind === 'broken'
      let x = parked ? lane(o.lane) : civilianX(o, time)
      let turn = parked ? 0 : -(civilianX(o, time + 0.05) - x) * 0.64
      if (o.struck !== undefined) {
        const t = 1 - Math.exp(-(time - o.struck) * 2.6)
        const side = o.id % 2 ? 1 : -1
        turn += t * side * 1.15
        x += t * side * 0.7
      }
      const p = spot(r.map, o.s, x)
      car.position.set(p.x, deck(r.map, o.s) ?? 0, p.z)
      // The left half of the mountain road faces the other way.
      const facing = parked ? o.lane === 0 : o.oncoming
      const pitch = r.map.touge ? grade(r.map, o.s) : 0
      car.rotation.set(facing ? -pitch : pitch, p.yaw + turn + (facing ? Math.PI : 0), 0, 'YXZ')
      for (const axle of axles) {
        axle.visible = Math.abs(ahead) < 80
        // Slower than the real thing, which would seem to stand still or run backwards on screen.
        axle.rotation.x = ((facing ? 1 : -1) * o.s * 0.9) % (Math.PI * 2)
      }
      if (lamps && !parked) lamps.visible = o.signal !== undefined
    }
    for (const [o, triangle] of this.triangles) {
      const s = o.s - 17
      const near = r.racers.some((q) => Math.abs(q.s - s) < 2.4 && Math.abs(q.x - lane(o.lane)) < 1.3)
      // Run over, it stays flat on the road.
      if (near) triangle.userData.flat = true
      const p = spot(r.map, s, lane(o.lane))
      triangle.position.set(p.x, deck(r.map, s) ?? 0, p.z)
      triangle.rotation.set(triangle.userData.flat ? -1.5 : 0, p.yaw, 0, 'YXZ')
    }
    for (const [o, branch] of this.branches) {
      const away = Math.abs(o.s - r.s)
      branch.visible = away < 420
      if (!branch.visible) continue
      const age = o.hit.size ? Math.max(0, time - Math.min(...o.hit.values())) : 0
      const thrown = 1 - Math.exp(-age * 2.2)
      const side = o.id % 2 ? 1 : -1
      const s = o.s + thrown * 15
      const p = spot(r.map, s, lane(o.lane) + side * thrown * 1.7)
      const hop = Math.max(0, 5.2 * age - 9.81 * age * age * 0.5) * 0.6
      branch.position.set(p.x, (deck(r.map, s) ?? 0) + hop, p.z)
      branch.rotation.set(
        hop * 0.7,
        p.yaw + (vary(o.id) - 0.5) * 0.7 + side * thrown * 2.1,
        hop * 0.5,
        'YXZ',
      )
    }
    for (const [o, { node, flashers }] of this.crossing) {
      node.visible = Math.abs(o.s - r.s) < 1000
      const p = spot(r.map, o.s, lorryX(o, time))
      node.position.set(p.x, 0, p.z)
      flashers.opacity = o.start !== undefined && blink ? 0.85 : 0
    }
    this.pins!.rows.forEach((o, i) => {
      if (o.hit.size && time - Math.min(...o.hit.values()) < 5) this.standCones(i, time)
    })
    this.flow(r, r.s, time)
  }
  // Traffic on the other carriageway, heading back to the grid.
  private flow(r: DragRace, near: number, time: number) {
    if (!r.map.jump) return
    const from = r.map.jump.bridge - 120
    this.oncoming.forEach((car, i) => {
      const span = from + 260
      const s = from - ((time * 27 + (i * span) / this.oncoming.length + vary(i) * 90) % span)
      car.visible = Math.abs(s - near) < 800
      const p = spot(r.map, s, -25 + (i % 2 ? 5.7 : 1.9))
      car.position.set(p.x, 0, p.z)
      car.rotation.y = Math.PI + p.yaw
    })
  }

  // Shared motion for the player and rivals: road angle, ramp, flight and wrecks.
  private seat(r: DragRace, racer: Runner, node: T.Object3D, dt: number) {
    const { map } = r
    let pose = this.poses.get(racer)
    if (!pose) this.poses.set(racer, (pose = { pitch: 0, roll: 0, grounded: true }))
    let pitch = 0
    if (racer.airborne) {
      const heading = Math.atan2(racer.climb, Math.max(16, racer.speed / 3.6))
      pitch = racer.out === 'water' ? -0.7 : heading * 0.75
    } else {
      const rear = deck(map, racer.s - 1.3) ?? racer.y
      const front = deck(map, racer.s + 1.3) ?? racer.y
      pitch = Math.atan2(front - rear, 2.6)
    }
    pose.pitch = approach(pose.pitch, pitch, racer.airborne ? 3.2 : 16, dt)
    const wreck = racer.out === 'crash' ? 1 - Math.exp(-(r.time - racer.ended!) * 2.8) : 0
    const side = racer.vx ? Math.sign(racer.vx) : racer.id % 2 ? 1 : -1
    if (!pose.roll && wreck) pose.roll = -side
    const yaw = -Math.atan2(racer.vx, Math.max(14, racer.speed / 3.6)) * 0.8 * (1 - wreck)
    if (racer.out === 'ravine') return this.topple(r, racer, node)
    const p = spot(map, racer.s, racer.x)
    node.position.set(p.x, racer.y + 0.005, p.z)
    node.rotation.set(
      pose.pitch,
      yaw + p.yaw + wreck * pose.roll * 1.05,
      racer.airborne
        ? Math.sin((r.time + racer.id) * 1.7) * 0.03
        : racer === r
          ? 0
          : pull(map, racer.s, racer.speed) * 0.03,
      'YXZ',
    )
  }

  // Off the brink the nose drops first. Then the car rolls down the slope and ends on its roof.
  private topple({ map, time }: DragRace, racer: Runner, node: T.Object3D) {
    const age = time - racer.ended!
    const side = Math.sign(racer.x)
    const roll = -side * (Math.PI + 0.16) * smooth((age - 0.15) / 1.9)
    const pitch = grade(map, racer.s) - 0.42 * smooth(age / 0.5) * (1 - smooth((age - 1) / 0.9))
    const yaw = -Math.atan2(racer.vx, Math.max(14, racer.speed / 3.6)) - side * 0.5 * smooth(age / 2)
    // It turns about its middle, not about the wheels.
    const p = spot(map, racer.s, racer.x + Math.sin(roll) * 0.6)
    node.position.set(p.x, racer.y + 0.72 * (1 - Math.cos(roll)), p.z)
    node.rotation.set(pitch, p.yaw + yaw, roll, 'YXZ')
  }

  private breath(r: DragRace, dt: number) {
    this.budget += dt
    const tick = this.budget > 0.028
    if (tick) this.budget = 0
    const at = new T.Vector3()
    const place = (racer: Runner, ahead: number, across: number, up: number) => {
      const p = spot(r.map, racer.s + ahead, racer.x + across)
      return at.set(p.x, racer.y + up, p.z)
    }
    for (const racer of r.racers) {
      if (Math.abs(racer.s - r.s) > 260) continue
      const nose = chassis[racer.model].halfLength - 0.75
      const forward = -racer.speed / 3.6
      const { yaw } = spot(r.map, racer.s)
      // Smoke and dust leave along the road, whichever way it points.
      const send = (x: number, y: number, z: number): [number, number, number] => [
        x * Math.cos(yaw) + z * Math.sin(yaw),
        y,
        z * Math.cos(yaw) - x * Math.sin(yaw),
      ]
      const jitter = () => Math.random() - 0.5
      if (tick && (racer.out === 'blown' || racer.out === 'crash')) {
        const fresh = r.time - racer.ended!
        const black = racer.out === 'blown'
        if (racer === r || fresh < 9)
          this.puffs.emit(
            place(racer, nose, jitter() * 0.9, 0.98),
            send(jitter() * 1.4, 2.3 + Math.random(), forward * 0.6),
            black ? (Math.random() < 0.25 ? 0x4a433c : 0x14110f) : 0x8e857a,
            {
              size: 0.9,
              life: black ? 1.9 : 1.2,
              growth: black ? 3.1 : 2.4,
              opacity: black ? 0.85 : 0.4,
            },
          )
      } else if (tick && racer.heat > 0.4 && !racer.out)
        this.puffs.emit(
          place(racer, nose, jitter() * 0.8, 0.96),
          send(jitter(), 1.3 + Math.random(), forward * 0.9),
          0xf4eee4,
          { size: 0.7, life: 1.05, growth: 2.3, opacity: 0.24 + (racer.heat - 0.4) * 1.1 },
        )
      const launch = r.launched && r.time < 1.1 && racer.traction !== 1
      if (tick && launch)
        for (const side of [-0.75, 0.75])
          this.puffs.emit(
            place(racer, -1.45, side, 0.3),
            send(side * 1.8, 0.8, forward * 0.2 + 2.6),
            0xf1e4cf,
            {
              size: 0.8,
              life: 1.1,
              growth: 3,
              opacity: racer.traction < 0.95 ? 0.6 : 0.3,
            },
          )
      const pose = this.poses.get(racer)
      if (pose && pose.grounded === racer.airborne) {
        pose.grounded = !racer.airborne
        if (pose.grounded)
          for (let i = 0; i < 12; i++)
            this.puffs.emit(
              place(racer, jitter() * 3, jitter() * 2.4, 0.2),
              send(jitter() * 9, 1.4 + Math.random(), forward * 0.55),
              0xe8cfa6,
              { size: 0.9, life: 0.9, growth: 4.5, opacity: 0.5 },
            )
      }
      // Earth and torn grass all the way down the slope.
      if (tick && racer.out === 'ravine' && racer.speed > 4) {
        const floor = deck(r.map, racer.s)! - slope(Math.abs(racer.x) - brink)
        if (racer.y - floor < 0.6 && racer.y > this.air!.water.level)
          for (const side of [-0.8, 0.8])
            this.puffs.emit(
              place(racer, jitter() * 3, side, 0.4),
              send(jitter() * 5, 2 + Math.random() * 3, forward * 0.5),
              side > 0 ? 0xb98a5e : 0x8d8a4a,
              { size: 0.9, life: 1.3, growth: 3.6, opacity: 0.7, weight: 3 },
            )
      }
      const { level: waterLevel } = this.air!.water
      if (racer.y < waterLevel + 0.5 && !this.splashed.has(racer)) {
        this.splashed.add(racer)
        for (let i = 0; i < 44; i++) {
          const a = Math.random() * Math.PI * 2,
            out = 1.5 + Math.random() * 4.5
          this.puffs.emit(
            place(racer, Math.sin(a) * 2, Math.cos(a), waterLevel + 0.2 - racer.y),
            [Math.cos(a) * out, 6 + Math.random() * 10, Math.sin(a) * out],
            i % 3 ? 0xfff0d2 : 0xc9d4cf,
            { size: 0.7 + Math.random(), life: 1.5, growth: 2.2, opacity: 0.85, weight: 13 },
          )
        }
      }
    }
    for (const o of this.branches.keys())
      for (const [id, when] of o.hit) {
        if (this.clock - when > 0.1 || when <= this.shaken) continue
        this.shaken = when
        const racer = r.racers.find((q) => q.id === id)!
        for (let i = 0; i < 26; i++) {
          const p = spot(r.map, racer.s + 1.6, racer.x + (Math.random() - 0.5) * 2.6)
          at.set(p.x, racer.y + 0.4 + Math.random() * 0.7, p.z)
          const pace = -(racer.speed / 3.6) * (0.35 + Math.random() * 0.5)
          const aside = (Math.random() - 0.5) * 7
          this.puffs.emit(
            at,
            [
              aside * Math.cos(p.yaw) + pace * Math.sin(p.yaw),
              2.5 + Math.random() * 4,
              pace * Math.cos(p.yaw) - aside * Math.sin(p.yaw),
            ],
            [0x5d7a2a, 0x87a03c, 0x3f5a1e][i % 3],
            { size: 0.24 + Math.random() * 0.2, life: 1.5, growth: 0, opacity: 1, weight: 7 },
          )
        }
      }
    this.puffs.update(dt)
  }
  private shaken = -1

  render(r: DragRace, settings: Look, dt: number) {
    const player = this.players.get(settings.car)
    if (!player) return
    if (this.race !== r) this.setup(r)
    if (player.node.parent !== this.driver) this.driver.clear().add(player.node)
    // Effects follow race time, so they slow down with the jump and hold on pause.
    const step = clamp(r.time - this.clock, 0, 0.1)
    this.clock = r.time
    const still = settings.reduced
    const { track } = this
    track.update(r.time)
    track.detail?.(settings.quality)
    if (track.sunlight) this.sun.intensity = track.air.key[1] * (still ? 0.8 : track.sunlight(r.s))
    this.obstacles(r)

    player.flare.opacity = r.boosting ? 0.8 + 0.2 * Math.random() : 0
    player.lamps.opacity = r.out ? 1.9 : 0.8
    // The nose dips when the drive lets go and rises when it bites.
    const pushing = r.throttle && r.cut <= 0
    const nose = !pushing ? (r.speed < 5 ? 0 : -0.013) : r.boosting ? 0.024 : 0.012
    this.squat = approach(this.squat, still ? 0 : nose, 14, dt)
    const bend = pull(r.map, r.s, r.speed)
    this.lean = approach(this.lean, clamp(r.vx / 10, -1, 1) * 0.05 + bend * 0.045, 9, dt)
    const steering = -r.vx * 0.016 - curvature(r.map, r.s) * 16
    const braking = r.braking || r.out !== undefined
    player.drive(
      r.s / player.node.scale.x,
      steering,
      braking,
      this.squat,
      this.lean,
      r.speed,
      still || r.airborne || r.outcome ? undefined : r.time,
    )
    this.seat(r, r, player.node, step)

    const detail = [10, 14, 20][settings.quality]
    for (const { bot, car, tag } of this.grid) {
      const away = bot.s - r.s
      car.node.visible = Math.abs(away) < 500
      this.seat(r, bot, car.node, step)
      car.update(bot, Math.abs(away), detail, still || bot.airborne || bot.out ? undefined : r.time)
      tag.visible = away > -2 && away < 170 && !bot.out
      const wide = 0.68 * clamp(1.5 + away * 0.062, 1.7, 9)
      tag.scale.set(wide, wide * 0.375, 1)
      tag.position.copy(car.node.position)
      tag.position.y += 1.75 + wide * 0.19
    }
    this.breath(r, step)
    const middle = spot(r.map, r.s)
    this.sparksAt.position.set(middle.x, r.y, middle.z)
    this.sparksAt.rotation.y = middle.yaw
    this.sparks.render(r, still, 0, 0)
    this.shoot(r, settings, dt)

    // A flying car leaves its painted shadow and reflections behind.
    const cast = this.shadows(r, player)
    for (const o of cast) o.visible = false
    this.display.draw(this.scene, this.camera, settings.quality)
    // The garage and the other races share these parts.
    for (const o of cast) o.visible = true
  }
  // The scene that plays while the results are on screen.
  epilogue(r: DragRace, settings: Look, dt: number) {
    const player = this.players.get(settings.car)
    if (!player || this.race !== r) return
    if (r.out) this.rescue(r, player, settings, dt)
    else this.flee(r, player, settings, dt)
  }
  // By now the road is closed: only the player's car is left.
  private vacate() {
    for (const { car } of this.civilians.values()) car.visible = false
    for (const { node } of this.crossing.values()) node.visible = false
    for (const o of [...this.triangles.values(), ...this.branches.values()]) o.visible = false
    this.sun.intensity = this.track.air.key[1]
    for (const { car, tag } of this.grid) car.node.visible = tag.visible = false
    this.pins!.mesh.visible = false
    this.sparks.lines.visible = false
  }
  // Crossing the line attracts company, and the place decides whose.
  private flee(r: DragRace, player: PlayerCar, settings: Look, dt: number) {
    const { chase } = this
    if (this.chased === undefined) {
      this.vacate()
      this.puffs.clear()
      // The scene runs through the whole course, over the same asphalt.
      for (const o of this.props.children)
        if (o instanceof T.Mesh && this.holes.includes(o.material)) o.visible = false
      chase.start(r.position, player, settings.car)
      this.props.add(chase.node)
      this.chased = 0
    }
    const time = (this.chased = settings.reduced ? Chase.settled : this.chased + dt)
    const rolled = chase.stage(r.map, time, player.node)
    this.track.update(r.time + time)
    this.flow(r, chase.at, r.time + time)
    player.flare.opacity = 0
    player.lamps.opacity = 0.8
    player.drive(rolled / player.node.scale.x, 0, false)
    chase.film(r.map, time, this.camera)
    this.display.draw(this.scene, this.camera, settings.quality)
  }
  // After a lost race the tow truck comes for the car.
  private rescue(r: DragRace, player: PlayerCar, settings: Look, dt: number) {
    this.tow ??= new TowTruck(glowTex, this.env)
    if (!this.rescued) {
      const sunk = r.out === 'water'
      const twist = r.out === 'crash' ? (this.poses.get(r)?.roll ?? 1) * 1.05 : 0
      const { s, side } =
        r.out === 'ravine'
          ? (this.ledge ?? { s: r.s, side: Math.sign(r.x) })
          : { s: r.s, side: undefined }
      this.rescued = { scene: { map: r.map, s, x: r.x, twist, sunk, side }, time: 0, drops: 0 }
      this.vacate()
      this.props.add(this.tow.node)
    }
    const { rescued, tow } = this
    rescued.time = settings.reduced ? TowTruck.settled : rescued.time + dt
    const { scene, time } = rescued
    const now = r.time + time
    this.track.update(now)
    this.flow(r, r.s, now)
    const rolled = tow.stage(scene, time, player.node)
    player.flare.opacity = 0
    player.lamps.opacity = 0.35
    player.drive(-rolled / player.node.scale.x, 0, false)
    tow.film(scene, time, this.camera)
    this.trail(r, player.node.position, rescued, dt)
    // The painted shadow belongs to a car standing on the road.
    const cast = this.shadows(r, player, true)
    for (const o of cast) o.visible = false
    this.display.draw(this.scene, this.camera, settings.quality)
    for (const o of cast) o.visible = true
  }
  // Leftover smoke, or water running out of the car.
  private trail(r: DragRace, at: T.Vector3, rescued: { time: number; drops: number }, dt: number) {
    const { time } = rescued
    const waterLevel = this.air!.water.level
    rescued.drops += dt
    if (rescued.drops > 0.05) {
      rescued.drops = 0
      const near = () => Math.random() - 0.5
      if (r.out === 'water') {
        const from = at.clone().add(new T.Vector3(near() * 1.8, 0.2, near() * 3.6))
        const look = { size: 0.16, life: 1.3, growth: 0.25, opacity: 0.8, weight: 12 }
        if (time < 10 && at.y > waterLevel) this.puffs.emit(from, [0, -0.5, 0], 0xe4f1f2, look)
        if (Math.abs(at.y - waterLevel) < 1.6)
          for (let i = 0; i < 4; i++) {
            const a = Math.random() * Math.PI * 2
            this.puffs.emit(
              at
                .clone()
                .setY(waterLevel + 0.15)
                .add(new T.Vector3(Math.cos(a) * 1.4, 0, Math.sin(a) * 2.6)),
              [Math.cos(a) * 1.6, 2 + Math.random() * 3, Math.sin(a) * 1.6],
              0xfff0d2,
              { size: 0.6, life: 1.1, growth: 1.8, opacity: 0.7, weight: 9 },
            )
          }
      } else if (r.out === 'ravine') {
        // Dust under the car while the cable drags it up the slope.
        if (time > 0.4 && time < 3.6)
          this.puffs.emit(
            at.clone().add(new T.Vector3(near() * 2, 0.2, near() * 2)),
            [near() * 2, 0.8, near() * 2],
            0xc09a6c,
            { size: 0.7, life: 1.5, growth: 1.9, opacity: 0.5 },
          )
      } else if (time < 7) {
        const black = r.out === 'blown'
        const from = at.clone().add(new T.Vector3(near() * 0.6, 1, near() * 0.6))
        const look = {
          size: 0.6,
          life: 1.8,
          growth: 1.5,
          opacity: (black ? 0.55 : 0.3) * (1 - time / 7),
        }
        this.puffs.emit(from, [near() * 0.6, 1.5, near() * 0.6], black ? 0x1c1815 : 0x9a9186, look)
      }
    }
    this.puffs.update(dt)
  }
  private shadows(r: DragRace, player: PlayerCar, lifted = r.airborne) {
    const { flare, lamps, fx } = player
    const list = lifted
      ? fx.children.filter((o) => o instanceof T.Mesh && o.material !== flare && o.material !== lamps)
      : []
    for (const { bot, car } of this.grid)
      if (bot.airborne)
        list.push(...car.node.children.filter((o) => o instanceof T.Mesh && o.material === shadow))
    return list
  }

  private shoot(r: DragRace, settings: Look, dt: number) {
    const { camera } = this
    const { map } = r
    camera.aspect = innerWidth / innerHeight
    if (r.out === 'ravine') return this.overlook(r)
    const still = settings.reduced,
      portrait = camera.aspect < 1,
      high = settings.camera === 1
    const flying = r.airborne && !still
    const drowned = r.out === 'water'
    const age = r.time - r.jolt
    const strike = r.impact ? r.time - r.impact.time : Infinity
    const kick = still ? 0 : Math.exp(-age * 7) + 1.4 * Math.exp(-strike * 5)
    const buzz = still ? 0 : kick * 0.16 + (r.boosting ? 0.02 : 0) + (r.heat > 0.6 && !r.out ? 0.018 : 0)
    const shake = () => buzz * (Math.random() - 0.5)
    this.swing = approach(this.swing, flying && !drowned ? 1 : 0, 2.6, dt)
    this.sway = approach(this.sway, still ? 0 : r.vx * (portrait ? 0.012 : 0.026), 10, dt)
    this.height = approach(this.height, Math.max(r.y, -5.5), r.airborne ? 9 : 14, dt)
    this.fov = approach(
      this.fov,
      (portrait ? 68 : 56) + (still ? 0 : (r.speed - 120) * 0.034 + (r.boosting ? 6 : 0)),
      5,
      dt,
    )
    const back = (high ? 8.75 : 7.22) + (portrait ? 1.85 : 0) + kick * 0.3 + this.swing * 1.6
    const s = r.s - back
    let up = (high ? 4.1 : 2.67) - this.swing * 0.85
    // Duck below the trailer only when the car is about to go under it.
    for (const o of this.crossing.keys()) {
      const gap = o.s - s
      if (gap < -30 || gap > 46) continue
      const passed =
        o.hit.has(r.id) || underLorry(o, r.x, r.time, chassis[r.model].halfWidth) === 'under'
      if (!passed || r.out) continue
      const duck = gap > 0 ? smooth((46 - gap) / 34) : smooth((30 + gap) / 26)
      up = up + (1.28 - up) * duck
    }
    const bend = still ? 0 : pull(map, r.s, r.speed)
    this.bank = approach(this.bank, bend, 3, dt)
    const from = spot(map, s, r.x * 0.963 - this.sway + this.swing * 3.6 + shake())
    camera.position.set(from.x, this.height + up + shake() + kick * 0.12, from.z)
    const ahead = drowned ? 1 : 16 - this.swing * 11
    // Look into the bend, where the next hazard will come from.
    const target = spot(
      map,
      r.s + ahead,
      r.x * (0.78 + this.swing * 0.22) + this.sway * 2 + this.bank * (portrait ? 1.1 : 2.4),
    )
    this.focus.set(
      target.x,
      // Portrait screens lift the car clear of the dial and buttons.
      drowned
        ? Math.max(r.y, this.air!.water.level)
        : this.height + (high ? 0.33 : -0.26) - (portrait ? 2.3 : 0) + this.swing * 0.7,
      target.z,
    )
    camera.lookAt(this.focus)
    camera.rotateZ(still ? 0 : clamp(r.vx / 10, -1, 1) * 0.02 + this.bank * 0.03 - this.swing * 0.035)
    camera.fov = this.fov - this.swing * 5
    camera.updateProjectionMatrix()
  }
  // The camera keeps to the edge of the road, behind the car, and watches it go down.
  private overlook(r: DragRace) {
    const { camera, focus } = this
    const { map } = r
    this.ledge ??= {
      s: r.s,
      side: Math.sign(r.x),
      eye: camera.position.clone(),
      focus: focus.clone(),
    }
    const { side, eye } = this.ledge
    const age = r.time - r.ended!
    const along = r.s - 10
    const stop = spot(map, along, side * 7)
    camera.position.set(stop.x, deck(map, along)! + 3, stop.z).lerp(eye, 1 - smooth(age / 1.3))
    const car = spot(map, r.s, r.x)
    focus.set(car.x, r.y + 0.6, car.z).lerp(this.ledge.focus, 1 - smooth(age / 0.45))
    camera.lookAt(focus)
    camera.updateProjectionMatrix()
  }
}
