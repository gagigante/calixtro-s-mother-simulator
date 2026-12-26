import type { DragRace, Pedals, Runner } from './drag.ts'
import {
  berth,
  civilianX,
  bands,
  gears,
  lanes,
  pace,
  redline,
  revs,
  underLorry,
  wreckX,
} from './drag.ts'
import { chassis } from './contact.ts'
import { approachSpeed, curvature, jumpSpeed } from './maps.ts'
import { clamp, lane } from './simulation.ts'

// Presses the same buttons as the player. Skill decides how often they miss.
export type Pilot = {
  skill: number
  noticed: Map<number, boolean>
  think: number
  shiftAt: number
  gear: number
  wait?: number
  // The bend this driver is judging, and how close to its limit they mean to go.
  bend?: number
  nerve?: number
  launch: (random: () => number) => number
}

function plan(p: Pilot, gear: number, random: () => number) {
  p.gear = gear
  p.wait = undefined
  const at = bands(gear)
  const roll = random()
  if (roll < p.skill) p.shiftAt = at.perfect + 20 + random() * (at.late - at.perfect - 40)
  else if (roll < p.skill + (1 - p.skill) * 0.62)
    p.shiftAt = at.good - 250 + random() * (at.perfect - at.good + 230)
  else {
    // Asleep at the wheel. Once in a while it costs the engine.
    p.shiftAt = redline * 0.985
    p.wait = 0.2 + random() ** 3 * 2.87
  }
}

function choose(race: DragRace, r: Runner, p: Pilot, random: () => number) {
  // On a two-way road everybody belongs on the right, and nobody lingers in the wrong lane.
  const mountain = !!race.map.touge
  const habit = mountain ? [9, 13, 0, 5] : [0, 0, 0, 0]
  const costs = lanes.map((i) => Math.abs(i - r.lane) * 4 + habit[i])
  const halfWidth = chassis[r.model].halfWidth + berth
  const sees = (id: number, odds: number) => {
    if (!p.noticed.has(id)) p.noticed.set(id, random() < odds)
    return p.noticed.get(id)
  }
  for (const o of race.obstacles) {
    // A car that is pulling away leaves room to tuck in behind it.
    if (mountain && o.s - r.s > 8.5 && pace(o) > r.speed + 4) continue
    if (race.shoves(r, o)) continue
    const wait = (o.s - r.s - 4) / Math.max(6, (r.speed - pace(o)) / 3.6)
    const solid = o.kind === 'car' || o.kind === 'broken'
    if (o.s - r.s < (solid ? -race.blind(r, o) : -3) || wait > 3.4) continue
    if (o.kind === 'hole' || o.kind === 'cones' || o.kind === 'branch') {
      if (wait < 1.9 && sees(o.id, p.skill)) costs[o.lane] += o.kind === 'cones' ? 30 : 46
      continue
    }
    // Two lanes bring twice the traffic, so everybody pays more attention.
    if (!sees(o.id, mountain ? 0.97 + 0.03 * p.skill : 0.9 + 0.1 * p.skill)) continue
    const urgency = 1000 - 180 * Math.max(0, wait)
    for (const i of lanes) {
      const blocked =
        o.kind === 'car'
          ? Math.abs(civilianX(o, race.time) - lane(i)) < 2.1 ||
            (o.signal !== undefined && o.swerve === i)
          : o.kind === 'broken'
            ? o.lane === i
            : underLorry(o, lane(i), race.time + Math.max(0, wait), halfWidth) === 'solid'
      if (blocked) costs[i] += urgency
      else if (o.kind === 'lorry') {
        // Prefer the middle of the opening, where a moving trailer leaves more room.
        const later = underLorry(o, lane(i), race.time + Math.max(0, wait) + 0.35, halfWidth)
        if (later === 'solid') costs[i] += 220
      }
    }
  }
  for (const o of race.racers) {
    if (o === r || o.airborne) continue
    const ahead = o.s - r.s
    if (o.out) {
      // A wreck can rest across two lanes. It costs as much as a hole.
      const wait = ahead / Math.max(8, (r.speed - o.speed) / 3.6)
      if (ahead > -5.5 && wait < 2.6)
        for (const i of lanes)
          if (Math.min(Math.abs(o.x - lane(i)), Math.abs(wreckX(o) - lane(i))) < 2.1) costs[i] += 46
    } else if (Math.abs(ahead) < 5.5) costs[o.lane] += 60
    else if (ahead > 0 && ahead < 45 && o.speed < r.speed + 3) costs[o.lane] += 14
  }
  let best = r.lane
  // Passing through an occupied lane is nearly as bad as staying in it.
  // With about a second left there is no time to get across, so it is worse.
  const crossing = (cost: number) => cost * (cost > 780 ? 1.3 : 0.7)
  const total = (i: number) => {
    let worst = costs[i]
    for (let j = r.lane; j !== i; j += Math.sign(i - r.lane))
      if (j !== r.lane) worst = Math.max(worst, crossing(costs[j]) + costs[i])
    return worst
  }
  for (const i of lanes) if (total(i) < total(best) - 2) best = i
  return best
}

