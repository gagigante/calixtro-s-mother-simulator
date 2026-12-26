import type { Display } from './display'
import { illustration } from './art'
import { argo, creta, cruze, fluence, gol, golf, hb20, palio, weekend } from './player-cars'
import { Particles } from './particles'
import * as T from 'three'
import { trafficTemplates, glowTex } from './models'
import { StreetRace } from './street'
import { StreetScene } from './street-scene'
import { filmLineup, filmTurn } from './street-camera'
import { finishX, finishZ, turnDuration } from './street-finish'
import { RivalCars } from './rival-cars'
import { road, tile, gantry } from './scenery'
import { Race, approach, center, clamp, district, sectorLength, slope } from './simulation'

export const carFactories = {
  fluence,
  palio,
  palioMordeFronha: () => palio('palioMordeFronha'),
  palioKayko: () => palio('palioKayko'),
  argo,
  hb20,
  golf,
  creta,
  weekend,
  cruze,
  gol,
}
type CarId = keyof typeof carFactories
export type PlayerCar = ReturnType<(typeof carFactories)[CarId]>

// The garage and race share the same node and loading state for each selected car.
export class Players {
  private cache = new Map<CarId, PlayerCar | undefined>()

  get(id: CarId) {
    if (!this.cache.has(id)) {
      try {
        this.cache.set(id, carFactories[id]())
      } catch (error) {
        // Let the normal fallback skip a failed constructor on subsequent frames.
        console.error('Falha ao construir ' + id, error)
        this.cache.set(id, undefined)
      }
    }
    return this.cache.get(id)
  }
}

export type Look = {
  car: CarId
  reduced: boolean
  quality: number
  camera: number
}

let skyline: T.Texture | undefined
export function preloadSkyline() {
  if (skyline) return skyline
  // Keep the same source for the background and its reflection, including PNG recovery.
  const texture = new T.Texture()
  loadSkyline((image) => {
    texture.image = image
    texture.needsUpdate = true
  })
  skyline = texture
  return texture
}

async function loadSkyline(ready: (image: ImageBitmap | HTMLImageElement) => void) {
  // Keep <picture> selection on browsers without a known AVIF bitmap decoder.
  if (
    typeof ImageDecoder === 'undefined' ||
    typeof createImageBitmap !== 'function' ||
    typeof OffscreenCanvas === 'undefined' ||
    !(await ImageDecoder.isTypeSupported('image/avif').catch(() => false))
  ) {
    illustration('rio', ready)
    return
  }
  const loader = new T.ImageBitmapLoader().setOptions({
    imageOrientation: 'flipY',
    premultiplyAlpha: 'none',
  })
  try {
    const image = await loader.loadAsync('/images/rio.avif')
    ready(stageSkyline(image))
  } catch {
    new T.ImageLoader().load('/images/rio.png', ready)
  }
}

// WebGL uploads the background and its reflection with different filters. Stage the
// decoded pixels once so both can copy the same surface without decoding again.
function stageSkyline(image: ImageBitmap) {
  try {
    const canvas = new OffscreenCanvas(image.width, image.height)
    const context = canvas.getContext('2d')
    if (!context) return image
    context.drawImage(image, 0, 0)
    const surface = canvas.transferToImageBitmap()
    image.close()
    return surface
  } catch {
    return image
  }
}

