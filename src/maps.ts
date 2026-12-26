import { clamp } from './simulation.ts'

export const gravity = 9.81
export const quarterMile = 402.34

// Everything the simulation and the scenery need to agree on, in metres from the grid.
export type TrackMap = {
  id: string
  name: string
  place: string
  about: string
  // Finish line. The road carries on so the cars can coast.
  length: number
  end: number
  // The road rises to the lip, breaks for the gap and resumes at the same height.
  lip: number
  gap: number
  ramp: number
  // Side roads where a lorry can pull out.
  crossings: number[]
  bridge: number
  // Each bend starts at a distance, lasts for a length and turns by some degrees, right positive.
  bends: [from: number, length: number, degrees: number][]
}

const smooth = (t: number) => {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}

export const maps: TrackMap[] = [
  {
    id: 'dom-pedro',
    name: 'Rodovia Dom Pedro',
    place: 'SP-065 · Nazaré Paulista',
    about: 'Trânsito, buracos, carreta atravessada e um salto na ponte da represa.',
    length: 2400,
    end: 3000,
    lip: 2240,
    gap: 66,
    ramp: (5 * Math.PI) / 180,
    crossings: [780, 1290, 1790],
    bridge: 2080,
    // The lorries cross on the short straights. The last bend lines the cars up with the bridge.
    bends: [
      [300, 350, 42],
      [850, 400, -70],
      [1330, 390, 60],
      [1810, 250, -32],
    ],
  },
]

const radians = Math.PI / 180
// Direction of the road, in radians to the right of the grid.
export const heading = (map: TrackMap, s: number) =>
  map.bends.reduce((h, [from, length, turn]) => h + turn * radians * smooth((s - from) / length), 0)
// How fast that direction changes, per metre.
export const curvature = (map: TrackMap, s: number) =>
  map.bends.reduce((k, [from, length, turn]) => {
    const t = clamp((s - from) / length, 0, 1)
    return k + (turn * radians * 6 * t * (1 - t)) / length
  }, 0)

const pace = 2
const before = -400
const paths = new Map<TrackMap, Float64Array>()
// The centre line in world space, integrated once per map.
function path(map: TrackMap) {
  let points = paths.get(map)
  if (points) return points
  const count = Math.ceil((map.end + 1500 - before) / pace)
  points = new Float64Array(count * 2)
  let x = 0,
    z = -before
  for (let i = 0; i < count; i++) {
    points[i * 2] = x
    points[i * 2 + 1] = z
    const h = heading(map, before + (i + 0.5) * pace)
    x += Math.sin(h) * pace
    z -= Math.cos(h) * pace
  }
  paths.set(map, points)
  return points
}
// Turn a distance along the road and a position across it into world space.
export function spot(map: TrackMap, s: number, across = 0) {
  const points = path(map)
  const at = (s - before) / pace
  const i = clamp(Math.floor(at), 0, points.length / 2 - 2) * 2
  const t = at - i / 2
  const h = heading(map, s)
  return {
    x: points[i] + (points[i + 2] - points[i]) * t + Math.cos(h) * across,
    z: points[i + 1] + (points[i + 3] - points[i + 1]) * t + Math.sin(h) * across,
    yaw: -h,
  }
}

const rise = 32
const fall = 46
// Height of the deck, and undefined where there is none.
export function deck(map: TrackMap, s: number) {
  const top = (Math.tan(map.ramp) * rise) / 2
  if (s <= map.lip) return top * clamp(1 - (map.lip - s) / rise, 0, 1) ** 2
  if (s < map.lip + map.gap) return
  return top * (1 - smooth((s - map.lip - map.gap) / fall))
}

// Slowest approach that still reaches the far side.
export function jumpSpeed(map: TrackMap) {
  return 3.6 * Math.sqrt((map.gap * gravity) / Math.sin(2 * map.ramp))
}
