// Test driver only. Generate the same digital inputs as the keyboard without
// changing the pose, checkpoint count, steering angle, speed or traffic.
import { dx, dz, heading, span, suggest } from '../src/course.ts'
import { neutral } from '../src/simulation.ts'

export function testDriver(style = 'drift') {
  let corner,
    missed = false
  return (r) => {
    const p = r.path
    const controls = { ...neutral, gas: true }
    const drift = style !== 'freio'
    const c = r.pos
    // Account for the remaining yaw as the rack recentres.
    const nose = c.angle + 0.069 * r.yawRate + 0.12 * r.spin
    const error = (angle) => Math.atan2(Math.sin(angle - nose), Math.cos(angle - nose))
    if (!corner) {
      const turn = suggest(p, r.gates)
      const start = drift ? Math.max(18, r.speed * 0.214 - 3) : 35
      if (turn && p.left < start) {
        const skip = !missed && (style === 'desvio' || (style === 'desvio final' && r.gates === 6))
        if (skip) missed = true
        corner = { target: heading(p, skip ? 0 : turn), drift: drift && !skip }
      } else if (turn && !drift && p.left < 70) {
        controls.gas = r.speed < 148
        controls.brake = r.speed > 158
      }
    }
    if (corner) {
      const angle = error((corner.target * Math.PI) / 2)
      if (Math.abs(angle) > 0.025) {
        controls.turn = Math.sign(angle)
        // Exit the slide early enough to trim the last few degrees on grip.
        controls.drift = corner.drift && Math.abs(angle) > 0.14
        controls.gas = drift || r.speed < 105 || Math.abs(angle) < 0.35
        return controls
      }
      if (p.dir !== corner.target || p.left < 90) return controls
      corner = undefined
    }
    const cross =
      -dz[p.dir] * (c.x - Math.round(c.x / span) * span) +
      dx[p.dir] * (c.z - Math.round(c.z / span) * span)
    const aim = (p.dir * Math.PI) / 2 - Math.atan((cross - 1.925) / 42)
    const delta = error(aim)
    controls.turn = Math.abs(delta) > 0.006 ? Math.sign(delta) : 0
    return controls
  }
}
