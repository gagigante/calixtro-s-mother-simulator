import * as T from 'three'
import type { Display } from './display'
import type { Look, PlayerCar } from './world'
import { buildWorkshop } from './workshop-scene'

const lane = -0.68
const facing = lane - Math.PI / 2

export class Workshop {
  private scene = buildWorkshop()
  private camera = new T.PerspectiveCamera(32, 1, 0.05, 80)
  private prepared = new Map<PlayerCar, boolean>()
  private current?: PlayerCar
  private incoming?: PlayerCar
  private elapsed = 0
  private repeatUntil = 0
  private dirty = true
  private width = 0
  private height = 0

  constructor(private display: Display) {}

  reset() {
    this.repeatUntil = 0
    this.current?.node.removeFromParent()
    this.incoming?.node.removeFromParent()
    this.dirty = true
    this.current = this.incoming = undefined
  }

  // The first draw can block while WebGL compiles a model's materials.
  // Do that while the previous car is still parked, once per model.
  private async precompile(car: PlayerCar, quality: number) {
    try {
      const renderer = this.display.prepare(quality)
      await renderer.compileAsync(car.node, this.camera, this.scene)
    } catch (error) {
      // Three.js can still compile on the first draw.
      console.warn('Pré-compilação do carro indisponível', error)
    }
    this.prepared.set(car, true)
  }

  setRepeating(repeat: boolean) {
    // Keep the label moving, but skip intermediate downloads. Bound the wait if keyup is lost.
    this.repeatUntil = repeat ? performance.now() + 120 : 0
  }

  prepare(car: PlayerCar, quality: number) {
    if (this.repeatUntil > performance.now() && !this.prepared.has(car)) return 'loading'
    const status = car.prepare()
    if (status !== 'ready') return status
    if (!this.prepared.has(car)) {
      this.prepared.set(car, false)
      void this.precompile(car, quality)
    }
    return this.prepared.get(car) ? 'ready' : 'loading'
  }

  private pose(car: PlayerCar, distance: number, braking = false) {
    const { node } = car
    if (node.parent !== this.scene) this.scene.add(node)
    node.position.set(Math.cos(lane) * distance - 0.22, 0, -Math.sin(lane) * distance)
    node.rotation.set(0, facing, 0)
    car.drive(distance / node.scale.x, 0, braking)
    car.flare.opacity = 0
    car.lamps.opacity = braking ? 1.8 : 0.42
  }

  render(target: PlayerCar | undefined, { reduced, quality }: Look, dt: number) {
    if (
      !this.dirty &&
      !this.incoming &&
      (!target || this.current === target) &&
      this.width === innerWidth &&
      this.height === innerHeight
    )
      return false
    this.dirty = false
    this.width = innerWidth
    this.height = innerHeight
    const camera = this.camera
    camera.aspect = innerWidth / innerHeight
    const halfWidth = Math.max(2.52 + Math.min(camera.aspect, 2) * 0.92, 2.34 * camera.aspect)
    camera.fov = T.MathUtils.radToDeg(2 * Math.atan(halfWidth / (6.35 * camera.aspect)))
    camera.position.set(0, 1.62, 6.35)
    camera.lookAt(0, 0.62, 0)
    camera.updateProjectionMatrix()

    // Keep the old car on the floor until the next GLB is ready. During a
    // handoff, subsequent presses only change the next requested destination.
    if (target && target !== this.current && !this.incoming) {
      if (reduced) {
        this.current?.node.removeFromParent()
        this.current = target
      } else {
        this.incoming = target
        this.elapsed = 0
      }
    }

    const car = this.current
    if (this.incoming) {
      this.elapsed += dt
      if (car) {
        const out = Math.min(1, this.elapsed / 0.72)
        if (out < 1) this.pose(car, 9.2 * out ** 2)
        else car.node.removeFromParent()
      }
      const delay = car ? 0.055 : 0
      const into = T.MathUtils.clamp((this.elapsed - delay) / 1.05, 0, 1)
      // Both cars follow the same lane. The far end projects to the left,
      // so the approaching car must travel farther than the departing one.
      const remaining = (1 - into) ** 2
      const approach = (-8.8 * remaining) / (1 - 0.75 * remaining)
      this.pose(this.incoming, approach, into > 0.4 && into < 0.97)
      if (into === 1) {
        this.current = this.incoming
        this.incoming = undefined
      }
    } else if (car) this.pose(car, 0)
    this.display.draw(this.scene, camera, quality)
    return !!this.incoming || (!!target && target !== this.current)
  }
}
