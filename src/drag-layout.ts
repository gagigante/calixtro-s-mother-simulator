import { lanes, type Obstacle } from './drag.ts'
import { cornerSpeed, type Jump, type TrackMap } from './maps.ts'
import { clamp, lane } from './simulation.ts'

// Moment a clean run reaches a point of the road. Traffic is timed to meet the pack there.
type Due = (s: number) => number

// Draw the obstacles of one race. The same dice always give the same road.
export function layout(map: TrackMap, random: () => number, due: Due): Obstacle[] {
  return map.jump ? highway(map, map.jump, random, due) : mountain(map, random, due)
}

function highway(map: TrackMap, jump: Jump, random: () => number, due: Due) {
  const list: Obstacle[] = []
  let id = 0
  const base = (s: number) => ({ id: id++, s, hit: new Map<number, number>() })
  const pick = <T>(from: T[]) => from.splice(Math.floor(random() * from.length), 1)[0]

  const crossings = [...map.crossings]
  const used = [pick(crossings)]
  if (random() < 0.55) used.push(pick(crossings))
  for (const s of used) list.push({ ...base(s), kind: 'lorry', dir: random() < 0.5 ? 1 : -1 })
  // Traffic keeps its distance from a lorry even when the pack arrives late.
  const near = (s: number) => used.find((at) => s > at - 230 && s < at + 205)

  // Each wave leaves a lane open next to the previous opening.
  let open = 1 + Math.floor(random() * 2)
  const openings: { s: number; lane: number }[] = [{ s: 0, lane: open }]
  const last = jump.lip - 400
  for (let s = 430 + random() * 40; s < last; s += 128 + (s / last) * 46 + random() * 36) {
    for (let at = near(s); at !== undefined; at = near(s)) s = at + 205 + random() * 12
    if (s >= last) break
    open = clamp(open + Math.floor(random() * 3) - 1, 0, 3)
    openings.push({ s, lane: open })
    const free = lanes.filter((i) => i !== open)
    const count = 1 + Number(random() < 0.5 + (0.3 * s) / last)
    const taken: number[] = []
    for (let i = 0; i < count; i++) taken.push(pick(free))
    taken.forEach((at, i) => {
      const meet = s + random() * 6
      const beside = free.filter((l) => Math.abs(l - at) === 1)
      const swerve = i === 0 && beside.length && random() < 0.6 ? beside[0] : undefined
      list.push({
        ...base(meet),
        kind: 'car',
        x: lane(at),
        meet,
        due: due(meet),
        model: Math.floor(random() * 3),
        color: Math.floor(random() * 7),
        aside: 0,
        swerve,
      })
    })
  }
  // Holes and cones only cost speed, so they may tempt but never seal the open lane.
  for (let s = 170 + random() * 40; s < jump.lip - 150; s += 74 + random() * 62) {
    if (used.some((at) => Math.abs(at - s) < 34)) continue
    // Many stretches have neither, and a hole always comes alone.
    const draw = random()
    if (draw > 0.24 && draw < 0.58) continue
    const kind = draw < 0.58 ? 'hole' : 'cones'
    const nearest = openings.reduce((a, b) => (Math.abs(b.s - s) < Math.abs(a.s - s) ? b : a))
    const free = lanes.filter((i) => i !== nearest.lane)
    const count = 1 + Number(kind === 'cones' && random() < 0.4)
    for (let i = 0; i < count; i++) list.push({ ...base(s + i * 5), kind, lane: pick(free) })
  }
  return list.sort((a, b) => a.s - b.s)
}

// Two-way road: slower cars ahead, oncoming ones in the next lane and trouble on the shoulders.
function mountain(map: TrackMap, random: () => number, due: Due) {
  const list: Obstacle[] = []
  let id = 0
  const base = (s: number) => ({ id: id++, s, hit: new Map<number, number>() })
  const close = (s: number, others: number[], room: number) =>
    others.some((at) => Math.abs(at - s) < room)
  const look = () => ({ model: Math.floor(random() * 3), color: Math.floor(random() * 7) })
  const last = map.length - 190

  const flow = (from: number, gap: number, spread: number, x: number, oncoming: boolean) => {
    const meets: number[] = []
    for (let s = from + random() * 60; s < last; s += gap + random() * spread) {
      meets.push(s)
      list.push({ ...base(s), kind: 'car', x, oncoming, meet: s, due: due(s), ...look(), aside: 0 })
    }
    return meets
  }
  const slow = flow(330, 270, 130, lane(2), false)
  flow(400, 215, 140, lane(1), true)

  // Nobody breaks down inside a sharp bend or right after one, where a sliding car ends up.
  const sharp = map.bends.filter((bend) => cornerSpeed(map, bend) < 162)
  const blind = (s: number) => sharp.some(([from, length]) => s > from - 25 && s < from + length + 70)
  // Fast cars run wide in the other bends too, so the outer shoulder stays clear all the way round.
  const outer = (s: number, at: number) =>
    map.bends.some(
      ([from, length, turn]) => s > from && s < from + length + 40 && at === (turn < 0 ? 3 : 0),
    )
  const broken: number[] = []
  // The stops alternate sides, so one shoulder is always free.
  let side = random() < 0.5 ? 0 : 3
  for (let s = 290 + random() * 90; s < last; s += 40) {
    if (blind(s) || close(s, broken, 240 + random() * 90)) continue
    const at = outer(s, side) ? 3 - side : side
    // The right shoulder is the way round a slower car.
    if (outer(s, at) || (at === 3 && close(s, slow, 85))) continue
    broken.push(s)
    list.push({ ...base(s), kind: 'broken', lane: at, ...look() })
    side = 3 - at
  }

  const taken = list.map((o) => o.s)
  // Anything that only costs speed stays clear of the cars and of the other pieces.
  const scatter = (count: number, room: number, kind: 'hole' | 'cones' | 'branch', where: number[]) => {
    for (let i = 0, tries = 0; i < count && tries < 200; tries++) {
      const s = 190 + random() * (last - 190)
      if (close(s, broken, 45) || close(s, taken, room)) continue
      if (kind === 'branch' && random() < 0.6 && !map.touge!.woods.some(([a, b]) => s > a && s < b))
        continue
      taken.push(s)
      list.push({ ...base(s), kind, lane: where[Math.floor(random() * where.length)] })
      i++
    }
  }
  scatter(8, 32, 'branch', [0, 1, 2, 2, 3])
  scatter(1 + Number(random() < 0.5), 32, 'hole', [1, 2])
  scatter(2, 30, 'hole', [0, 3])
  scatter(3, 30, 'cones', [0, 1, 2, 3])
  return list.sort((a, b) => a.s - b.s)
}
