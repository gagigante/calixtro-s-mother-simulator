import * as T from 'three'
import { batch, box, disk, flat, glow, matte, mesh, plane, shadow, texture } from './models'
import { brink, deck, grade, slope, spot, type TrackMap } from './maps'
import { clamp, lane } from './simulation'

// The flatbed of the player's own garage collects the car after a lost race. The truck faces -z and its bed opens at +z.
const smooth = (t: number) => {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const during = (t: number, from: number, to: number) => smooth((t - from) / (to - from))

// The bed turns on this axle. Slid out and tilted, its tail just touches the road.
const pivot = { y: 0.92, z: 2.4 }
const top = 0.14
const slide = 2.8
const tail = 1.8 + slide
const tilt = Math.asin((pivot.y + top) / tail)
const foot = pivot.z + tail * Math.cos(tilt)
const seatAt = -1.4
// Where the car waits, measured from the truck.
const waiting = 9.6
// The crane hangs the car clear of the broken edge.
const overboard = 9
const edge = 5.8

const shots = {
  drag: { load: 8.8, leave: 11.6 },
  water: { load: 9.2, leave: 11.8 },
  // The truck stands across the road, so the cut comes before it has to turn.
  ravine: { load: 9.2, leave: 10.3 },
}
const timing = ({ sunk, side }: Scene) => shots[side ? 'ravine' : sunk ? 'water' : 'drag']

const flames = (c: CanvasRenderingContext2D, w: number, h: number, base: number, reach: number) => {
  for (const [color, scale] of [
    ['#ff3d14', 1],
    ['#ff9a1f', 0.72],
    ['#ffe27a', 0.42],
  ] as const) {
    c.fillStyle = color
    c.beginPath()
    c.moveTo(0, h)
    c.lineTo(0, h - base * scale)
    for (let i = 0; i < 7; i++) {
      const x = (i / 7) * w * 0.94
      const lick = reach * scale * (1 - i / 8) * (i % 2 ? 0.62 : 1)
      c.quadraticCurveTo(
        x + w * 0.03,
        h - base * scale - lick * 0.3,
        x + w * 0.13,
        h - base * scale - lick,
      )
      c.quadraticCurveTo(
        x + w * 0.09,
        h - base * scale - lick * 0.25,
        x + w * 0.14,
        h - base * scale * 0.8,
      )
    }
    c.lineTo(w, h)
    c.fill()
  }
}
const lettering = (w: number, h: number, size: number, lines: string[], fire = false) =>
  texture(w, h, (c) => {
    c.fillStyle = '#16101f'
    c.fillRect(0, 0, w, h)
    if (fire) flames(c, w, h, h * 0.1, h * 0.3)
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.lineJoin = 'round'
    lines.forEach((text, i) => {
      const px = i ? size * 0.74 : size
      const y = lines.length > 1 ? (i ? h * 0.68 : h * 0.3) : h * 0.53
      c.font = `italic 900 ${px}px 'Barlow Condensed', Barlow, sans-serif`
      c.lineWidth = px * 0.16
      c.strokeStyle = '#16101f'
      c.strokeText(text, w / 2, y, w * 0.94)
      c.fillStyle = i ? '#ffd257' : '#ffffff'
      c.fillText(text, w / 2, y, w * 0.94)
    })
  })

function build() {
  const node = new T.Group()
  const frame = new T.Group()
  node.add(frame)
  const paint = matte(0x5a2f96),
    steel = matte(0x3a3530),
    chrome = matte(0xc9cdd2),
    rubber = matte(0x14100e),
    glass = matte(0x1d2a33),
    trim = matte(0xff5a1c),
    red = flat(0xff2a1a)
  const signed = (...args: Parameters<typeof lettering>) =>
    new T.MeshBasicMaterial({ map: lettering(...args) })

  box(frame, steel, 0.95, 0.26, 7.9, 0, 0.72, -0.7)
  box(frame, paint, 2.3, 1.2, 2.15, 0, 1.24, -3.72)
  box(frame, paint, 2.12, 0.98, 1.62, 0, 2.28, -3.46)
  box(frame, glass, 1.9, 0.74, 0.06, 0, 2.3, -4.28)
  box(frame, chrome, 2.36, 0.34, 0.24, 0, 0.6, -4.84)
  box(frame, chrome, 1.25, 0.5, 0.06, 0, 1.2, -4.81)
  const door = signed(512, 256, 88, ["VALDECYR'S", 'CUSTOM'], true)
  for (const side of [-1, 1]) {
    box(frame, glass, 0.04, 0.62, 1.12, side * 1.07, 2.32, -3.42)
    const panel = plane(frame, door, 2.12, 1.06, side * 1.156, 1.28, -3.72)
    panel.rotation.y = (side * Math.PI) / 2
    box(frame, chrome, 0.12, 0.42, 0.2, side * 1.26, 2.2, -4.2)
    box(frame, trim, 0.1, 0.1, 6.2, side * 0.62, 0.72, 0.4)
    disk(frame, chrome, 0.09, 2.3, side * 0.98, 1.95, -2.52, false).rotation.x = 0
    for (const z of [-3.75, 1.35, 2.45]) {
      disk(frame, rubber, 0.48, z > 0 ? 0.5 : 0.3, side * 0.95, 0.48, z, true)
      disk(frame, chrome, 0.2, z > 0 ? 0.53 : 0.33, side * 0.95, 0.48, z, true)
    }
    box(frame, red, 0.34, 0.14, 0.05, side * 0.86, 0.62, 3.28)
  }
  // The mast stands between the cab and the bed.
  disk(frame, steel, 0.17, 2.1, 0, 1.9, -2.36, false).rotation.x = 0
  batch(frame)
  plane(node, shadow, 6, 12.5, 0, 0.018, -0.6, true)
  const beams = glow(0xffe9b8, 0.85)
  for (const side of [-1, 1]) plane(node, beams, 1.5, 1, side * 0.86, 1.05, -4.9)
  // A lit sign over the cab reads from both ends.
  const sign = signed(768, 160, 118, ["VALDECYR'S CUSTOM"])
  box(node, paint, 2.2, 0.5, 0.2, 0, 3.05, -3.5)
  plane(node, sign, 2.1, 0.44, 0, 3.05, -3.39)
  plane(node, sign, 2.1, 0.44, 0, 3.05, -3.61).rotation.y = Math.PI
  const beacons = [-0.8, 0.8].map((x) => {
    const light = new T.Sprite(new T.SpriteMaterial({ ...spriteLook, color: 0xffa51e }))
    light.position.set(x, 3.44, -3.5)
    light.scale.set(1.5, 1.5, 1)
    box(node, flat(0xffb43a), 0.34, 0.18, 0.24, x, 3.39, -3.5)
    node.add(light)
    return light
  })

  const hinge = new T.Group()
  hinge.position.set(0, pivot.y, pivot.z)
  hinge.rotation.order = 'YXZ'
  const bed = new T.Group()
  hinge.add(bed)
  node.add(hinge)
  const planks = new T.Group()
  bed.add(planks)
  box(planks, steel, 2.46, 0.12, 6.4, 0, 0.07, -1.4)
  box(planks, chrome, 2.3, 0.02, 6.2, 0, 0.13, -1.4)
  box(planks, paint, 2.3, 1.05, 0.1, 0, 0.66, -4.52)
  const skirt = signed(1536, 128, 104, ["VALDECYR'S CUSTOM  ·  GUINCHO"])
  for (const side of [-1, 1]) {
    box(planks, trim, 0.09, 0.16, 6.4, side * 1.2, 0.15, -1.4)
    const strip = plane(planks, skirt, 5.6, 0.44, side * 1.25, -0.1, -1.5)
    strip.rotation.y = (side * Math.PI) / 2
  }
  batch(planks)
  // Tail board facing the car.
  plane(bed, signed(768, 340, 170, ["VALDECYR'S", 'CUSTOM'], true), 2.2, 0.96, 0, 0.67, -4.46)

  const rod = () => mesh(node, new T.BoxGeometry(1, 1, 1), steel)
  return { node, hinge, bed, beacons, arm: rod(), boom: rod(), cable: rod(), paint, trim }
}
const spriteLook = { transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false }

const axis = new T.Vector3(0, 0, 1)
// Lay a bar between two points of the truck.
function stretch(bar: T.Mesh, a: T.Vector3, b: T.Vector3, thick: number) {
  const span = b.clone().sub(a)
  const length = Math.max(0.01, span.length())
  bar.position.copy(a).addScaledVector(span, 0.5)
  bar.quaternion.setFromUnitVectors(axis, span.divideScalar(length))
  bar.scale.set(thick, thick, length)
}

export type Scene = {
  map: TrackMap
  // Where the car stopped, how far it had spun and what ended the race.
  s: number
  x: number
  twist: number
  // Hoisted out of the reservoir, or from the ravine on this side of the road.
  sunk: boolean
  side?: number
}
type Pose = { position: T.Vector3; yaw: number; pitch: number; roll: number }

// Lane of the way back: the other carriageway, or the oncoming lane of the mountain road.
const homeward = (map: TrackMap) => (map.touge ? lane(1) : -30.7)

export class TowTruck {
  private parts = build()
  node = this.parts.node
  private spin = new T.Quaternion()
  private euler = new T.Euler(0, 0, 0, 'YXZ')
  private focus = new T.Vector3()

  constructor(glowing: T.Texture) {
    for (const light of this.parts.beacons) light.material.map = glowing
  }
  // The car is already aboard at this point, which makes a good still.
  static settled = 9

  // Place the truck and the car for a moment of the scene. Returns how far the car's wheels rolled.
  stage(scene: Scene, time: number, car: T.Object3D) {
    const { map, sunk, side } = scene
    const { load, leave } = timing(scene)
    const craned = sunk || !!side
    const blink = Math.sin(time * 9)
    this.parts.beacons.forEach(
      (light, i) => (light.material.opacity = Math.max(0.08, i ? blink : -blink)),
    )
    const touring = time >= leave
    const away = Math.max(0, time - load)
    // Work from ahead of the car, or from behind when the road ends there.
    const { lip, gap } = map.jump ?? { lip: Infinity, gap: 0 }
    const dir = !sunk && (scene.s + 50 < lip || scene.s > lip + gap) ? 1 : -1
    this.dir = dir
    if (touring) this.tour(map, scene, time - leave)
    else if (side) {
      this.site(scene, dir).decompose(this.node.position, this.node.quaternion, this.node.scale)
      this.node.translateZ(-1.6 * away * away)
    } else {
      const arriving = sunk ? 0 : 15 * (1 - during(time, 0, 2.2)) ** 2
      const base = sunk ? lip - edge : scene.s + dir * waiting
      const s = base + dir * (arriving + 1.6 * away * away)
      const p = spot(map, s, scene.x)
      const height = (d: number) => deck(map, s + d) ?? 0
      const slope = Math.atan2(height(dir * 3.7) - height(-dir * 1.9), 5.6)
      this.node.position.set(p.x, height(0), p.z)
      this.node.rotation.set(slope, p.yaw + (dir > 0 ? 0 : Math.PI), 0, 'YXZ')
    }
    const lowered = craned || touring ? 0 : during(time, 2.2, 3.6) * (1 - during(time, 7.6, 8.8))
    this.parts.hinge.rotation.x = tilt * lowered
    this.parts.bed.position.z = slide * lowered

    const pose =
      craned && !touring ? this.hoist(time, !!side) : this.winch(scene, touring ? 99 : time, lowered)
    this.node.updateMatrixWorld()
    if (!touring && !craned) {
      // The approach to the bridge climbs, so the car may have stopped above the truck.
      const climb = (deck(map, scene.s) ?? 0) - (deck(map, scene.s + dir * waiting) ?? 0)
      pose.position.y += climb * (1 - during(time, 3.8, 6))
    }
    // The car stays where it stopped until the winch takes it.
    const base = !touring && !craned && time < 3 ? this.site(scene, dir) : this.node.matrixWorld
    car.position.copy(pose.position).applyMatrix4(base)
    this.euler.set(pose.pitch, pose.yaw + (dir > 0 ? 0 : Math.PI), pose.roll, 'YXZ')
    this.spin.setFromRotationMatrix(base)
    car.quaternion.copy(this.spin).multiply(new T.Quaternion().setFromEuler(this.euler))
    if (dir < 0 && !sunk) car.rotateX(-2 * pose.pitch)
    return pose.position.z
  }
  // Pulled up the ramp by the nose while it straightens out.
  private winch({ twist }: Scene, time: number, lowered: number): Pose {
    const pulled = during(time, 3.8, 7.5)
    const angle = tilt * lowered
    const position = new T.Vector3()
    let pitch = angle
    if (time < 7.6) {
      const end = pivot.z + (seatAt + slide) * Math.cos(tilt)
      const z = mix(waiting, end, pulled)
      const floor = (at: number) => Math.max(0, foot - at) * Math.tan(tilt) * lowered
      const front = floor(z - 1.3),
        rear = floor(z + 1.3)
      position.set(0, (front + rear) / 2, z)
      pitch = Math.atan2(front - rear, 2.6)
    } else {
      const along = seatAt + slide * lowered
      position.set(
        0,
        pivot.y + top * Math.cos(angle) - along * Math.sin(angle),
        pivot.z + along * Math.cos(angle) + top * Math.sin(angle),
      )
    }
    const { arm, boom, cable, bed, hinge } = this.parts
    const mast = new T.Vector3(0, 2.92, -2.36)
    stretch(arm, mast, new T.Vector3(0, 3.02, 0.6), 0.2)
    stretch(boom, mast, new T.Vector3(0, 3.06, 1.5), 0.13)
    cable.visible = time > 3.6 && time < 8.8
    const drum = new T.Vector3(0, 0.45, -4.4)
      .add(bed.position)
      .applyEuler(hinge.rotation)
      .add(hinge.position)
    const hook = new T.Vector3(0, 0.45, -2).applyEuler(new T.Euler(pitch, 0, 0)).add(position)
    stretch(cable, drum, hook, 0.045)
    return { position, yaw: twist * (1 - during(time, 3.8, 5.4)), pitch, roll: 0 }
  }
  // Lifted out of the reservoir and swung over the bed. From the ravine the car is first dragged up the slope.
  private hoist(time: number, ravine: boolean): Pose {
    const up = ravine ? during(time, 3.5, 4.9) : during(time, 0.7, 4.6),
      inboard = during(time, 4.8, 7),
      down = during(time, 7.1, 8.6)
    const rest = pivot.y + top
    const climbed = ravine ? during(time, 0.3, 3.7) : 1
    const start = mix(overboard + 19, overboard, climbed)
    const below = (at: number) => -slope(Math.max(0, at - edge))
    const y = mix(mix(ravine ? below(start) : -12.6, 3.1, up), rest, down)
    const z = mix(start, pivot.z + seatAt, inboard)
    const steep = ravine ? Math.atan2(below(start - 1.3) - below(start + 1.3), 2.6) * (1 - up) : 0
    const loose = (1 - down) * (0.3 + 0.7 * up)
    const sway = Math.sin(time * 1.9) * 0.07 * loose
    const position = new T.Vector3(sway * 3, y, z)
    const { arm, boom, cable } = this.parts
    const mast = new T.Vector3(0, 2.92, -2.36)
    const folded = during(time, 8.7, 9.6)
    const reach = Math.min(z, overboard)
    const tip = new T.Vector3(0, mix(mix(6.4, 5.9, inboard), 3.06, folded), mix(reach, 1.5, folded))
    stretch(arm, mast, mast.clone().lerp(tip, 0.62), 0.24)
    stretch(boom, mast, tip, 0.15)
    cable.visible = time < 8.7
    // Pulled by the nose along the ground, then hung from the roof.
    const hook = new T.Vector3(0, mix(ravine ? 0.6 : 1.35, 1.35, up), ravine ? -2 * (1 - up) : 0)
    stretch(cable, tip, hook.applyEuler(new T.Euler(steep, 0, 0)).add(position), 0.05)
    return { position, yaw: Math.sin(time * 0.8) * 0.16 * loose, pitch: steep + 0.1 * loose, roll: sway }
  }
  // Back to town on the other side of the road, for as long as the results stay open.
  private tour(map: TrackMap, scene: Scene, time: number) {
    const from = clamp(scene.s, 900, (map.jump?.bridge ?? map.length) - 180)
    const s = from - ((time * 17) % (from - 160))
    const p = spot(map, s, homeward(map))
    const level = map.touge ? deck(map, s)! : 0
    this.node.position.set(p.x, level + Math.sin(time * 7) * 0.008, p.z)
    const pitch = map.touge ? -grade(map, s) : 0
    this.node.rotation.set(pitch, p.yaw + Math.PI, Math.sin(time * 1.3) * 0.006, 'YXZ')
    this.touring = s
  }
  private touring = 0
  private dir = 1

  film(scene: Scene, time: number, camera: T.PerspectiveCamera) {
    const { map, side: ravine } = scene
    const craned = scene.sunk || !!ravine
    const { leave, load } = timing(scene)
    const portrait = innerWidth < innerHeight
    const { focus } = this
    if (time >= leave) {
      const t = time - leave
      const turn = 0.75 + 0.62 * Math.sin(t * 0.16)
      const reach = portrait ? 21 : 16.5
      // Circles the truck on the side of the main road. The mountain leaves less room for that.
      const along = this.touring + Math.cos(turn * 1.35) * reach
      const aside = Math.sin(turn * 1.35) * (map.touge ? 8.6 : reach)
      const eye = spot(map, along, homeward(map) + aside)
      const level = map.touge ? deck(map, along)! : 0
      camera.position.set(eye.x, level + 2.5 + Math.sin(t * 0.11) * 0.5, eye.z)
      focus.set(0, 1.5, -0.4)
    } else {
      const { dir } = this
      // Film from the middle of the road, where no rail or tree gets in the way.
      const side = (scene.x > 0 ? -1 : 1) * dir
      // The camera stands where the truck parks. Once it drives off, only the view follows it.
      const still = Math.min(time, load)
      const turn = (craned ? 0.8 : 0.62) - still * 0.014
      const reach = (craned ? 19 : 15.5) + (portrait ? 6 : 0)
      const site = this.site(scene, dir)
      focus.set(0, craned ? 1.6 : 1, craned ? 3.4 : 5.4)
      camera.position
        .set(side * Math.sin(turn) * reach, craned ? 3.4 : 2.5, focus.z + Math.cos(turn) * reach)
        .applyMatrix4(site)
      if (time <= load) focus.applyMatrix4(site)
    }
    if (time > load) focus.applyMatrix4(this.node.matrixWorld)
    camera.lookAt(focus)
    camera.aspect = innerWidth / innerHeight
    camera.fov = portrait ? 56 : 44
    // The results cover one side of the screen, so the truck works on the other.
    const [w, h] = [innerWidth, innerHeight]
    camera.setViewOffset(w, h, portrait ? 0 : -w * 0.25, portrait ? h * 0.31 : 0, w, h)
    camera.updateProjectionMatrix()
  }
  private matrix = new T.Matrix4()
  private site(scene: Scene, dir: number) {
    const { map, side } = scene
    // Backed up to the ravine, the truck stands across the road.
    const s = side ? scene.s : scene.sunk ? map.jump!.lip - edge : scene.s + dir * waiting
    const p = spot(map, s, side ? side * (brink - edge) : scene.x)
    const turned = new T.Quaternion().setFromAxisAngle(
      new T.Vector3(0, 1, 0),
      p.yaw + (side ? (side * Math.PI) / 2 : dir > 0 ? 0 : Math.PI),
    )
    return this.matrix.compose(
      new T.Vector3(p.x, deck(map, s) ?? 0, p.z),
      turned,
      new T.Vector3(1, 1, 1),
    )
  }
}
