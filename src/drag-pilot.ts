import type { DragRace, Runner } from './drag.ts'
import {
  berth,
  civilianX,
  cruising,
  bands,
  gears,
  lanes,
  redline,
  revs,
  underLorry,
  wreckX,
} from './drag.ts'
import { chassis } from './contact.ts'
import { jumpSpeed } from './maps.ts'
import { clamp, lane } from './simulation.ts'

// Presses the same buttons as the player. Skill decides how often they miss.
export type Pilot = {
  skill: number
  noticed: Map<number, boolean>
  think: number
  shiftAt: number
  gear: number
  wait?: number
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
  const costs = lanes.map((i) => Math.abs(i - r.lane) * 4)
  const halfWidth = chassis[r.model].halfWidth + berth
  const sees = (id: number, odds: number) => {
    if (!p.noticed.has(id)) p.noticed.set(id, random() < odds)
    return p.noticed.get(id)
  }
  for (const o of race.obstacles) {
    const speed = o.kind === 'car' ? cruising : 0
    const wait = (o.s - r.s - 4) / Math.max(6, (r.speed - speed) / 3.6)
    if (o.s - r.s < (o.kind === 'car' ? -5.2 : -3) || wait > 3.4) continue
    if (o.kind === 'hole' || o.kind === 'cones') {
      if (wait < 1.9 && sees(o.id, p.skill)) costs[o.lane] += o.kind === 'hole' ? 46 : 30
      continue
    }
    if (!sees(o.id, 0.9 + 0.1 * p.skill)) continue
    const urgency = 1000 - 180 * Math.max(0, wait)
    for (const i of lanes) {
      const blocked =
        o.kind === 'car'
          ? Math.abs(civilianX(o, race.time) - lane(i)) < 2.1 ||
            (o.signal !== undefined && o.swerve === i)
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

export function pilot(race: DragRace, r: Runner, p: Pilot, random: () => number) {
  if (r.out || r.finish !== undefined || r.airborne) return false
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
  }
  // Save a little for the ramp, then spend whatever it takes to clear it.
  const left = race.map.lip - r.s
  const needed = jumpSpeed(race.map) + 25
  if (left > 0 && left < 420) return r.speed < needed || r.fuel > 30
  const reserve = 40 * clamp(p.skill, 0, 1)
  return r.gear >= 1 && r.fuel > reserve + (r.boosting ? 0 : 14)
}
