import type { Pose } from './course.ts'

// Metres to the centre of each bumper and side panel (exclude mirrors).
// Mass and steering response are game tuning, not factory specifications.
const palio = { halfLength: 2.1, halfWidth: 0.9, mass: 1.04, response: 1.12, grip: 0.91 }
export const chassis = {
  fluence: { halfLength: 2.29, halfWidth: 0.91, mass: 1.32, response: 1, grip: 1 },
  palio,
  palioMordeFronha: palio,
  palioKayko: palio,
  argo: { halfLength: 2.01, halfWidth: 0.88, mass: 1.15, response: 1.06, grip: 1.02 },
  hb20: { halfLength: 1.97, halfWidth: 0.86, mass: 1.09, response: 1.09, grip: 0.96 },
  creta: { halfLength: 2.12, halfWidth: 0.92, mass: 1.38, response: 1, grip: 1 },
  weekend: { halfLength: 2.15, halfWidth: 0.86, mass: 1.22, response: 1, grip: 1 },
  cruze: { halfLength: 2.25, halfWidth: 0.89, mass: 1.28, response: 1, grip: 1 },
  gol: { halfLength: 2.14, halfWidth: 0.89, mass: 1.03, response: 1.1, grip: 0.96 },
  golf: { halfLength: 2.07, halfWidth: 0.9, mass: 1.22, response: 1.04, grip: 1.1 },
}
export type Model = keyof typeof chassis
type Shape = { halfLength: number; halfWidth: number; mass: number }
// Coupé, SUV and hatchback.
export const trafficShapes = [1.16, 1.56, 0.98].map((mass) => ({
  halfLength: 2.3,
  halfWidth: 1,
  mass,
}))

// Local right and forward speed in m/s. A sliding vehicle need not be moving
// in the direction its body faces. Positive rotation is clockwise from north.
export type Body = {
  pos: Pose
  shape: Shape
  course: number
  forward: number
  right: number
  spin: number
}
export type Kick = NonNullable<ReturnType<typeof collision>>['first']
export type Impact = {
  time: number
  strength: number
  side: number
  ahead: number
  twist: number
}

const rounding = 0.4
function frame({ pos, shape }: Body) {
  const sin = Math.sin(pos.angle),
    cos = Math.cos(pos.angle)
  return { sin, cos, w: shape.halfWidth - rounding, l: shape.halfLength - rounding }
}
type Frame = ReturnType<typeof frame>
function extent(f: Frame, x: number, z: number) {
  return f.w * Math.abs(f.cos * x + f.sin * z) + f.l * Math.abs(f.sin * x - f.cos * z)
}

// Find the span of the supporting face on the tangent (-nz, nx).
// Nearly parallel bumpers share the overlap instead of switching corners.
function support(f: Frame, nx: number, nz: number) {
  const right = f.cos * nx + f.sin * nz,
    forward = f.sin * nx - f.cos * nz
  if (Math.abs(right) < 0.025) return { mid: 0, span: f.w }
  if (Math.abs(forward) < 0.025) return { mid: 0, span: f.l }
  return { mid: Math.sign(right) * f.w * forward - Math.sign(forward) * f.l * right, span: 0 }
}

function velocity(b: Body, x: number, z: number) {
  const sin = Math.sin(b.course),
    cos = Math.cos(b.course)
  return {
    x: b.forward * sin + b.right * cos - b.spin * z,
    z: -b.forward * cos + b.right * sin + b.spin * x,
  }
}

