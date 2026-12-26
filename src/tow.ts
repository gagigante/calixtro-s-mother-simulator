import * as T from 'three'
import { column, flatbed, pivot } from './flatbed'
import { brink, deck, grade, slope, spot, type TrackMap } from './maps'
import { clamp, lane } from './simulation'

// Pedrão's flatbed collects the car after a lost race. The truck faces -z and its bed opens at +z.
const smooth = (t: number) => {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const during = (t: number, from: number, to: number) => smooth((t - from) / (to - from))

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
  private parts
  node
  private spin = new T.Quaternion()
  private euler = new T.Euler(0, 0, 0, 'YXZ')
  private focus = new T.Vector3()

  constructor(glowing: T.Texture, env: T.Texture) {
    this.parts = flatbed(env)
    this.node = this.parts.node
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
    // The crane rides folded on the way home.
    if (craned && touring) this.fold()
    this.node.updateMatrixWorld()
    this.roll()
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
    const { cable, bed, hinge, rams } = this.parts
    this.rig(false)
    const onBed = (x: number, y: number, z: number) =>
      new T.Vector3(x, y, z).add(bed.position).applyEuler(hinge.rotation).add(hinge.position)
    rams.forEach((ram, i) => {
      const x = i ? 0.3 : -0.3
      ram.visible = lowered > 0.02
      stretch(ram, new T.Vector3(x, 0.78, 0.6), onBed(x, 0, -1.6 - slide * lowered), 0.09)
    })
    cable.visible = time > 3.6 && time < 8.8
    const hook = new T.Vector3(0, 0.45, -2).applyEuler(new T.Euler(pitch, 0, 0)).add(position)
    stretch(cable, onBed(0, 0.36, -4.05), hook, 0.035)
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
    const { arm, boom, cable, piston, hook, slings } = this.parts
    this.rig(true)
    const folded = during(time, 8.7, 9.6)
    const reach = Math.min(z, overboard)
    const tip = new T.Vector3(0, mix(mix(6.6, 6.1, inboard), 3.06, folded), mix(reach, 1.5, folded))
    stretch(arm, column, column.clone().lerp(tip, 0.6), 0.27)
    stretch(boom, column.clone().lerp(tip, 0.1), tip, 0.17)
    // The ram pushes from the foot of the column.
    const foot = new T.Vector3(0, 1.75, column.z + 0.18)
    stretch(
      piston,
      foot,
      column
        .clone()
        .lerp(tip, 0.3)
        .add(new T.Vector3(0, -0.14, 0)),
      0.1,
    )
    const yaw = Math.sin(time * 0.8) * 0.16 * loose
    const pose = new T.Euler(steep + 0.1 * loose, yaw, sway, 'YXZ')
    const onCar = (x: number, y: number, z: number) =>
      new T.Vector3(x, y, z).applyEuler(pose).add(position)
    // Pulled by the nose along the ground, then hung from four straps.
    const hung = up > 0.02 || !ravine
    const eye = hung ? onCar(0, 2.35, 0) : onCar(0, 0.6, -2)
    cable.visible = time < 8.7
    stretch(cable, tip, eye, 0.05)
    hook.visible = cable.visible
    hook.position.copy(eye)
    slings.forEach((sling, i) => {
      sling.visible = hung && time < 8.5
      stretch(sling, eye, onCar(i % 2 ? 0.86 : -0.86, 0.5, i < 2 ? 1.3 : -1.3), 0.035)
    })
    return { position, yaw, pitch: steep + 0.1 * loose, roll: sway }
  }
  private fold() {
    const { arm, boom } = this.parts
    this.rig(true)
    const tip = new T.Vector3(0, 3.06, 1.5)
    stretch(arm, column, column.clone().lerp(tip, 0.6), 0.27)
    stretch(boom, column.clone().lerp(tip, 0.1), tip, 0.17)
    this.parts.piston.visible = this.parts.hook.visible = false
    for (const sling of this.parts.slings) sling.visible = false
  }
  // The crane stays home when the winch is enough.
  private rig(crane: boolean) {
    const { post, arm, boom, piston, hook, slings, rams } = this.parts
    for (const part of [post, arm, boom, piston]) part.visible = crane
    if (crane) for (const ram of rams) ram.visible = false
    else for (const part of [hook, ...slings]) part.visible = false
  }
  // Turn the wheels by however far the truck moved since the last frame.
  private roll() {
    const { position, quaternion } = this.node
    const moved = position.clone().sub(this.last)
    this.last.copy(position)
    const metres = moved.dot(new T.Vector3(0, 0, -1).applyQuaternion(quaternion))
    // A cut to another spot is not a drive.
    if (Math.abs(metres) > 3) return
    for (const { wheel, side } of this.parts.wheels) wheel.rotation.x -= (side * metres) / 0.47
  }
  private last = new T.Vector3()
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
      // On a phone it stands farther back, but still inside the signs of the narrow mountain road.
      const aside = Math.min(Math.sin(turn) * reach, map.touge && !craned ? 8.6 : Infinity)
      const site = this.site(scene, dir)
      focus.set(0, craned ? 1.6 : 1, craned ? 3.4 : 5.4)
      camera.position
        .set(side * aside, craned ? 3.4 : 2.5, focus.z + Math.cos(turn) * reach)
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
