import * as T from 'three'
import type { Display } from './display'
import { buildFacade } from './facade'
import { Opening } from './opening'
import type { Look } from './world'

// Map CSS pixels onto the plane one metre in front of the windows. The browser
// applies the same perspective divide to the lettering and its pointer targets.
function project(
  element: Element & ElementCSSInlineStyle,
  view: T.Matrix4,
  y: number,
  width: number,
  height: number,
  pixelsWide: number,
  pixelsHigh: number,
) {
  const model = new T.Matrix4()
    .makeScale(width / pixelsWide, -height / pixelsHigh, 1)
    .setPosition(-width / 2, y + height / 2, 1)
  const e = model.premultiply(view).elements
  // Keep the perspective (w), but flatten depth for DOM stacking.
  e[2] = e[6] = e[14] = e[8] = e[9] = e[11] = 0
  e[10] = 1
  element.style.width = pixelsWide + 'px'
  element.style.height = pixelsHigh + 'px'
  element.style.transform = 'matrix3d(' + e.map((n) => n / e[15]).join(',') + ')'
}

// Count 30 Hz intervals with a small tolerance for rounded animation timestamps.
function frameAt(time: number) {
  return Math.floor((time + 0.0005) * 30)
}

export class MenuScene {
  private facade = buildFacade()
  private sky = this.facade.scene.background
  private camera = new T.PerspectiveCamera(47, 1, 0.5, 350)
  private time = 0
  private elapsed = 0
  private travel = 0
  private opening?: Opening
  private sampleTime = 0
  private sampleFrames = 0
  private lightBackground = false
  private viewportPixels = 0

  constructor(private display: Display) {}

  startOpening(settings: Look) {
    if (settings.quality === 0) return
    this.opening = new Opening(this.facade)
  }

  get playingOpening() {
    return !!this.opening
  }

  get openingRemaining() {
    return this.opening?.remaining ?? 0
  }

  finishOpening() {
    this.opening?.dispose()
    this.opening = undefined
  }

  resetPan() {
    this.travel = 0
    this.elapsed = 0
  }

  // If Normal stays below 24 fps, use the light pixel budget for the scenery
  // until the viewport or graphics setting changes. Keep the camera animated.
  private backgroundQuality(quality: number, steadyTime: number) {
    const pixels = quality === 1 ? innerWidth * innerHeight * devicePixelRatio ** 2 : 0
    if (pixels !== this.viewportPixels) {
      this.viewportPixels = pixels
      this.lightBackground = false
      this.sampleTime = this.sampleFrames = 0
    }
    if (quality === 1 && steadyTime && !this.lightBackground) {
      this.sampleTime += steadyTime
      this.sampleFrames++
      if (this.sampleTime >= 1.5) {
        this.lightBackground = this.sampleFrames < this.sampleTime * 24
        this.sampleTime = this.sampleFrames = 0
      }
    }
    return this.lightBackground ? 0 : quality
  }

  // Keep ticking during the opening, camera sway or pan, including frames skipped at 30 Hz.
  render(settings: Look, home: boolean, dt = 0) {
    const still = settings.quality === 0
    let steadyTime = 0
    // A forced draw also reattaches the projection after UI changes and resizes.
    if (dt && !this.opening) {
      if (still || (!home && this.travel === 1)) return false
      this.elapsed += dt
      if (frameAt(this.time + this.elapsed) === frameAt(this.time)) return true
      if (home && this.travel === 0) steadyTime = this.elapsed
      this.time += this.elapsed
      const step = this.elapsed / 0.55
      this.travel = home ? Math.max(0, this.travel - step) : Math.min(1, this.travel + step)
      this.elapsed = 0
    }
    if (still) this.travel = home ? 0 : 1
    const t = still ? 0 : this.time
    const pan = this.travel * this.travel * (3 - 2 * this.travel)
    const { scene, banner, rooms, reflection } = this.facade
    const camera = this.camera
    const aspect = innerWidth / innerHeight
    const portrait = aspect <= 1
    const sway = Math.sin(t * 0.25)
    camera.aspect = aspect
    camera.fov = portrait ? 56 : 47
    camera.position.set(
      (portrait ? -4 : -6.25) + sway * (portrait ? 0.65 : 1.5),
      (portrait ? 4 : 2.2) + 0.36 * Math.sin(t * 0.32),
      (portrait ? 42 : 43) + 0.42 * Math.sin(t * 0.19) - pan * 4,
    )
    camera.lookAt((portrait ? 0 : Math.min(4.5, (aspect - 1) * 7)) + pan * 8, 20 - pan * 5, 0)
    camera.updateProjectionMatrix()
    reflection.position.x = -sway * 1.6 + pan * 2
    rooms[0].opacity = 0.06 + 0.05 * Math.sin(t * 0.72)
    rooms[1].opacity = 0.05 + 0.04 * Math.sin(t * 0.56 + 2)
    banner.visible = home
    const width = portrait ? Math.min(31, 45 * aspect) : Math.min(45, 31 * aspect)
    if (home) {
      banner.position.y = portrait ? 33 : 31.6
      banner.scale.set(width * 1.14, width * 0.22, 1)
    }
    const opening = this.opening
    const renderer = this.display.prepare(this.backgroundQuality(settings.quality, steadyTime))
    // In narrow portrait the opaque 64 m facade covers the viewport throughout
    // the menu sway and pan. The opening flies outside that footprint.
    scene.background = opening || aspect > 0.7 ? this.sky : null
    const activeCamera = opening ? opening.render(renderer, camera, dt) : camera
    if (!opening) renderer.render(scene, camera)
    if (opening?.remaining === 0) this.finishOpening()
    if (banner.visible) {
      const view = new T.Matrix4()
        .makeScale(innerWidth / 2, -innerHeight / 2, 1)
        .setPosition(innerWidth / 2, innerHeight / 2, 0)
        .multiply(activeCamera.projectionMatrix)
        .multiply(activeCamera.matrixWorldInverse)
      project(
        document.getElementById('logo')!,
        view,
        portrait ? 33 : 31.3,
        width,
        width * 0.26,
        2000,
        520,
      )
      project(
        document.querySelector<HTMLElement>('.home nav')!,
        view,
        portrait ? 18 : 15.9,
        portrait ? width * 1.12 : Math.min(41, 31 * aspect),
        portrait ? 17 : 14.8,
        1640,
        portrait ? 865 : 655,
      )
    }
    return this.playingOpening || (!still && (home || this.travel < 1))
  }
}
