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
  jump?: Jump
  // Side roads where a lorry can pull out.
  crossings: number[]
  // Each bend starts at a distance, lasts for a length and turns by some degrees, right positive.
  bends: [from: number, length: number, degrees: number][]
  touge?: Touge
}
// The road rises to the lip, breaks for the gap and resumes at the same height.
export type Jump = { lip: number; gap: number; ramp: number; bridge: number }
// A two-lane mountain road: traffic both ways, a shoulder on either side and no guard rail.
export type Touge = {
  // Sideways acceleration the tyres can hold, in m/s².
  grip: number
  // Height of the grid above the water, then each climb or descent like the bends, in metres.
  start: number
  grades: [from: number, length: number, rise: number][]
  // Stretches under the trees, from and to.
  woods: [number, number][]
  // Open stretches where the closing scenes are filmed.
  stages: number[]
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
    jump: { lip: 2240, gap: 66, ramp: (5 * Math.PI) / 180, bridge: 2080 },
    crossings: [780, 1290, 1790],
    // The lorries cross on the short straights. The last bend lines the cars up with the bridge.
    bends: [
      [300, 350, 42],
      [850, 400, -70],
      [1330, 390, 60],
      [1810, 250, -32],
    ],
  },
  {
    id: 'touge-nazare',
    name: 'Touge de Nazaré',
    place: 'SP-036 · Nazaré Paulista',
    about: 'Mão dupla, 16 curvas e nenhum guard-rail. Quanto mais rápido, mais o carro abre.',
    length: 3200,
    end: 3700,
    crossings: [],
    bends: [
      [140, 180, 55],
      [340, 160, -65],
      [520, 150, 60],
      [700, 190, -120],
      [930, 150, 45],
      [1090, 170, 75],
      [1290, 150, -50],
      [1460, 200, 90],
      [1690, 150, -60],
      [1850, 150, 40],
      [2020, 200, -120],
      [2250, 160, 60],
      [2430, 150, -50],
      [2600, 170, 70],
      [2790, 150, -35],
      [2950, 140, 30],
    ],
    touge: {
      grip: 22,
      start: 84,
      grades: [
        [60, 460, -16],
        [600, 420, -15],
        [1080, 300, 5],
        [1400, 700, -24],
        [2150, 260, 4],
        [2420, 700, -20],
      ],
      woods: [
        [-200, 690],
        [1960, 2420],
      ],
      stages: [930, 1370, 2900],
    },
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
  if (map.touge)
    return map.touge.grades.reduce(
      (h, [from, length, rise]) => h + rise * smooth((s - from) / length),
      map.touge.start,
    )
  if (!map.jump) return 0
  const { lip, gap, ramp } = map.jump
  const top = (Math.tan(ramp) * rise) / 2
  if (s <= lip) return top * clamp(1 - (lip - s) / rise, 0, 1) ** 2
  if (s < lip + gap) return
  return top * (1 - smooth((s - lip - gap) / fall))
}

// Pitch of a car standing on the road.
export const grade = (map: TrackMap, s: number) =>
  Math.atan2((deck(map, s + 1.5) ?? 0) - (deck(map, s - 1.5) ?? 0), 3)

// Slowest approach that still reaches the far side.
export function jumpSpeed({ gap, ramp }: Jump) {
  return 3.6 * Math.sqrt((gap * gravity) / Math.sin(2 * ramp))
}

// Speed at which the tyres start to give at this point, in km/h. Above it the car runs wide.
export function limit(map: TrackMap, s: number) {
  const pull = Math.abs(curvature(map, s))
  return map.touge && pull > 1e-6 ? 3.6 * Math.sqrt(map.touge.grip / pull) : Infinity
}
// The same for the tightest point of a bend.
export const cornerSpeed = (map: TrackMap, [from, length]: TrackMap['bends'][number]) =>
  limit(map, from + length / 2)
// How hard the bend pushes the car to the outside, in m/s of sideways speed. It grows with the speed
// and with the angle, so there is no single limit: a little too fast costs a lane, a lot costs the car.
export const push = (map: TrackMap, s: number, speed: number) =>
  Math.max(0, 14 * (speed / limit(map, s) - 1))
// What a driver holds without steering against it, in m/s, and while pulling back in.
export const holding = { idle: 1, pulling: 4.5 }
// Metres the car runs wide by the end of the bend at this speed, with nobody pulling it back.
export function drift(
  map: TrackMap,
  [from, length]: TrackMap['bends'][number],
  s: number,
  speed: number,
) {
  let wide = 0
  for (let at = Math.max(s, from); at < from + length; at += 5)
    wide += (Math.max(0, push(map, at, speed) - holding.idle) * 5) / (speed / 3.6)
  return wide
}
// How far past the grip a quick driver goes: about as much as steering against it can hold.
const lean = 1.32
// Braking used to plan ahead, in m/s². The car itself stops a little harder.
const braking = 17
const step = 5
const approaches = new Map<TrackMap, Float64Array>()
// Fastest speed that still leaves room to brake to a quick pace in every bend ahead, in km/h.
export function approachSpeed(map: TrackMap, s: number) {
  if (!map.touge) return Infinity
  let speeds = approaches.get(map)
  if (!speeds) {
    speeds = new Float64Array(Math.ceil((map.end + 400) / step))
    for (let i = speeds.length - 1; i >= 0; i--) {
      const next = (speeds[i + 1] ?? 400) / 3.6
      speeds[i] = Math.min(lean * limit(map, i * step), 3.6 * Math.sqrt(next ** 2 + 2 * braking * step))
    }
    approaches.set(map, speeds)
  }
  const at = clamp(s / step, 0, speeds.length - 2)
  const i = Math.floor(at)
  return speeds[i] + (speeds[i + 1] - speeds[i]) * (at - i)
}

// Without a guard rail the road ends here on either side, measured from the centre line.
export const brink = 8.4
// Depth of the slope below the road, some metres past the brink.
export const slope = (d: number) => 17 * smooth(d / 27) + 0.24 * Math.max(0, d - 9)
