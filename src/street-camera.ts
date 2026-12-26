import type * as T from 'three'
import { clamp } from './simulation'
import { finishX, finishZ, turnDuration, type FinishTurn } from './street-finish'
import type { StreetRace } from './street'

export function filmTurn(camera: T.PerspectiveCamera, turn: FinishTurn, age: number) {
  // Keep looking along the road while the tail swings out, then swing
  // past the nose as the car slows. Leave the upper third for the place.
  const t = clamp(age / turnDuration, 0, 1)
  const sweep = t * t * (3 - 2 * t)
  const angle = -turn.side * (0.15 * t + 0.49 * sweep)
  const reach = 9.8 - 3.4 * sweep + 1.4 * Math.sin(Math.PI * t)
  camera.position.set(Math.sin(angle) * reach, 2.85 - 1.34 * sweep, Math.cos(angle) * reach)
  camera.lookAt(0, 1.4 - 0.18 * sweep, 0)
  const width = 2 * reach * Math.tan(((51 - 13 * sweep) * Math.PI) / 360)
  camera.fov = (2 * Math.atan(Math.max(width, 6.5 / camera.aspect) / (2 * reach)) * 180) / Math.PI
  camera.updateProjectionMatrix()
}

type Driver = StreetRace['finishers'][number]
type Shot = {
  index: number
  subject: Driver
  next: Driver
  yaw: number
  lift: number
  still: boolean
}

// Scout the sweep once per cut. Cars can stop door to door or nose to tail.
// Move the lens to the clearer side, or raise it over a tightly packed group.
function scout(subject: Driver, others: Driver[], rear: boolean, wide: boolean) {
  const { pos } = subject
  const front = pos.angle + (rear ? Math.PI : 0)
  const spread = wide ? 0.58 : 0.36
  let best = Infinity,
    yaw = front,
    lift = 0
  for (const offset of [0.38, -0.38, 0.95, -0.95, 1.55, -1.55, 2.35, -2.35, Math.PI]) {
    const axis = front + offset
    let clearance = 2.6
    for (const car of others) {
      if (car === subject) continue
      const x = car.pos.x - pos.x,
        z = car.pos.z - pos.z
      for (const angle of [axis - spread, axis, axis + spread]) {
        const sin = Math.sin(angle),
          cos = Math.cos(angle)
        const along = clamp(x * sin - z * cos, 0, wide ? 13 : 6.6)
        clearance = Math.min(clearance, Math.hypot(x - along * sin, z + along * cos))
      }
    }
    const cost = Math.abs(offset) + (2.6 - clearance) * 2
    if (cost >= best) continue
    best = cost
    yaw = axis
    lift = (2.6 - clearance) * 1.8
  }
  return { yaw, lift }
}

export function filmLineup(
  camera: T.PerspectiveCamera,
  r: StreetRace,
  still: boolean,
  previous?: Shot,
): Shot {
  const clock = still ? 0 : r.finishAge - turnDuration
  const duration = 3.7
  const index = Math.floor(clock / duration)
  const t = still ? 0.5 : clock / duration - index
  const wide = index % 4 === 0
  const rear = index % 4 === 3
  let shot = previous
  if (!shot || index !== shot.index || shot.still !== still) {
    const finishers = r.finishers
    const ready = [r, ...finishers.filter((d) => d !== r && d.finish! <= r.time + index * duration)]
    const close = index - Math.floor(index / 4) - 1
    const subject = wide ? r : ready[close % ready.length]
    const next = still || rear ? r : ready[(close + 1) % ready.length]
    const view = still
      ? { yaw: r.turn!.heading + Math.PI, lift: 0 }
      : scout(subject, finishers, rear, wide)
    shot = { index, subject, next, still, ...view }
  }
  const { subject, yaw, lift } = shot
  // Follow the actual car if a later arrival nudges it during the shot.
  const x = still ? 0 : subject.pos.x - finishX
  const z = still ? 0 : subject.pos.z - finishZ
  const portrait = camera.aspect <= 1
  const direction = index % 2 ? 1 : -1
  const arc = yaw + direction * (t - 0.5) * (wide ? 1.16 : 0.72)
  const reach = still ? 32 : wide ? 13 - t * 3 : rear ? 5.8 : 5.6 + t * 1.15
  const height = still ? 19 : wide ? 6.3 - t * 3.7 : rear ? 1.8 - t : 0.62 + t * 0.57
  camera.position.set(x + Math.sin(arc) * reach, height + lift, z - Math.cos(arc) * reach)
  const focus = wide ? 0 : (1 - t) * 0.74
  camera.lookAt(x + Math.sin(yaw) * focus, 0.69, z - Math.cos(yaw) * focus)
  const width = still
    ? 65
    : wide
      ? 22 - 5 * t
      : rear
        ? 9.8 - 1.1 * t
        : index % 4 === 1
          ? 7.5 + 2.1 * t
          : 9.9 - 1.5 * t
  const distance = Math.hypot(reach, camera.position.y - 0.69)
  const across = portrait
    ? width * Math.max(0.7, camera.aspect * 1.1)
    : Math.max(width, camera.aspect * 3.6)
  camera.fov = (2 * Math.atan(across / (2 * distance * camera.aspect)) * 180) / Math.PI
  camera.setViewOffset(
    innerWidth,
    innerHeight,
    portrait ? 0 : -innerWidth * 0.205,
    portrait ? innerHeight * 0.29 : 0,
    innerWidth,
    innerHeight,
  )
  return shot
}