// Separating axes of the two oriented rectangles, then the rounded corner
// between adjacent faces. The normal points from a towards b.
function overlap(af: Frame, bf: Frame, dx: number, dz: number) {
  let nx = 0,
    nz = 0,
    gap = -Infinity,
    face = 0
  function axis(x: number, z: number) {
    const distance = dx * x + dz * z
    const reach = extent(af, x, z)
    const separation = Math.abs(distance) - reach - extent(bf, x, z)
    if (separation > gap) {
      const sign = distance < 0 ? -1 : 1
      nx = x * sign
      nz = z * sign
      gap = separation
      face = reach
    }
    return separation < 2 * rounding
  }
  if (!axis(af.cos, af.sin) || !axis(af.sin, -af.cos) || !axis(bf.cos, bf.sin) || !axis(bf.sin, -bf.cos))
    return

  const left = support(af, nx, nz),
    right = support(bf, -nx, -nz)
  const other = dz * nx - dx * nz - right.mid
  const lo = Math.max(left.mid - left.span, other - right.span)
  const hi = Math.min(left.mid + left.span, other + right.span)
  // Contact point halfway between the two supporting surfaces.
  const along = (lo + hi) / 2
  const x = nx * (face + gap / 2) - nz * along
  const z = nz * (face + gap / 2) + nx * along
  if (lo > hi && gap > 0) {
    const offset = Math.sign(other - left.mid) * (lo - hi)
    const distance = Math.hypot(gap, offset)
    if (distance >= 2 * rounding) return
    const x = (nx * gap - nz * offset) / distance
    nz = (nz * gap + nx * offset) / distance
    nx = x
    gap = distance
  }
  return { nx, nz, x, z, depth: 2 * rounding - gap }
}

export function collision(a: Body, b: Body, dt: number) {
  const af = frame(a),
    bf = frame(b)
  let dx = b.pos.x - a.pos.x,
    dz = b.pos.z - a.pos.z
  let contact = overlap(af, bf, dx, dz)
  if (!contact) return
  // At 300 km/h the nose advances almost 70 cm per tick. Recover the first
  // normal on a bevel before it can turn into a side-on resting contact.
  let elapsed = 0
  const u = velocity(a, 0, 0),
    v = velocity(b, 0, 0)
  const mx = u.x - v.x,
    mz = u.z - v.z
  if (contact.depth > 0.01 && !overlap(af, bf, dx + mx * dt, dz + mz * dt)) {
    let limit = dt
    for (let i = 0; i < 6; i++) {
      const t = (elapsed + limit) / 2
      const earlier = overlap(af, bf, dx + mx * t, dz + mz * t)
      if (earlier) {
        contact = earlier
        elapsed = t
      } else limit = t
    }
    dx += mx * elapsed
    dz += mz * elapsed
  }
  const { nx, nz, x, z } = contact
  const va = velocity(a, x, z),
    vb = velocity(b, x - dx, z - dz)
  const vx = va.x - vb.x,
    vz = va.z - vb.z
  const closing = Math.max(0, vx * nx + vz * nz)
  const rubbing = vz * nx - vx * nz
  // Only compressive velocity bounces. Limit friction so a side scrape
  // preserves most of the speed parallel to the door.
  const normal = closing * (1.04 + 0.11 * Math.min(1, closing / 30))
  const friction = Math.min(normal * 0.13, Math.max(-normal * 0.13, rubbing * 0.32))
  const jx = nx * normal - nz * friction,
    jz = nz * normal + nx * friction
  const depth = Math.max(0, contact.depth + elapsed * (mx * nx + mz * nz))
  const mass = a.shape.mass + b.shape.mass
  function kick(body: Body, share: number, px: number, pz: number) {
    const sin = Math.sin(body.course),
      cos = Math.cos(body.course)
    return {
      dx: nx * depth * share,
      dz: nz * depth * share,
      forward: (jx * sin - jz * cos) * share,
      right: (jx * cos + jz * sin) * share,
      // The suspension absorbs small forces while rubbing. Without this
      // a queue of cars would steer each other even at walking speed.
      twist: (px * jz - pz * jx) * share * Math.min(1, closing / 4),
    }
  }
  const first = kick(a, -b.shape.mass / mass, x, z)
  const second = kick(b, a.shape.mass / mass, x - dx, z - dz)
  const strength = Math.min(1, (closing + Math.min(6, Math.abs(rubbing) * 0.1)) / 45)
  const impact = {
    side: x * af.cos + z * af.sin,
    ahead: x * af.sin - z * af.cos,
    twist: first.twist,
    strength,
  }
  return { first, second, impact, closing, depth }
}
