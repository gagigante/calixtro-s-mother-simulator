import type { Display } from './display'
import { argo, fluence, golf, hb20, palio } from './player-cars'
import { StreetRace } from './street'
import { StreetScene } from './street-scene'
import { RivalCars } from './rival-cars'
import { Particles } from './particles'
import * as T from 'three'
import { vehicle, trafficPaints, halo, texture } from './models'
import { road, tile, gantry } from './scenery'
import { Race, approach, center, clamp, district, sectorLength, slope } from './simulation'

export function createPlayers() {
  return { fluence: fluence(), palio: palio(), argo: argo(), hb20: hb20(), golf: golf() }
}
export type Players = ReturnType<typeof createPlayers>
export type PlayerCar = Players[keyof Players]
export type Look = {
  car: keyof Players
  reduced: boolean
  quality: number
  camera: number
}

const skyline = new T.TextureLoader().load('/images/rio.png')
export class World {
  private scene = new T.Scene()
  private camera = new T.PerspectiveCamera(58, 1, 0.08, 540)
  private sky = skyline
  private fog = new T.FogExp2(0xff8772, 0.0065)
  private skyColor = new T.Color(0xff8a76)
  private night = new T.Color(0x482c76)
  private driver = new T.Group()
  private road = road()
  private effects = new Particles()
  private crashProgress = 0
  private chaseAngle = 0
  private pitch = 0
  private ambient = new T.HemisphereLight(0xffeaff, 0x9c72ae, 1.64)
  private street?: StreetScene
  private rivals: RivalCars
  private scenery = new T.Group()
  private signs = Array.from({ length: 4 }, (_, i) => gantry(i))
  private pieces = Array.from({ length: 4 }, (_, i) => Array.from({ length: 4 }, (_, j) => tile(i, j)))
  private templates: ReturnType<typeof vehicle>[] = []
  private traffic = new Map<number, T.Group>()
  private smoke: T.Sprite[] = []
  private dark = 0
  private fov = 58
  private roll = 0
  private lean = 0
  private sway = 0
  private lastTile = -1
  constructor(
    private display: Display,
    private players: Players,
  ) {
    this.sky.colorSpace = T.SRGBColorSpace
    const env = this.sky.clone()
    env.mapping = T.EquirectangularReflectionMapping
    if (!env.image)
      this.sky.onUpdate = () => {
        env.needsUpdate = true
        this.sky.onUpdate = null
      }
    this.scene.background = this.sky
    this.scene.fog = this.fog
    for (let j = 0; j < 7; j++)
      for (let k = 0; k < 3; k++) this.templates.push(vehicle(env, k, trafficPaints[j]))
    this.rivals = new RivalCars(players, this.templates, env)
    const sun = new T.DirectionalLight(0xffb278, 2.3)
    sun.position.set(6, 4, -8)
    const rim = new T.DirectionalLight(0xa2baff, 1.6)
    rim.position.set(-5, 3, 2)
    this.scene.add(
      this.ambient,
      sun,
      rim,
      this.driver,
      this.effects.lines,
      this.road.strip,
      this.scenery,
      ...this.signs,
    )
    const smokeMap = texture(128, 128, (c) => {
      for (let i = 0; i < 20; i++) {
        const x = 64 + Math.cos(7 * i) * (i + 11)
        const y = 64 + Math.sin(4 * i) * (i + 7)
        halo(c, x, y, 32, 32, '#ffffff39')
      }
    })
    for (let i = 0; i < 28; i++) {
      const p = new T.Sprite(
        new T.SpriteMaterial({ map: smokeMap, color: 0xd3caec, depthWrite: false, transparent: true }),
      )
      this.scene.add(p)
      p.visible = false
      this.smoke.push(p)
    }
  }
  private place(o: T.Object3D, d: number, s: number, tangent: number) {
    o.matrixAutoUpdate = false
    o.matrix.makeShear(0, 0, 0, 0, tangent - slope(d), 0)
    o.matrix.setPosition(center(d) - center(s) - tangent * (d - s), 0, s - d)
    o.matrixWorldNeedsUpdate = true
  }
  private track(r: Race, dt: number, end: number) {
    const s = r.s,
      tangent = slope(s)
    const index = Math.floor(s / 24)
    // Recirculate short stretches of scenery with a shear along the local tangent.
    if (index !== this.lastTile) {
      const count = 17
      if (index !== this.lastTile + 1 || !this.scenery.children.length) this.scenery.clear()
      else this.scenery.remove(this.scenery.children[0])
      for (let i = this.scenery.children.length; i < count; i++) {
        const k = index + i - 1
        this.scenery.add(this.pieces[district(k * 24)][(k + 4) % 4].clone())
      }
      this.lastTile = index
    }
    this.scenery.children.forEach((o, i) => this.place(o, (index + i - 1) * 24, s, tangent))
    this.signs.forEach((o, i) => {
      const start = i * sectorLength
      const d = start + 38 + 4 * sectorLength * Math.ceil((s - start - 58) / (4 * sectorLength))
      o.visible = d - s < 321
      this.place(o, d, s, tangent)
    })
    const zone = district(s + 15)
    this.dark = approach(this.dark, zone === 2 ? 1 : zone === 1 ? 0.78 : zone === 3 ? 0.55 : 0, 2, dt)
    this.fog.color.copy(this.skyColor).lerp(this.night, this.dark)
    this.fog.density = 0.0056 + this.dark * 0.003
    this.ambient.intensity = 1.55 - 0.41 * this.dark
    this.scene.backgroundIntensity = 1 - this.dark * 0.72
    this.road.update(s, this.dark, this.fog.color, tangent)
    for (const [id, o] of this.traffic)
      if (!r.traffic.some((t) => t.id === id)) {
        this.scene.remove(o)
        this.traffic.delete(id)
      }
    for (const t of r.traffic) {
      if (t.s > s + 325) continue
      let car = this.traffic.get(t.id)
      if (!car) {
        car = this.templates[t.color * 3 + t.model].clone()
        this.scene.add(car)
        this.traffic.set(t.id, car)
      }
      car.position.set(center(t.s) - center(s) - (t.s - s) * tangent + t.x, 0, s - t.s)
      car.rotation.y = -Math.atan(slope(t.s) - tangent)
      // The endless score is frozen. Animate only the two colliding bodies
      // during the result transition, keeping the struck car on the road.
      if (r.wreck?.id === t.id) {
        const motion = 1 - (1 - end) ** 3
        car.position.x += motion * clamp(r.wreck.right * 0.09, -1, 1)
        car.position.z -= motion * clamp(r.wreck.forward * 0.1, -2, 2)
        car.rotation.y -= motion * clamp(r.wreck.twist * 0.03, -0.58, 0.58)
      }
    }
  }
  private tireSmoke(r: Race, dt: number) {
    this.smoke.forEach((p, i) => {
      if (p.visible) {
        if (p.parent === this.scene) p.position.z += (dt * r.speed) / 3.6
        p.material.opacity -= dt * 0.92
        p.scale.addScalar(dt * 5)
        p.position.y += dt * 2.15
        if (p.material.opacity <= 0) p.visible = false
      }
      if (
        !r.crash &&
        (Math.abs(r.slideAngle) > 0.16 || (r.scrape > 0 && Math.abs(r.speed) > 12)) &&
        Math.floor(r.time * 55) % 14 === Math.floor(i / 2)
      ) {
        p.visible = true
        p.material.opacity = r.scrape ? 0.42 : clamp(Math.abs(r.slideAngle) * 1.15, 0.12, 0.6)
        p.scale.set(1.7, 1.06, 1)
        p.material.rotation = i * 5
        const x = (i % 2 ? 1 : -1) * 0.8
        if (r instanceof StreetRace) {
          // Leave the smoke at the tyre contact patch in city coordinates.
          if (p.parent !== this.street!.root) this.street!.root.add(p)
          const sin = Math.sin(r.pos.angle),
            cos = Math.cos(r.pos.angle)
          p.position.set(r.pos.x + x * cos - 1.4 * sin, 0.48, r.pos.z + 1.4 * cos + x * sin)
        } else {
          if (p.parent !== this.scene) this.scene.add(p)
          p.position.set(r.x + x + 1.4 * Math.sin(r.yaw), 0.48, 1.4)
        }
      }
    })
  }
  prepareStreet(race: StreetRace) {
    return this.rivals.prepare(race)
  }
  render(r: Race, settings: Look, dt: number) {
    const { camera, sky, players } = this
    camera.aspect = innerWidth / innerHeight
    const player = players[settings.car]
    if (player.node.parent !== this.driver) this.driver.clear().add(player.node)
    player.flare.opacity = r.boosting ? 0.8 + 0.2 * Math.random() : 0
    player.lamps.opacity = r.braking ? 1.95 : 0.76
    const portrait = camera.aspect < 1
    const skyWidth = clamp(camera.aspect * 0.405, 0.3, 0.97)
    sky.repeat.set(skyWidth, (skyWidth * 2.5) / camera.aspect)
    sky.offset.x = (1 - skyWidth) * (0.5 + 0.6 * slope(r.s))
    const still = settings.reduced
    if (r.crash) this.crashProgress = clamp(this.crashProgress + dt / 0.72, 0, 1)
    const end = still ? 0 : this.crashProgress
    const street = r instanceof StreetRace
    this.scenery.visible = this.road.strip.visible = !street
    if (street) {
      if (!this.street) {
        this.street = new StreetScene(r, this.templates, this.pieces[1], this.rivals)
        this.scene.add(this.street.root)
      }
      this.street.root.visible = true
      this.signs.forEach((o) => (o.visible = false))
      this.fog.color.copy(this.skyColor).lerp(this.night, 0.72)
      this.fog.density = 0.008
      this.scene.backgroundIntensity = 0.52
      this.ambient.intensity = 1.32
      this.chaseAngle = still
        ? r.travelAngle
        : approach(this.chaseAngle, r.travelAngle + r.slideAngle * 0.36, 15, dt)
      sky.offset.x = (1 - skyWidth) * (0.5 + 0.45 * Math.sin(this.chaseAngle))
      this.street.update(r, this.fog.color, this.chaseAngle, settings.quality)
    } else {
      if (this.street) this.street.root.visible = false
      this.track(r, dt, end)
    }
    this.tireSmoke(r, dt)
    const high = settings.camera === 1
    const strike = r.impact
    const age = strike ? r.time - strike.time + end * 0.72 : Infinity
    const force = still ? 0 : (strike?.strength ?? 0)
    const kick = force * Math.exp(-age * 7)
    const side = strike?.side ?? 0
    const yaw = street ? this.chaseAngle - r.pos.angle : r.yaw
    this.effects.render(r, still, this.crashProgress, yaw)
    const shake = still
      ? 0
      : kick * 0.17 + (r.scrape > 0 && Math.abs(r.speed) > 12 ? 0.055 : r.boosting ? 0.018 : 0)
    const cornering = street
      ? clamp((r.yawRate * Math.abs(r.speed)) / 300, -1, 1)
      : clamp(r.vx / 10, -1, 1)
    this.lean = approach(this.lean, cornering * 0.05 - side * kick * 0.075, 9, dt)
    this.pitch = approach(this.pitch, -r.load * 0.029 - (strike?.ahead ?? 0) * kick * 0.028, 12, dt)
    const distance = street ? r.wheelDistance : r.s
    player.drive(distance / player.node.scale.x, r.wheelAngle, r.braking, this.pitch, this.lean)
    player.node.position.set(r.x, 0.005, 0)
    const twist = clamp((strike?.twist ?? 0) * 0.02, -0.32, 0.32)
    player.node.rotation.set(0, yaw - end * twist, 0)
    this.fov = approach(
      this.fov,
      (portrait ? 68 : 56) + (still ? 0 : (r.speed - 120) * 0.029 + (r.boosting ? 6 : 0)),
      5,
      dt,
    )
    this.roll = approach(this.roll, still ? 0 : cornering * 0.03, 5, dt)
    camera.fov = this.fov - end * 5 + kick * 2.2
    this.sway = approach(this.sway, still ? 0 : r.vx * (portrait ? 0.015 : 0.032), 10, dt)
    camera.position.set(
      r.x * 0.963 - this.sway + shake * (Math.random() - 0.5) - side * (kick * 0.24 + end * 0.85),
      (high ? 4.1 : 2.67) + shake * (Math.random() - 0.5) + end * 1.6 + kick * 0.26,
      (high ? 8.75 : 7.22) +
        (portrait ? 1.85 + (still ? 0 : Math.abs(yaw)) : 0) +
        kick * 0.72 +
        end * 1.25,
    )
    const lookAhead = street && !still ? clamp(-yaw * 3 + r.yawRate * 0.38, -2.2, 2.2) : 0
    camera.lookAt(
      r.x * 0.78 + this.sway * 2 + lookAhead * (portrait ? 0.45 : 1),
      high ? 0.33 : -0.26,
      -16,
    )
    camera.rotateZ(this.roll)
    camera.updateProjectionMatrix()
    if (street) this.street!.layoutLabels(camera)
    sky.offset.y = 0.165 - sky.repeat.y * (high ? 0.66 : 0.606)
    this.display.draw(this.scene, camera, settings.quality)
  }
  reset() {
    this.street?.reset()
    for (const o of this.traffic.values()) this.scene.remove(o)
    this.traffic.clear()
    this.smoke.forEach((p) => (p.visible = false))
    this.fov = 58
    this.lean = this.pitch = this.sway = this.roll = this.dark = this.chaseAngle = this.crashProgress = 0
  }
}
