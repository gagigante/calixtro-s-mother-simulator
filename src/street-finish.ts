import type { Body, Kick } from './contact.ts'
import { checkpoints, col, constrain, row, span } from './course.ts'
import { clamp } from './simulation.ts'

const last = checkpoints.at(-1)!
export const finishX = col(last) * span
export const finishZ = row(last) * span
export const turnDuration = 2.65

// The handbrake supplies a short yaw impulse. After that only tyre forces,
// kerbs and contact with other cars decide where the car comes to rest.
export class FinishTurn {
  readonly body: Body
  readonly heading: number
  readonly side: number
  private readonly brake: number
  private readonly lock: number
  private readonly torque: number
  private readonly drag: number
  private elapsed = 0

  constructor(entry: Body, grip: number, random: () => number) {
    const { pos, course, forward, right, spin } = entry
    this.heading = course + Math.atan2(right, forward)
    this.body = { ...entry, course: this.heading, forward: Math.hypot(forward, right), right: 0 }
    const offset = (pos.x - finishX) * Math.cos(course) + (pos.z - finishZ) * Math.sin(course)
    // Carry an existing flick through the line. Otherwise drivers tend
    // to turn into the intersection, with some preferring the other side.
    this.side =
      Math.abs(spin) > 0.45 ? Math.sign(spin) : random() < clamp(0.5 - offset * 0.09, 0.1, 0.9) ? 1 : -1
    this.brake = (0.86 + 0.28 * random()) * Math.sqrt(grip)
    this.lock = 0.19 + 0.1 * random()
    // A driver already cornering needs less rotation from the handbrake.
    // A subsequent impact is free to interrupt or amplify that rotation.
    const flick = 4.13 + 0.55 * random()
    this.torque = (this.side * flick - spin) / this.lock
    this.drag = (3.45 + 0.5 * random()) * Math.sqrt(grip)
  }

  get speed() {
    return Math.hypot(this.body.forward, this.body.right)
  }

  get stopped() {
    return this.elapsed >= this.lock && !this.body.spin && !this.body.forward && !this.body.right
  }

  hit(kick: Kick) {
    const b = this.body
    b.pos.x += kick.dx
    b.pos.z += kick.dz
    constrain(b.pos)
    b.forward += kick.forward
    b.right += kick.right
    b.spin = clamp(b.spin + kick.twist * 0.12, -5.25, 5.25)
  }

  step(dt: number) {
    if (this.stopped) return 0
    const b = this.body
    const locked = clamp(this.lock - this.elapsed, 0, dt)
    this.elapsed += dt
    const spin = b.spin
    b.spin += this.torque * locked
    b.spin = Math.sign(b.spin) * Math.max(0, Math.abs(b.spin) - this.drag * (dt - locked))
    const angle = b.pos.angle + ((spin + b.spin) * dt) / 2

    // Velocity remains in the approach frame as the body rotates. The
    // remaining lateral grip bends the slide, even after a glancing blow.
    const speed = this.speed
    const slip = angle - this.heading - Math.atan2(b.right, b.forward)
    const bend = Math.sin(2 * slip) * this.brake * 0.64 * dt
    const loss = (14.5 + 0.025 * speed * speed) * this.brake * dt
    const scale = speed > 0 ? Math.max(0, 1 - loss / speed) : 0
    const forward = scale * (b.forward * Math.cos(bend) - b.right * Math.sin(bend))
    const right = scale * (b.right * Math.cos(bend) + b.forward * Math.sin(bend))
    const along = ((b.forward + forward) * dt) / 2
    const across = ((b.right + right) * dt) / 2
    b.forward = forward
    b.right = right
    const sin = Math.sin(this.heading),
      cos = Math.cos(this.heading)
    const pos = {
      x: b.pos.x + along * sin + across * cos,
      z: b.pos.z - along * cos + across * sin,
      angle,
    }
    const { x, z } = pos
    if (constrain(pos) && (pos.x !== x || pos.z !== z)) {
      const dx = pos.x - x,
        dz = pos.z - z
      const length = Math.hypot(dx, dz)
      const normal = (dx * sin - dz * cos) / length
      const lateral = (dx * cos + dz * sin) / length
      const into = Math.min(0, forward * normal + right * lateral)
      b.forward -= into * normal
      b.right -= into * lateral
      b.spin *= 0.82
    }
    const roll = (pos.x - b.pos.x) * Math.sin(angle) - (pos.z - b.pos.z) * Math.cos(angle)
    b.pos = pos
    return roll
  }
}