export class World {
  private scene = new T.Scene()
  private camera = new T.PerspectiveCamera(58, 1, 0.08, 540)
  private sky = preloadSkyline()
  private backdrop?: T.Mesh
  private skyIntensity = new T.Uniform(1)
  private fog = new T.FogExp2(0xff8772, 0.0065)
  private skyColor = new T.Color(0xff8a76)
  private night = new T.Color(0x482c76)
  private driver = new T.Group()
  private road = road()
  private effects = new Particles()
  private crashProgress = 0
  private chaseAngle = 0
  private finishShot?: ReturnType<typeof filmLineup>
  private pitch = 0
  private ambient = new T.HemisphereLight(0xffeaff, 0x9c72ae, 1.64)
  private street?: StreetScene
  private rivals: RivalCars
  private scenery = new T.Group()
  private signs = Array.from({ length: 4 }, (_, i) => gantry(i))
  private pieces = Array.from({ length: 4 }, (_, i) =>
    Array.from({ length: 4 }, (_, j) => this.buildTile(i, j)),
  )
  private viewPose = new T.Matrix4()
  private tileGroups = this.pieces.flat()
  private templates: T.Group[]
  private copies = new Map<T.Group, T.Group[]>()
  private traffic = new Map<number, T.Group>()
  private smoke: T.Sprite[] = []
  private smokeIndex = 0
  private lastSmoke = 0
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
    this.scene.fog = this.fog
    this.templates = trafficTemplates(env)
    this.rivals = new RivalCars(players, this.templates, env)
    const sun = new T.DirectionalLight(0xffb278, 2.3)
    sun.position.set(6, 4, -8)
    const rim = new T.DirectionalLight(0xa2baff, 1.6)
    rim.position.set(-5, 3, 2)
    this.scene.add(
      this.camera,
      this.ambient,
      sun,
      rim,
      this.driver,
      this.effects.lines,
      this.road.strip,
      this.scenery,
      ...this.signs,
    )
    for (let i = 0; i < 28; i++) {
      const p = new T.Sprite(
        new T.SpriteMaterial({ map: glowTex, color: 0xd3caec, depthWrite: false, transparent: true }),
      )
      this.scene.add(p)
      p.visible = false
      this.smoke.push(p)
    }
  }
  private buildTile(district: number, variant: number) {
    const details = tile(district, variant)
    // Street blocks face both axes and share geometry with the endless scenery.
    const street = district === 1 ? details.clone() : undefined
    // Every fourth 24 m stretch repeats. Keep textured structures individually
    // culled and transparent lights individually depth-sorted.
    const solids = new T.Group()
    const meshes: T.InstancedMesh[] = []
    // At most five of the 17 visible stretches have this variant. Each finish
    // uses the same transforms, so upload the matrices just once.
    const poses = new T.InstancedBufferAttribute(new Float32Array(5 * 16), 16)
    for (const mesh of [...details.children]) {
      if (!(mesh instanceof T.Mesh) || mesh.material.transparent || mesh.material.map) continue
      details.remove(mesh)
      const instances = new T.InstancedMesh(mesh.geometry, mesh.material, 5)
      instances.instanceMatrix = poses
      instances.frustumCulled = false
      meshes.push(instances)
      solids.add(instances)
    }
    this.camera.add(solids)
    solids.visible = false
    return { details, street, solids, meshes, poses, count: 0 }
  }
  // Only the root pose changes. Removing a tile or car releases it for its next appearance.
  private instance(template: T.Group) {
    if (!template.parent) return template
    let copies = this.copies.get(template)
    if (!copies) {
      copies = []
      this.copies.set(template, copies)
    }
    for (const copy of copies) if (!copy.parent) return copy
    const copy = template.clone()
    // No more than five of a given tile can be visible. Cap cars at the same limit.
    if (copies.length < 4) copies.push(copy)
    return copy
  }
  private place(o: T.Object3D, d: number, s: number, tangent: number) {
    o.matrixAutoUpdate = false
    o.matrix.makeShear(0, 0, 0, 0, tangent - slope(d), 0)
    o.matrix.setPosition(center(d) - center(s) - tangent * (d - s), 0, s - d)
    o.matrixWorldNeedsUpdate = true
  }
  private updateTiles() {
    // Keep the solids under the camera and compute each model-view transform in
    // double precision, just as Three does for the individually sorted details.
    this.camera.updateMatrixWorld()
    this.scenery.children.forEach((o, i) => {
      const k = this.lastTile + i - 1
      const piece = this.pieces[district(k * 24)][(k + 4) % 4]
      this.viewPose.multiplyMatrices(this.camera.matrixWorldInverse, o.matrix)
      this.viewPose.toArray(piece.poses.array, piece.count++ * 16)
    })
    for (const piece of this.tileGroups) {
      piece.solids.visible = piece.count > 0
      if (!piece.count) continue
      for (const mesh of piece.meshes) mesh.count = piece.count
      piece.poses.needsUpdate = true
      piece.count = 0
    }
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
        const piece = this.pieces[district(k * 24)][(k + 4) % 4]
        this.scenery.add(this.instance(piece.details))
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
    this.skyIntensity.value = 1 - this.dark * 0.72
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
        car = this.instance(this.templates[t.color * 3 + t.model])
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
    const time = r instanceof StreetRace ? r.time + r.finishAge : r.time
    for (const p of this.smoke) {
      if (!p.visible) continue
      if (p.parent === this.scene) p.position.z += (dt * r.speed) / 3.6
      p.material.opacity -= dt * 0.92
      p.scale.addScalar(dt * 5)
      p.position.y += dt * 2.15
      if (p.material.opacity <= 0) p.visible = false
    }
    if (r.crash) return
    // Share a bounded pool across the field. Keep the puffs in city
    // coordinates so a passing car and a camera cut leave them behind.
    const emit = (opacity: number, at?: StreetRace['pos']) => {
      for (const x of [-0.8, 0.8]) {
        const p = this.smoke[this.smokeIndex++ % this.smoke.length]
        p.visible = true
        p.material.opacity = opacity
        p.scale.set(1.7, 1.06, 1)
        p.material.rotation = this.smokeIndex * 5
        if (at) {
          if (p.parent !== this.street!.root) this.street!.root.add(p)
          const sin = Math.sin(at.angle),
            cos = Math.cos(at.angle)
          p.position.set(at.x + x * cos - 1.4 * sin, 0.48, at.z + 1.4 * cos + x * sin)
        } else {
          if (p.parent !== this.scene) this.scene.add(p)
          p.position.set(r.x + x + 1.4 * Math.sin(r.yaw), 0.48, 1.4)
        }
      }
    }
    if (Math.abs(r.slideAngle) > 0.16 || (r.scrape > 0 && Math.abs(r.speed) > 12)) {
      emit(
        r.scrape ? 0.42 : clamp(Math.abs(r.slideAngle) * 1.15, 0.12, 0.6),
        r instanceof StreetRace ? r.pos : undefined,
      )
    }
    if (!(r instanceof StreetRace) || Math.floor(time * 14) === Math.floor(this.lastSmoke * 14)) return
    this.lastSmoke = time
    for (const bot of r.bots) {
      if (
        !bot.turn ||
        bot.speed < 18 ||
        Math.abs(bot.pos.x - r.pos.x) > 80 ||
        Math.abs(bot.pos.z - r.pos.z) > 80
      )
        continue
      const slip = Math.abs(Math.sin(bot.skew)) * bot.speed
      if (slip > 15) emit(Math.min(0.32, slip * 0.004), bot.pos)
    }
  }
  prepareStreet(race: StreetRace) {
    return this.rivals.prepare(race)
  }
  render(r: Race, settings: Look, dt: number) {
    const { camera, sky, players } = this
    camera.aspect = innerWidth / innerHeight
    const player = players.get(settings.car)
    if (!player) return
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
        this.street = new StreetScene(
          r,
          this.templates,
          this.pieces[1].map((p) => p.street!),
          this.rivals,
          players,
        )
        this.scene.add(this.street.root)
      }
      this.street.root.visible = true
      this.signs.forEach((o) => (o.visible = false))
      this.fog.color.copy(this.skyColor).lerp(this.night, 0.72)
      this.fog.density = 0.008
      this.skyIntensity.value = 0.52
      this.ambient.intensity = 1.32
      if (r.turn && (still || r.finishAge >= turnDuration)) {
        this.finishShot = filmLineup(camera, r, still, this.finishShot)
        this.street.update(r, this.fog.color, 0, settings.quality, still, this.finishShot)
        this.effects.lines.visible = false
        if (still) this.smoke.forEach((p) => (p.visible = false))
        else this.tireSmoke(r, dt)
        player.flare.opacity = 0
        player.lamps.opacity = 0.88
        player.drive(
          r.wheelDistance / player.node.scale.x,
          r.wheelAngle,
          r.braking,
          0,
          0,
          r.speed,
          still ? undefined : r.time + r.finishAge,
        )
        player.node.position.set(r.pos.x - finishX, 0.005, r.pos.z - finishZ)
        player.node.rotation.set(0, -r.pos.angle, 0)
        sky.offset.set((1 - skyWidth) * 0.5, 0.165 - sky.repeat.y * 0.56)
        return this.paint(settings.quality)
      }
      this.chaseAngle = r.turn
        ? r.turn.heading
        : still
          ? r.travelAngle
          : approach(this.chaseAngle, r.travelAngle + r.slideAngle * 0.36, 15, dt)
      sky.offset.x = (1 - skyWidth) * (0.5 + 0.45 * Math.sin(this.chaseAngle))
      this.street.update(r, this.fog.color, this.chaseAngle, settings.quality, still)
    } else {
      if (this.street) this.street.root.visible = false
      this.track(r, dt, end)
    }
    this.tireSmoke(r, dt)
    const high = settings.camera === 1
    const strike = r.impact
    const age = strike ? r.time - strike.time + (street ? r.finishAge : end * 0.72) : Infinity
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
    player.drive(
      distance / player.node.scale.x,
      r.wheelAngle,
      r.braking,
      this.pitch,
      this.lean,
      r.speed,
      still || r.crash ? undefined : r.time + (street ? r.finishAge : 0),
    )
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
    if (street && r.turn) filmTurn(camera, r.turn, r.finishAge)
    else if (street) this.street!.layoutLabels(camera)
    else this.updateTiles()
    sky.offset.y = 0.165 - sky.repeat.y * (high ? 0.66 : 0.606)
    this.paint(settings.quality)
  }
  private paint(quality: number) {
    const { sky, camera } = this
    const renderer = this.display.prepare(quality)
    const { width, height } = renderer.domElement
    // Keep the ordinary background up to the low-quality pixel budget. At
    // small resolutions the extra depth test can cost more than it saves.
    if (width * height > 1.1e6) {
      this.scene.background = null
      this.backdrop ??= this.createBackdrop()
      this.backdrop.visible = true
      sky.updateMatrix()
    } else {
      if (this.backdrop) this.backdrop.visible = false
      this.scene.background = sky
      this.scene.backgroundIntensity = this.skyIntensity.value
    }
    renderer.render(this.scene, camera)
  }
  private createBackdrop() {
    // Three's background shader places its quad at the far plane. Draw it after
    // opaque scenery so depth testing can skip hidden sky, before glass and lights.
    const { vertexShader, fragmentShader } = T.ShaderLib.background
    const background = new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        t2D: { value: this.sky },
        uvTransform: { value: this.sky.matrix },
        backgroundIntensity: this.skyIntensity,
      },
      depthWrite: false,
      toneMapped: false,
    })
    const backdrop = new T.Mesh(new T.PlaneGeometry(2, 2), background)
    backdrop.frustumCulled = false
    backdrop.renderOrder = 1
    this.scene.add(backdrop)
    return backdrop
  }
  reset() {
    this.finishShot = undefined
    this.lastSmoke = this.smokeIndex = 0
    this.camera.clearViewOffset()
    this.street?.reset()
    for (const piece of this.tileGroups) piece.solids.visible = false
    for (const o of this.traffic.values()) this.scene.remove(o)
    this.traffic.clear()
    this.smoke.forEach((p) => (p.visible = false))
    this.fov = 58
    this.lean = this.pitch = this.sway = this.roll = this.dark = this.chaseAngle = this.crashProgress = 0
  }
}
