import { argo, fluence, hb20, palio } from './player-cars'
import { Particles } from './particles'
import * as T from 'three'
import { box, flat, vehicle, paints, neons, glow, plane, texture } from './models'
import { road, tile, gantry } from './scenery'
import { Race, approach, center, clamp, district, sectorLength, slope } from './simulation'

export type CarStyle = {
  paint: number
  neon: number
  wing: boolean
}
function createPlayers() {
  return { fluence: fluence(), palio: palio(), argo: argo(), hb20: hb20() }
}
type CarId = keyof ReturnType<typeof createPlayers>
export type Look = {
  car: CarId
  styles: Record<CarId, CarStyle>
  reduced: boolean
  quality: number
  camera: number
}

const skyline = new T.TextureLoader().load('/images/rio.png')
export class World {
  private renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  private scene = new T.Scene()
  private camera = new T.PerspectiveCamera(58, 1, 0.08, 540)
  private sky = skyline
  private fog = new T.FogExp2(0xff8772, 0.0065)
  private skyColor = new T.Color(0xff8a76)
  private night = new T.Color(0x482c76)
  private players = createPlayers()
  prepare(car: Look['car']) {
    return this.players[car].prepare()
  }
  private road = road()
  private effects = new Particles()
  private impact = 0
  private ambient = new T.HemisphereLight(0xffeaff, 0x9c72ae, 1.64)
  private garage = new T.Group()
  private highway = new T.Group()
  private scenery = new T.Group()
  private signs = Array.from({ length: 4 }, (_, i) => gantry(i))
  private pieces = Array.from({ length: 4 }, (_, i) => Array.from({ length: 4 }, (_, j) => tile(i, j)))
  private templates: ReturnType<typeof vehicle>[] = []
  private traffic = new Map<number, T.Group>()
  private smoke: T.Sprite[] = []
  private dark = 0
  private fov = 58
  private roll = 0
  private width = 0
  private height = 0
  private ratio = 0
  private lastTile = -1
  constructor() {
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
      for (let k = 0; k < 3; k++) this.templates.push(vehicle(env, k, paints[j]))
    const sun = new T.DirectionalLight(0xffb278, 2.3)
    sun.position.set(6, 4, -8)
    const rim = new T.DirectionalLight(0xa2baff, 1.6)
    rim.position.set(-5, 3, 2)
    this.scene.add(
      this.ambient,
      sun,
      rim,
      ...Object.values(this.players).map((player) => player.node),
      this.highway,
      this.garage,
    )
    this.highway.add(this.effects.lines, this.road.strip, this.scenery, ...this.signs)
    const smokeMap = glow('white').map
    for (let i = 0; i < 28; i++) {
      const p = new T.Sprite(
        new T.SpriteMaterial({ map: smokeMap, color: 0xd3caec, depthWrite: false, transparent: true }),
      )
      this.highway.add(p)
      p.visible = false
      this.smoke.push(p)
    }
    const floor = texture(512, 512, (c) => {
      for (let i = 0; i < 110000; i++) {
        const v = Math.floor(Math.random() * 32) + 15
        c.fillStyle = 'rgb(' + v + ',' + v + ',' + (v + 15) + ')'
        c.fillRect(Math.random() * 512, Math.random() * 512, 3, 2)
      }
    })
    floor.wrapS = floor.wrapT = T.RepeatWrapping
    floor.repeat.set(4, 4)
    plane(this.garage, new T.MeshBasicMaterial({ map: floor }), 30, 30, 0, 0, 0, true)
    const pool = glow(0xe568cc, 0.28)
    plane(this.garage, pool, 17, 20, 2, 0.006, 2, true)
    const rail = flat(0x1a1426),
      trim = flat(0x835374)
    for (const y of [0.32, 0.71]) {
      box(this.garage, rail, 34, 0.115, 0.09, 0, y, -12)
      box(this.garage, trim, 34, 0.018, 0.096, 0, y + 0.062, -12)
    }
    for (let i = -16; i <= 16; i += 2) box(this.garage, rail, 0.105, 0.77, 0.105, i, 0.38, -12)
    const lines = new T.MeshBasicMaterial({ color: 0xc69cc1, transparent: true, opacity: 0.52 })
    for (const x of [-2.5, 2.5]) plane(this.garage, lines, 0.094, 19, x, 0.01, 0, true)
    document.querySelector('#world')!.appendChild(this.renderer.domElement)
  }
  private resize(settings: Look) {
    const w = innerWidth,
      h = innerHeight
    const ratio = Math.min(
      devicePixelRatio,
      [1, 1.5, 2][settings.quality],
      Math.sqrt([1.1e6, 2.2e6, 4.1e6][settings.quality] / (w * h)),
    )
    if (w === this.width && h === this.height && ratio === this.ratio) return
    this.width = w
    this.height = h
    this.ratio = ratio
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
  }
  private place(o: T.Object3D, d: number, s: number, tangent: number) {
    o.matrixAutoUpdate = false
    o.matrix.makeShear(0, 0, 0, 0, tangent - slope(d), 0)
    o.matrix.setPosition(center(d) - center(s) - tangent * (d - s), 0, s - d)
    o.matrixWorldNeedsUpdate = true
  }
  private track(r: Race, dt: number) {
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
        this.highway.remove(o)
        this.traffic.delete(id)
      }
    for (const t of r.traffic) {
      if (t.s > s + 325) continue
      let car = this.traffic.get(t.id)
      if (!car) {
        car = this.templates[t.color * 3 + t.model].clone()
        this.highway.add(car)
        this.traffic.set(t.id, car)
      }
      car.position.set(center(t.s) - center(s) - (t.s - s) * tangent + t.x, 0, s - t.s)
      car.rotation.y = -Math.atan(slope(t.s) - tangent)
    }
    this.smoke.forEach((p, i) => {
      if (p.visible) {
        p.position.z += (dt * r.speed) / 4
        p.material.opacity -= dt * 0.92
        p.scale.addScalar(dt * 4)
        if (p.material.opacity <= 0) p.visible = false
      }
      if ((r.drifting || r.scrape > 0) && Math.floor(r.time * 55) % 14 === Math.floor(i / 2)) {
        p.visible = true
        p.material.opacity = 0.59
        p.scale.setScalar(0.98)
        p.position.set(r.x + (i % 2 ? 1 : -1) * 0.96 - r.vx * 0.077, 0.26, 1.82)
      }
    })
  }
  render(r: Race, settings: Look, dt: number, garage = false, angle = 0) {
    this.resize(settings)
    const { camera, sky, players } = this
    const player = players[settings.car]
    const style = settings.styles[settings.car]
    for (const id in players) players[id as CarId].node.visible = id === settings.car
    player.drive(
      garage ? 0 : r.s,
      garage ? 0 : r.vx * (r.drifting ? 0.019 : -0.011),
      !garage && r.braking,
    )
    this.highway.visible = !garage
    this.garage.visible = garage
    player.wing.visible = style.wing
    player.finish.color.set(paints[style.paint])
    player.neon.color.set(neons[style.neon])
    player.flare.opacity = garage || !r.boosting ? 0 : 0.8 + 0.2 * Math.random()
    player.lamps.opacity = !garage && r.braking ? 1.95 : 0.76
    const portrait = camera.aspect < 1
    const skyWidth = clamp(camera.aspect * 0.405, 0.3, 0.97)
    sky.repeat.set(skyWidth, (skyWidth * 2.5) / camera.aspect)
    sky.offset.x = (1 - skyWidth) * (0.5 + (garage ? 0.1 * Math.sin(angle) : 0.6 * slope(r.s)))
    if (garage) {
      this.fog.density = 0.032
      this.fog.color.copy(this.night)
      this.scene.backgroundIntensity = 0.68
      this.ambient.intensity = 1.83
      player.node.position.set(0, 0, 0)
      player.node.rotation.set(0, angle, 0)
      camera.position.set(
        0,
        1.76,
        portrait ? Math.max(9, 6.68 / camera.aspect) : Math.max(7.75, 11.65 / camera.aspect),
      )
      camera.fov = portrait ? 46 : 39
      camera.lookAt(0, 0.67, 0)
      camera.updateProjectionMatrix()
      camera.setViewOffset(
        innerWidth,
        innerHeight,
        portrait ? 0 : -innerWidth * 0.17,
        portrait ? innerHeight * 0.18 : 0,
        innerWidth,
        innerHeight,
      )
      sky.offset.y = 0.17 - sky.repeat.y * 0.55
    } else {
      camera.clearViewOffset()
      this.track(r, dt)
      const still = settings.reduced
      const high = settings.camera === 1
      if (r.crash) this.impact = clamp(this.impact + dt / 0.72, 0, 1)
      this.effects.render(r, still, this.impact)
      const hit = still ? 0 : this.impact
      const shake = still
        ? 0
        : r.crash
          ? 0.23 * (1 - hit)
          : r.scrape > 0
            ? 0.085
            : r.boosting
              ? 0.019
              : 0
      player.node.position.set(r.x, 0.005, 0)
      player.node.rotation.set(
        r.braking ? -0.022 : r.boosting ? 0.013 : 0,
        r.yaw + hit * 0.28,
        r.vx * 0.0033,
      )
      this.fov = approach(
        this.fov,
        (portrait ? 68 : 56) + (still ? 0 : (r.speed - 120) * 0.029 + (r.boosting ? 6 : 0)),
        5,
        dt,
      )
      this.roll = approach(this.roll, still ? 0 : r.vx * 0.003, 5, dt)
      camera.fov = this.fov - hit * 5
      camera.position.set(
        r.x * 0.963 - r.vx * 0.041 + shake * Math.random() - hit * 0.85,
        (high ? 4.1 : 2.67) + shake * Math.random() + hit * 1.6,
        (high ? 8.75 : 7.22) + (portrait ? 1.85 : 0),
      )
      camera.lookAt(r.x * 0.78 + r.vx * 0.065, high ? 0.33 : -0.26, -16)
      camera.rotateZ(this.roll)
      camera.updateProjectionMatrix()
      sky.offset.y = 0.165 - sky.repeat.y * (high ? 0.66 : 0.606)
    }
    this.renderer.render(this.scene, camera)
  }
  reset() {
    for (const o of this.traffic.values()) this.highway.remove(o)
    this.traffic.clear()
    this.smoke.forEach((p) => (p.visible = false))
    this.fov = 58
    this.roll = this.dark = this.impact = 0
  }
}
