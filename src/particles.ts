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
  render(r: Race, still: boolean, impact: number) {
    this.lines.visible = !still && (r.boosting || r.crash || r.scrape > 0)
    if (!this.lines.visible) return
    const speed = r.boosting && !r.crash && !r.scrape
    this.material.color.set(speed ? 0x82dcff : 0xffb843)
    this.material.opacity = speed ? 0.38 : r.crash ? Math.max(0, 1 - impact) : 0.83
    for (const [i, seed] of this.seeds.entries()) {
      const { x, y, z, age } = seed
      if (speed) {
        const dx = r.x + Math.sign(x) * (2.7 + Math.abs(x) * 6)
        const dz = 6 - ((((age - r.time * 1.85) % 1) + 1) % 1) * 34
        this.positions.setXYZ(i * 2, dx, y * 5, dz)
        this.positions.setXYZ(i * 2 + 1, dx, y * 5, dz - 1 - z * 4)
      } else {
        const time = r.crash ? impact * ((age + 0.65) * 0.47) : (r.time + age) % 0.29
        const dx = r.x + (r.crash ? 0 : Math.sign(r.x))
        const vx = x * 10,
          vy = y * (r.crash ? 10 : 5),
          vz = z * 13
        for (let j = 0; j < 2; j++) {
          const t = Math.max(0, time - j * 0.025)
          this.positions.setXYZ(
            i * 2 + j,
            dx + vx * t,
            0.52 + vy * t - 13 * t * t,
            (r.crash ? -1.92 : 0) + vz * t,
          )
        }
      }
    }
    this.positions.needsUpdate = true
  }
}
