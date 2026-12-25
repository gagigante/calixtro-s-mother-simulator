// Streets are bidirectional. Nodes are row-major, headings run clockwise from north.
export const size = 7
export const span = 384
export const radius = 36
export const gateRadius = 23
export const curbRadius = 27.7
export const node = (col: number, row: number) => row * size + col
export const col = (n: number) => n % size
export const row = (n: number) => Math.floor(n / size)
export const dx = [0, 1, 0, -1]
export const dz = [-1, 0, 1, 0]
export const checkpoints = [
  node(4, 5),
  node(5, 2),
  node(3, 1),
  node(1, 2),
  node(2, 4),
  node(0, 5),
  node(1, 3),
]
export const directions = ['Em frente', 'Direita', '', 'Esquerda']
export const arrows = ['↑', '→', '', '←']
export type Path = { next: number; dir: number; left: number; turn: number }
export const startPath = (): Path => ({ next: node(2, 5), dir: 0, left: 310, turn: 0 })
export const heading = (p: Path, turn = p.turn) => (p.dir + turn + 4) % 4
export function exit(p: Path, turn = p.turn) {
  if (![0, 1, 3].includes(turn)) return -1
  const d = heading(p, turn)
  const x = col(p.next) + dx[d],
    z = row(p.next) + dz[d]
  return x < 0 || x >= size || z < 0 || z >= size ? -1 : node(x, z)
}
const distance = (a: number, b: number) => (Math.abs(col(a) - col(b)) + Math.abs(row(a) - row(b))) * span
function target(p: Path, passed: number) {
  return checkpoints[passed + Number(p.next === checkpoints[passed])] ?? checkpoints.at(-1)!
}
export function suggest(p: Path, passed: number, prefer = 0) {
  const goal = target(p, passed)
  let best = Infinity,
    choice = 0
  for (const turn of [prefer, 0, 1, 3]) {
    const next = exit(p, turn)
    if (next === -1) continue
    const cost = blocksAhead(next, heading(p, turn), goal)
    if (cost < best) {
      best = cost
      choice = turn
    }
  }
  return choice
}
// A goal directly behind us costs two extra blocks without a U-turn.
function blocksAhead(from: number, dir: number, goal: number) {
  const x = col(goal) - col(from),
    z = row(goal) - row(from)
  const behind = x * dx[dir] + z * dz[dir] < 0 && x * dz[dir] === z * dx[dir]
  return distance(from, goal) + (behind ? 2 * span : 0)
}
export function remaining(p: Path, passed: number) {
  const goal = checkpoints[passed]
  if (goal === undefined) return 0
  if (p.left >= 0) return p.left + blocksAhead(p.next, p.dir, goal)
  return p.left + span + blocksAhead(exit(p), heading(p), goal)
}
export function advance(p: Path, meters: number) {
  const before = p.left
  p.left -= meters
  if (p.left <= -radius) {
    p.next = exit(p)
    p.dir = heading(p)
    p.left += span
    p.turn = 0
  }
  return before > 0 && p.left <= 0
}
export type Pose = { x: number; z: number; angle: number }
export function pose(p: Path, offset: number): Pose {
  let forward = -p.left,
    lateral = 0,
    angle = 0
  if (p.turn && p.left < radius) {
    const t = (radius - p.left) / (2 * radius)
    const sign = p.turn === 1 ? 1 : -1
    angle = (sign * t * Math.PI) / 2
    lateral = sign * radius * (1 - Math.cos(angle))
    forward = radius * (Math.sin(Math.abs(angle)) - 1)
  }
  angle += (p.dir * Math.PI) / 2
  return {
    x: col(p.next) * span + forward * dx[p.dir] - lateral * dz[p.dir] + offset * Math.cos(angle),
    z: row(p.next) * span + forward * dz[p.dir] + lateral * dx[p.dir] + offset * Math.sin(angle),
    angle,
  }
}

// Only navigation and race order use this projection. The player's world pose
// is integrated independently, including between the arms of an intersection.
export function locate(pos: Pose): Path {
  const i = Math.round(pos.x / span),
    j = Math.round(pos.z / span)
  const x = pos.x - i * span,
    z = pos.z - j * span
  const near = Math.max(Math.abs(x), Math.abs(z)) <= radius
  const dir = near
    ? ((Math.round(pos.angle / (Math.PI / 2)) % 4) + 4) % 4
    : Math.abs(x) < Math.abs(z)
      ? Math.cos(pos.angle) >= 0
        ? 0
        : 2
      : Math.sin(pos.angle) >= 0
        ? 1
        : 3
  const p = { next: node(i, j), dir, turn: 0, left: -x * dx[dir] - z * dz[dir] }
  if (p.left < 0) {
    const next = exit(p)
    if (next !== -1) {
      p.next = next
      p.left += span
    } else p.left = 0
  }
  return p
}

// Each city block has four rounded corners. Project only the component of
// motion into the curb, leaving the steering angle under player control.
export function constrain(pos: Pose) {
  const limit = (size - 1) * span
  const edge = radius - 2.5
  const x = Math.max(-edge, Math.min(limit + edge, pos.x))
  const z = Math.max(-edge, Math.min(limit + edge, pos.z))
  const offsetX = x - Math.round(x / span) * span
  const offsetZ = z - Math.round(z / span) * span
  const a = Math.max(0, radius - Math.abs(offsetX)),
    b = Math.max(0, radius - Math.abs(offsetZ))
  const d = Math.hypot(a, b)
  const hit = x !== pos.x || z !== pos.z
  pos.x = x
  pos.z = z
  if (d >= curbRadius + 2.5) return hit
  if (!d) return hit
  const nx = (Math.sign(offsetX) * a) / d,
    nz = (Math.sign(offsetZ) * b) / d
  const along = Math.abs(nx * Math.sin(pos.angle) - nz * Math.cos(pos.angle))
  const overlap = curbRadius + 1.15 + 1.35 * along - d
  if (overlap <= 0) return hit
  pos.x -= nx * overlap
  pos.z -= nz * overlap
  return true
}
