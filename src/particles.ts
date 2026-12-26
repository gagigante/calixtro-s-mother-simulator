import * as T from 'three'
import type { Race } from './simulation'

const count = 90
export class Particles {
  private positions = new T.BufferAttribute(new Float32Array(count * 6), 3)
  private material = new T.LineBasicMaterial({
    blending: T.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  })
  lines = new T.LineSegments(new T.BufferGeometry(), this.material)
  private seeds = Array.from({ length: count }, () => ({
    x: Math.random() * 2 - 1,
    y: Math.random(),
    z: Math.random(),
    age: Math.random(),
  }))
  constructor() {
    this.lines.geometry.setAttribute('position', this.positions)
    this.lines.frustumCulled = false
  }
  render(r: Race, still: boolean, crashProgress: number, yaw: number) {
    const strike = r.impact
    const age = strike ? r.time - strike.time : Infinity
    const force = strike?.strength ?? 0
    const flash = strike && (r.crash || age < 0.18 + force * 0.21)
    this.lines.visible = !still && (!!flash || r.boosting || r.scrape > 0)
    if (!this.lines.visible) return
    const speed = r.boosting && !flash && !r.scrape
    const progress = r.crash ? crashProgress : age / (0.18 + force * 0.21)
    const side = (flash ? strike.side : Math.sign(r.x)) || 0
    const front = flash ? strike.ahead : 0
    const dx = r.x + side * Math.cos(yaw) - front * Math.sin(yaw)
    const dz = -front * Math.cos(yaw) - side * Math.sin(yaw)
    this.lines.geometry.setDrawRange(0, flash ? 2 * Math.ceil(count * (0.14 + force * 0.86)) : 2 * count)
    this.material.color.set(speed ? 0x82dcff : 0xffb843)
    this.material.opacity = speed ? 0.38 : flash ? (1 - progress) * (0.44 + force * 0.56) : 0.83
    for (const [i, seed] of this.seeds.entries()) {
      const { x, y, z, age } = seed
      if (speed) {
        const dx = r.x + Math.sign(x) * (2.7 + Math.abs(x) * 6)
        const dz = 6 - ((((age - r.time * 1.85) % 1) + 1) % 1) * 34
        this.positions.setXYZ(i * 2, dx, y * 5, dz)
        this.positions.setXYZ(i * 2 + 1, dx, y * 5, dz - 1 - z * 4)
      } else {
        const time = flash ? progress * (age + 0.65) * (r.crash ? 0.47 : 0.28) : (r.time + age) % 0.29
        const vx = x * (flash ? 5 + force * 8 : 10) + side * 3,
          vy = y * (flash ? 4 + force * 8 : 5),
          vz = z * (flash ? 9 + 12 * force : 13)
        for (let j = 0; j < 2; j++) {
          const t = Math.max(0, time - j * 0.025)
          this.positions.setXYZ(i * 2 + j, dx + vx * t, 0.52 + vy * t - 13 * t * t, dz + vz * t)
        }
      }
    }
    this.positions.needsUpdate = true
  }
}

// A short shower from a low point under the rear bumper. Local coordinates
// follow the car through turns, independently of nitro and impact particles.
export class GroundSparks extends T.LineSegments<T.BufferGeometry, T.LineBasicMaterial> {
  private start = 0
  private last = -1
  private origin = 0
  private seeds = Array.from({ length: 44 }, () => ({
    delay: Math.random() * 0.19,
    side: Math.random() * 8 - 4,
    lift: 0.6 + Math.random() * 2.8,
    drag: 0.13 + Math.random() * 0.24,
  }))
  private positions = new T.BufferAttribute(new Float32Array(this.seeds.length * 6), 3)

  constructor() {
    super(
      new T.BufferGeometry(),
      new T.LineBasicMaterial({
        blending: T.AdditiveBlending,
        transparent: true,
        vertexColors: true,
        depthWrite: false,
      }),
    )
    this.visible = false
    this.frustumCulled = false
    this.geometry.setAttribute('position', this.positions)
    const colors = this.seeds.flatMap(() => [1, 0.79, 0.34, 1, 0.12, 0.01])
    this.geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  }

  update(speed: number, time?: number) {
    this.visible = false
    if (time === undefined || speed < 140) {
      this.last = -1
      return
    }
    // Use race time so pausing, slow motion and frame rate don't affect the cadence.
    const first = this.last < 0 || time < this.last
    this.last = time
    if (first || time - this.start > 0.4) {
      this.start = time + (first ? 0.3 + Math.random() * 0.7 : 1.1 + Math.random() * 2.4)
      this.origin = (Math.random() - 0.5) * 1.18
    }
    const age = time - this.start
    if (age < 0) return
    this.material.opacity = Math.min(1, (0.4 - age) * 8)
    let n = 0
    for (const seed of this.seeds) {
      const elapsed = age - seed.delay
      if (elapsed <= 0 || elapsed > 0.21) continue
      for (let j = 0; j < 2; j++) {
        const t = Math.max(0, elapsed - j * 0.018)
        const height = seed.lift * t - 14 * t * t
        this.positions.setXYZ(
          n++,
          this.origin + seed.side * t,
          0.024 + Math.max(0, height),
          1.78 + (t * seed.drag * speed) / 3.6,
        )
      }
    }
    this.visible = n > 0
    this.geometry.setDrawRange(0, n)
    this.positions.needsUpdate = true
  }
}
