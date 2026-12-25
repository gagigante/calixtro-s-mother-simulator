import * as T from 'three'
import type { Race } from './simulation'

const count = 90
export class Particles {
  private paths = new T.BufferGeometry()
  private positions = new T.BufferAttribute(new Float32Array(count * 6), 3)
  private material = new T.LineBasicMaterial({
    blending: T.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  })
  lines = new T.LineSegments(this.paths, this.material)
  private seeds = Array.from({ length: count }, () => ({
    x: Math.random() * 2 - 1,
    y: Math.random(),
    z: Math.random(),
    age: Math.random(),
  }))
  constructor() {
    this.paths.setAttribute('position', this.positions)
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
    this.paths.setDrawRange(0, flash ? 2 * Math.ceil(count * (0.14 + force * 0.86)) : 2 * count)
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
