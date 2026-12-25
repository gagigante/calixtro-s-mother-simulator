import type { Display } from './display'
import { illustration } from './art'
import { argo, creta, fluence, golf, hb20, palio, weekend } from './player-cars'
import { Particles } from './particles'
import * as T from 'three'
import { trafficTemplates, glow } from './models'
import { road, tile, gantry } from './scenery'
import { Race, approach, center, clamp, district, sectorLength, slope } from './simulation'

const factories = {
  fluence,
  palio,
  palioMordeFronha: () => palio('mordeFronha'),
  argo,
  hb20,
  golf,
  creta,
  weekend,
}
type CarId = keyof typeof factories
export type PlayerCar = ReturnType<(typeof factories)[CarId]>

// The garage and race share the same node and loading state for each selected car.
export class Players {
  private cache = new Map<CarId, PlayerCar | undefined>()

  get(id: CarId) {
    if (!this.cache.has(id)) {
      try {
        this.cache.set(id, factories[id]())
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
  private impact = 0
  private ambient = new T.HemisphereLight(0xffeaff, 0x9c72ae, 1.64)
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
  private dark = 0
  private fov = 58
  private roll = 0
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
    const smokeMap = glow('white').map
    for (let i = 0; i < 28; i++) {
      const p = new T.Sprite(
        new T.SpriteMaterial({ map: smokeMap, color: 0xd3caec, depthWrite: false, transparent: true }),
      )
      this.scene.add(p)
      p.visible = false
      this.smoke.push(p)
    }
  }
  private buildTile(district: number, variant: number) {
    const details = tile(district, variant)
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
    return { details, solids, meshes, poses, count: 0 }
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
  render(r: Race, settings: Look, dt: number) {
    const { camera, sky, players } = this
    camera.aspect = innerWidth / innerHeight
    const player = players.get(settings.car)
    if (!player) return
    if (player.node.parent !== this.driver) this.driver.clear().add(player.node)
    player.drive(r.s, r.vx * (r.drifting ? 0.019 : -0.011), r.braking)
    player.flare.opacity = r.boosting ? 0.8 + 0.2 * Math.random() : 0
    player.lamps.opacity = r.braking ? 1.95 : 0.76
    const portrait = camera.aspect < 1
    const skyWidth = clamp(camera.aspect * 0.405, 0.3, 0.97)
    sky.repeat.set(skyWidth, (skyWidth * 2.5) / camera.aspect)
    sky.offset.x = (1 - skyWidth) * (0.5 + 0.6 * slope(r.s))
    this.track(r, dt)
    const still = settings.reduced
    const high = settings.camera === 1
    if (r.crash) this.impact = clamp(this.impact + dt / 0.72, 0, 1)
    this.effects.render(r, still, this.impact)
    const hit = still ? 0 : this.impact
    const shake = still ? 0 : r.crash ? 0.23 * (1 - hit) : r.scrape > 0 ? 0.085 : r.boosting ? 0.019 : 0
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
    this.updateTiles()
    sky.offset.y = 0.165 - sky.repeat.y * (high ? 0.66 : 0.606)
    const renderer = this.display.prepare(settings.quality)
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
    for (const o of this.traffic.values()) this.scene.remove(o)
    this.traffic.clear()
    this.smoke.forEach((p) => (p.visible = false))
    this.fov = 58
    this.roll = this.dark = this.impact = 0
  }
}