// Whether whatever is ahead in this lane is already within braking distance.
function tailgating(race: DragRace, r: Runner, p: Pilot) {
  return race.obstacles.some((o) => {
    const solid = o.kind === 'broken' || o.kind === 'car'
    if (!solid || race.shoves(r, o) || p.noticed.get(o.id) === false) return false
    const gap = o.s - r.s - 4.8
    const closing = (r.speed - pace(o)) / 3.6
    // Stuck in the wrong lane, let the car alongside go ahead and tuck in behind it.
    if (o.kind === 'car' && o.oncoming)
      return gap > 0 && gap < closing * 3 && Math.abs(o.x - lane(r.lane)) < 1
    if (gap < -4 || gap > 90 || closing <= -1) return false
    const x = o.kind === 'car' ? civilianX(o, race.time) : lane(o.lane)
    const apart = Math.abs(x - r.x)
    // On the way out of the lane, what matters is getting clear in time.
    if (Math.abs(x - lane(r.lane)) > 2.1)
      return apart < 1.95 && gap > 0 && gap < closing * ((1.95 - apart) / 7 + 0.05)
    // From a standstill, creep up to the bumper to clear whatever blocks the side.
    return gap < (r.speed < 9 ? 1 : 3) + closing * 0.15 + closing ** 2 / 38
  })
}

// Slow down for the bend ahead. A poor judge is timid in most and far too fast in a few.
function corner(race: DragRace, r: Runner, p: Pilot, random: () => number) {
  const { map } = race
  const next = map.bends.findIndex(([from, length]) => from + length > r.s)
  if (p.bend !== next) {
    p.bend = next
    const sloppy = 1 - p.skill
    const blunder = random() < sloppy * 0.12 ? 0.08 + random() * 0.2 : 0
    p.nerve = 0.985 - random() * 0.4 * sloppy + blunder
  }
  // The pedal takes a moment to bite.
  const target = approachSpeed(map, r.s + r.speed * 0.03) * p.nerve!
  const brake = r.speed > target
  return { brake, ease: brake || r.speed > target - 4 }
}

export function pilot(race: DragRace, r: Runner, p: Pilot, random: () => number): Pedals {
  const pedals = (nitro: boolean, brake = false, gas = !brake) => ({ gas, brake, nitro })
  if (r.out || r.finish !== undefined || r.airborne) return pedals(false)
  if (p.gear !== r.gear) plan(p, r.gear, random)
  if (r.gear < gears.length - 1 && revs(r) >= p.shiftAt) {
    p.wait = (p.wait ?? 0) - 1 / 120
    if (p.wait <= 0) race.command(r, 'up')
  } else if (r.gear > 0 && r.cut <= 0 && revs(r) < 4200 && r.speed < gears[r.gear - 1] * 0.88)
    race.command(r, 'down')
  if (race.time >= p.think) {
    p.think = race.time + 0.1
    const target = choose(race, r, p, random)
    if (target !== r.lane) race.command(r, target < r.lane ? 'left' : 'right')
    // Running wide with nowhere better to go, steer back towards the inside.
    else if (race.time > r.pull && race.slid(r) > 0.6)
      race.command(r, curvature(race.map, r.s) < 0 ? 'left' : 'right')
  }
  const reserve = 40 * clamp(p.skill, 0, 1)
  const spend = r.gear >= 1 && r.fuel > reserve + (r.boosting ? 0 : 14)
  const { map } = race
  if (map.touge) {
    const { brake, ease } = corner(race, r, p, random)
    if (brake || tailgating(race, r, p)) return pedals(false, true)
    // Nitro only pays where there is road left to use it.
    return pedals(spend && !ease && approachSpeed(map, r.s + 70) > r.speed + 20, false, !ease)
  }
  if (!map.jump) return pedals(spend)
  // Save a little for the ramp, then spend whatever it takes to clear it.
  const left = map.jump.lip - r.s
  const needed = jumpSpeed(map.jump) + 25
  if (left > 0 && left < 420) return pedals(r.speed < needed || r.fuel > 30)
  return pedals(spend)
}
