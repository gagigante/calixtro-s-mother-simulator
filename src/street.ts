import { chassis, collision, trafficShapes, type Body, type Kick, type Model } from './contact.ts'
import { Race, approach, clamp, lane, type Controls } from './simulation.ts'
import { FinishTurn } from './street-finish.ts'
import {
  advance,
  checkpoints,
  col,
  constrain,
  gateRadius,
  locate,
  exit,
  node,
  pose,
  radius,
  remaining,
  row,
  size,
  span,
  startPath,
  suggest,
  type Path,
  type Pose,
} from './course.ts'

type Vehicle = {
  path: Path
  pos: Pose
  turn?: FinishTurn
  speed: number
  x: number
}
type Guided = Vehicle & {
  model: number | Model
  target: number
  vx: number
  spin: number
  skew: number
  recovery: number
}
type Civilian = Guided & { model: number; color: number; neighbour?: Civilian }
type Driver = Vehicle & {
  gates: number
  finish?: number
}
type Bot = Driver &
  Guided & {
    name: string
    marker: string
    speedLimit: number
    wheelDistance: number
    cruise: number
    preference: number
    nextMove: number
    boosting: boolean
  }

// km/h gained per second. Everyone launches with the same traction limit.
function acceleration(speed: number, boost: boolean) {
  return (boost ? 96 : 56) - 0.00055 * speed * speed
}

// The default player takes the Fluence. Numeric models use the lightweight
// vehicle generator. Marker colours identify drivers independently of paint.
export const rivals = [
  { name: 'Nina', model: 'golf', marker: '#ff789e', cruise: 229, preference: 0 },
  { name: 'Beto', model: 'hb20', marker: '#70caff', cruise: 217, preference: 1 },
  { name: 'Léo', model: 'palio', marker: '#ffcb56', cruise: 236, preference: 3 },
  { name: 'Lia', model: 'argo', marker: '#73ffb0', cruise: 222, preference: 1 },
  { name: 'Davi', model: 'cruze', marker: '#c9a1ff', cruise: 226, preference: 3 },
  { name: 'Maya', model: 'palioMordeFronha', marker: '#ff9959', cruise: 219, preference: 0 },
  { name: 'Ivo', model: 'gol', marker: '#68f4ec', cruise: 232, preference: 3 },
  { name: 'Rafa', model: 'creta', marker: '#ff6861', cruise: 234, preference: 0 },
  { name: 'Bia', model: 'weekend', marker: '#d4ff67', cruise: 224, preference: 1 },
] as const

function rival(spec: (typeof rivals)[number], index: number): Bot {
  // Count forward from the player, alternating the two central lanes.
  const path = startPath()
  path.left -= (index + 1) * 5
  path.turn = suggest(path, 0, spec.preference)
  const x = lane(1 + (index % 2))
  return {
    ...spec,
    path,
    x,
    pos: pose(path, x),
    speed: 0,
    speedLimit: Infinity,
    wheelDistance: 0,
    vx: 0,
    target: x,
    // Spread decisions across physics ticks without slowing down any driver.
    nextMove: (index * 0.1) / rivals.length,
    spin: 0,
    skew: 0,
    recovery: 0,
    gates: 0,
    boosting: false,
  }
}

// A full city grid with opposing traffic. Cars on parallel streets keep moving
// while out of sight. Stagger the two axes so the main streams alternate.
function civilTurn(p: Path) {
  const x = col(p.next),
    z = row(p.next)
  if (x > 0 && x < size - 1 && z > 0 && z < size - 1) return 0
  return exit(p, 1) !== -1 ? 1 : exit(p, 0) !== -1 ? 0 : 3
}
function traffic(random: () => number) {
  const cars: Civilian[] = []
  const firstJunction = startPath().next
  for (let i = 0; i < size; i++)
    for (let j = 0; j < size - 1; j++)
      for (let dir = 0; dir < 4; dir++) {
        const horizontal = dir % 2 === 1
        const end = j + Number(dir === 1 || dir === 2)
        // Leave room for the front row to launch before meeting oncoming traffic.
        const start = dir === 2 && node(i, j) === firstJunction
        const left = (horizontal ? 278 : start ? 245 : 150) + random() * 28
        const path = { next: horizontal ? node(end, i) : node(i, end), dir, left, turn: 0 }
        path.turn = civilTurn(path)
        const x = lane(random() < 0.5 ? 2 : 3)
        cars.push({
          path,
          x,
          pos: pose(path, x),
          speed: 76,
          vx: 0,
          target: x,
          spin: 0,
          skew: 0,
          recovery: 0,
          model: Math.floor(random() * 3),
          color: Math.floor(random() * 7),
        })
      }
  return cars
}

// The path parameter covers 72 m through a turn. The actual arc length
// depends on which lane the car is in.
function arcScale(car: Guided) {
  const p = car.path
  if (!p.turn || p.left >= radius) return 1
  return (Math.PI / 4) * (1 + (p.turn === 1 ? -car.x : car.x) / radius)
}
function body(car: Guided | StreetRace): Body {
  if (car.turn) return car.turn.body
  if (car instanceof StreetRace)
    return {
      pos: car.pos,
      shape: car.tuning,
      course: car.travelAngle,
      forward: car.speed / 3.6,
      right: car.vx,
      spin: car.yawRate + car.spin,
    }
  return {
    pos: car.pos,
    shape: typeof car.model === 'number' ? trafficShapes[car.model] : chassis[car.model],
    course: car.pos.angle - car.skew,
    forward: (car.speed / 3.6) * arcScale(car),
    right: car.vx,
    spin: car.spin,
  }
}

// Resolve penetration even on a resting or separating contact. Keep the
// correction in the guided car's path coordinates so it persists next tick.
function push(car: Guided | StreetRace, kick: Kick, strength: number) {
  if (car.turn) {
    car.turn.hit(kick)
    car.speed = car.turn.speed * 3.6
    return
  }
  const { pos } = car
  pos.x += kick.dx
  pos.z += kick.dz
  car.vx = clamp(car.vx + kick.right, -18, 18)
  if (car instanceof StreetRace) {
    constrain(pos)
    const speed = car.speed + kick.forward * 3.6
    car.speed = car.speed < 0 ? clamp(speed, -42, car.speed * 0.06) : clamp(speed, 0, 306)
    car.spin = clamp(car.spin + kick.twist * 0.065, -1.42, 1.42)
  } else {
    const angle = pos.angle - car.skew
    const sin = Math.sin(angle),
      cos = Math.cos(angle)
    const scale = arcScale(car)
    car.path.left -= (kick.dx * sin - kick.dz * cos) / scale
    car.x = clamp(car.x + kick.dx * cos + kick.dz * sin, -7.15, 7.15)
    car.speed = clamp(car.speed + (kick.forward * 3.6) / scale, -28, 306)
    car.spin = clamp(car.spin + kick.twist * 0.19, -4.2, 4.2)
    if (strength > 0.12) car.recovery = Math.max(car.recovery, strength * 0.48)
  }
}

function trackLane(car: Guided, dt: number, civilian: boolean) {
  // Most civilians are centred in their lane. The lateral controls are
  // already at equilibrium until a contact or a lane change disturbs them.
  if (!car.recovery && !car.vx && !car.spin && !car.skew && car.x === car.target) return
  car.recovery = Math.max(0, car.recovery - dt)
  if (car.recovery) {
    car.vx = approach(car.vx, 0, 4.5, dt)
    car.spin = approach(car.spin, 0, 5, dt)
  } else {
    const max = civilian ? 3 : 8
    car.vx = approach(
      car.vx,
      clamp((car.target - car.x) * (civilian ? 2 : 5), -max, max),
      civilian ? 6 : 12,
      dt,
    )
    car.spin = approach(car.spin, 0, 10, dt)
  }
  car.x = clamp(car.x + car.vx * dt, -7.15, 7.15)
  if (Math.abs(car.x) === 7.15 && car.vx * car.x > 0) car.vx = 0
  car.skew = approach(car.skew + car.spin * dt, car.vx * 0.014, car.recovery ? 1.4 : 7, dt)
}
function follow(car: Guided, dt: number) {
  const civilian = 'color' in car
  trackLane(car, dt, civilian)
  const p = car.path
  const before = p.next
  advance(p, (car.speed * dt) / 3.6)
  if (before !== p.next && civilian) p.turn = civilTurn(p)
  car.pos = pose(p, car.x)
  car.pos.angle += car.skew
}

function difference(a: Driver, b: Driver) {
  if (a.gates !== b.gates) return (a.gates - b.gates) * span
  return remaining(b.path, b.gates) - remaining(a.path, a.gates)
}

// Use the same physical gate for the player and rivals. A turn can reach the
// ring before the centre of the intersection, from any of the four streets.
function checkGate(d: Driver, previous: Pose, time: number, dt: number) {
  const goal = checkpoints[d.gates]
  const x = col(goal) * span,
    z = row(goal) * span
  const distance = Math.hypot(d.pos.x - x, d.pos.z - z)
  if (distance > gateRadius) return
  d.gates++
  if (d.gates === checkpoints.length) {
    const before = Math.hypot(previous.x - x, previous.z - z)
    const fraction = before <= gateRadius ? 0 : (before - gateRadius) / (before - distance)
    d.finish = time - dt * (1 - fraction)
  }
}

// Pad the edge of the grid for the 80 m lookahead, even in the outer lanes.
// Only cells occupied last step need clearing.
const cell = (n: number) => Math.floor(n / 24) + 4
const stride = cell(size * span)

export class StreetRace extends Race implements Driver {
  private trafficGrid: (Civilian | undefined)[] = new Array(stride * stride)
  private occupied: number[] = []
  override speed = 0
  path = startPath()
  pos = pose(this.path, lane(2))
  // The chase camera is centred on the player. x is only a display offset here.
  override x = 0
  spin = 0
  private stopped = 0
  wheelDistance = 0
  override get yaw() {
    return -this.slide
  }
  get travelAngle() {
    return this.turn?.heading ?? this.pos.angle - this.slide
  }
  gates = 0
  finish?: number
  finishAge = 0
  turn?: FinishTurn
  private readonly variation: () => number
  bots = rivals.map(rival)
  override get model() {
    return super.model
  }
  override set model(value: Model) {
    // This also covers a switch to a fallback while loading the player's GLB.
    const other = this.bots.find((b) => b.model === value)
    if (other) other.model = super.model
    super.model = value
  }
  cars: Civilian[]
  hits = 0
  // After a missed exit the rivals ease off only slightly until the player
  // catches the leader. Passing a single gate does not undo the detour.
  private detour = false
  private contacts = new Map<Vehicle, number>()
  get finished() {
    return this.finish !== undefined
  }
  get settled() {
    return this.turn?.stopped && this.bots.every((bot) => bot.turn?.stopped)
  }
  get finishers(): (Bot | StreetRace)[] {
    // Keep the same tie break as position. Sort by the crossing instant,
    // before rounding to the hundredths shown on the scoreboard.
    return [...this.bots, this]
      .filter((d) => d.finish !== undefined)
      .sort((a, b) => a.finish! - b.finish!)
  }
  get position() {
    if (this.finished) return this.finishers.indexOf(this) + 1
    let rank = 1
    for (const b of this.bots)
      if (b.finish !== undefined ? b.finish <= this.time : difference(b, this) > 0) rank++
    return rank
  }
  constructor(random = Math.random) {
    super(random, 'street')
    this.cars = traffic(random)
    this.variation = random
  }
  private chooseLane(bot: Bot) {
    const angle = bot.pos.angle - bot.skew
    const sin = Math.sin(angle),
      cos = Math.cos(angle)
    const costs = [0, 1, 2, 3].map((i) => Math.abs(lane(i) - bot.x) + (lane(i) === bot.target ? 0 : 5))
    bot.speedLimit = Infinity
    const avoid = (car: Civilian | Bot | StreetRace) => {
      if (car === bot) return
      const x = car.pos.x - bot.pos.x,
        z = car.pos.z - bot.pos.z
      const ahead = sin * x - cos * z
      if (ahead < -12 || ahead > 78) return
      const lateral = bot.x + cos * x + sin * z
      const alignment = Math.cos(angle - car.pos.angle)
      const speed = car.speed * alignment
      const closing = (bot.speed - speed) / 3.6
      // Watch both the current lane and the gap another driver is merging into.
      const target = 'target' in car && alignment > 0.9 ? lateral + car.target - car.x : lateral
      // Begin an overtake about one second before catching a slower car.
      // A faster car from behind needs the gap for the whole lane change.
      const near = Math.abs(ahead) < 5.5
      const catching = ahead > 0 && ahead < 5.5 + Math.max(0, closing) * 1.15
      const passing = ahead < 0 && ahead > -5.5 + Math.min(0, closing) * 0.6
      if (!near && !catching && !passing) return
      for (let i = 0; i < 4; i++) {
        const dest = lane(i)
        if (Math.min(Math.abs(dest - lateral), Math.abs(dest - target)) < 2.3)
          costs[i] += near || passing ? 120 : 90 - ahead
        // Don't cut across a car running alongside to reach an empty lane.
        if (
          (near || passing) &&
          Math.abs(lateral - bot.x) > 2 &&
          (lateral - bot.x) * (lateral - dest) < 0
        )
          costs[i] += 140
      }
      if (catching && alignment > 0.8 && Math.abs(lateral - bot.x) < 2.1)
        bot.speedLimit = Math.min(bot.speedLimit, Math.max(0, speed + (ahead - 6) * 5))
    }
    const { x, z } = bot.pos
    for (let i = cell(x - 80); i <= cell(x + 80); i++)
      for (let j = cell(z - 80); j <= cell(z + 80); j++)
        for (let car = this.trafficGrid[i + j * stride]; car; car = car.neighbour) avoid(car)
    for (const other of this.bots) if (other.finish === undefined) avoid(other)
    if (!this.finished) avoid(this)
    let best = 0
    for (let i = 1; i < 4; i++) if (costs[i] < costs[best]) best = i
    bot.target = lane(best)
  }
  private steer(bot: Bot, dt: number, now: number) {
    const p = bot.path
    if (now >= bot.nextMove) {
      if (p.left > radius) p.turn = suggest(p, bot.gates, bot.preference)
      bot.nextMove = Math.max(bot.nextMove + 0.1, now)
      this.chooseLane(bot)
    }
    // Adjust pace, never position. Ease out assistance before the finish.
    const assist = this.finished
      ? 0
      : bot.gates === checkpoints.length - 1
        ? clamp((remaining(p, bot.gates) - 180) / 350, 0, 1)
        : 1
    const turning = p.turn && p.left < radius + 35
    const gap = difference(this, bot)
    const adjustment = this.detour
      ? clamp(gap * 0.46, -10, 40)
      : clamp(gap * (gap < 0 ? 1.45 : 0.46), -75, 40)
    const target = Math.min(bot.speedLimit, bot.cruise - (turning ? 53 : 0) + assist * adjustment)
    bot.boosting = target > 240 && !bot.recovery
    const response = target === bot.speedLimit ? 4.5 : turning ? 2 : bot.boosting ? 1.65 : 0.82
    bot.speed = Math.min(
      bot.speed + acceleration(bot.speed, bot.boosting) * dt,
      approach(bot.speed, target, response, dt),
    )
    const previous = bot.pos
    follow(bot, dt)
    bot.wheelDistance += (bot.speed * arcScale(bot) * dt) / 3.6
    checkGate(bot, previous, now, dt)
    if (bot.finish !== undefined) {
      const grip = typeof bot.model === 'number' ? 1 : chassis[bot.model].grip
      const entry = body(bot)
      entry.spin = clamp((bot.pos.angle - previous.angle) / dt, -4, 4)
      bot.turn = new FinishTurn(entry, grip, this.variation)
      bot.speed = bot.turn.speed * 3.6
      bot.speedLimit = 0
      bot.boosting = false
    }
  }
  private slideBot(bot: Bot, turn: FinishTurn, now: number, dt: number) {
    if (turn.stopped) return
    const age = now - bot.finish!
    bot.wheelDistance += turn.step(dt)
    bot.pos = turn.body.pos
    bot.speed = turn.speed * 3.6
    bot.spin = turn.body.spin
    bot.skew = bot.pos.angle - turn.heading
    bot.vx = -turn.side * 14 * clamp(1 - age / 1.2, 0, 1)
  }
  private trafficContacts(driver: Guided, dt: number) {
    const { x, z } = driver.pos
    for (let i = cell(x - 5.1); i <= cell(x + 5.1); i++)
      for (let j = cell(z - 5.1); j <= cell(z + 5.1); j++)
        for (let car = this.trafficGrid[i + j * stride]; car; car = car.neighbour)
          this.contact(driver, car, dt)
  }
  private contact(driver: Guided | StreetRace, other: Guided, dt: number) {
    const x = other.pos.x - driver.pos.x,
      z = other.pos.z - driver.pos.z
    const distance = x * x + z * z
    if (driver === this && !this.finished && distance < 900 && this.speed > 0 && !this.boosting) {
      const sin = Math.sin(this.pos.angle),
        cos = Math.cos(this.pos.angle)
      if (
        sin * x - cos * z > 5 &&
        Math.abs(cos * x + sin * z) < 1.25 &&
        Math.cos(this.pos.angle - other.pos.angle) > 0.9
      )
        this.slip = true
    }
    if (distance > 26) return
    const hit = collision(body(driver), body(other), dt)
    if (!hit) return
    const { first, second, impact } = hit
    if (driver.turn && 'color' in other) {
      // Passing city traffic yields to the finishers. Between competitors
      // both bodies receive the impulse, including one already at rest.
      second.dx -= first.dx
      second.dz -= first.dz
    } else push(driver, first, impact.strength)
    push(other, second, impact.strength)
    if ((driver === this || driver.turn) && 'color' in other) {
      // Pick the lane clear of the player's nose, including after a spin.
      // Reconsider it if opposing bumpers have come to a stop together.
      const course = other.pos.angle - other.skew
      const blocked = Math.cos(driver.pos.angle - course) < -0.6 && driver.speed < 35 && other.speed < 35
      if (blocked || (hit.closing > 3 && Math.abs(second.forward) > 1.5)) {
        const obstacle = other.x - x * Math.cos(course) - z * Math.sin(course)
        other.target =
          obstacle < 3.85 ? Math.max(lane(3), obstacle + 2.7) : Math.min(lane(2), obstacle - 2.7)
      }
    }
    if (driver === this && this.turn && other.turn && hit.closing > 3) {
      const now = this.time + this.finishAge
      if ((this.contacts.get(other) ?? 0) <= now) {
        this.impact = { ...impact, time: now }
        this.contacts.set(other, now + 0.35)
      }
    } else if (driver === this && !this.finished) {
      // Debounce the sound and counter per pair, never the physical response.
      if ((this.contacts.get(other) ?? 0) <= this.time) {
        this.hits++
        if (!this.impact || this.impact.time !== this.time || this.impact.strength < impact.strength)
          this.impact = { ...impact, time: this.time }
      }
      this.contacts.set(other, this.time + 0.6)
    }
  }
  protected override changeSpeed(dt: number) {
    if (this.braking && this.speed <= 0) {
      this.stopped += dt
      if (this.stopped >= 0.25) this.speed = approach(this.speed, -42, 3, dt)
      return
    }
    this.stopped = 0
    if (this.speed < 0) {
      // Let reverse roll to a stop. Pressing gas first arrests backward motion.
      this.speed = Math.min(0, this.speed + (this.throttle ? 160 : 38) * dt)
      return
    }
    const drag = 11 + 0.00035 * this.speed * this.speed
    const limit = this.boosting ? 306 : 239
    if (this.braking) this.speed = Math.max(0, this.speed - 165 * dt)
    else if (this.drifting) {
      // A shallow slide costs less speed than holding the tail all the way out.
      const slip = clamp(Math.abs(this.slide) / 0.5, 0, 1)
      const loss = this.throttle ? clamp(this.speed - 95, 0, 24 + slip * 24) : 46 + drag + slip * 20
      this.speed -= loss * dt
    } else if (!this.throttle) this.speed = Math.max(0, this.speed - drag * dt)
    else if (this.speed > limit) this.speed = Math.max(limit, this.speed - drag * dt)
    else {
      const scrub = 19 * this.yawRate ** 2 * clamp(this.speed / 180, 0, 1)
      this.speed = Math.min(limit, this.speed + (acceleration(this.speed, this.boosting) - scrub) * dt)
    }
  }
  private move(input: Controls, dt: number) {
    const stationary = this.speed === 0
    const meters = this.accelerate(input, dt)
    const previous = this.pos
    // Steering rack, chassis rotation and tyre slip settle independently.
    // The non-linear rack keeps 100 ms keyboard taps useful at top speed.
    const pace = clamp(Math.abs(this.speed) / 250, 0, 1.2)
    const steer = this.steering
    const counter = input.turn * this.slide < -0.025
    const lock = steer * (0.4 + 0.6 * Math.abs(steer))
    const grip = (2.24 - pace * 1.07) * (1 + 0.22 * this.load) * (this.boosting ? 0.9 : 1)
    const drift = (this.throttle ? 2.29 : 2.04) + (0.8 - pace) * 0.48
    const target = (this.drifting ? drift * steer : grip * lock) * clamp(this.speed / 57, -1, 1)
    const response = counter ? 30 : !input.turn ? 29 : this.drifting ? 21 : 20 - 5 * pace
    this.yawRate = stationary ? 0 : approach(this.yawRate, target, response * this.tuning.response, dt)
    if (Math.abs(this.yawRate) < 0.0001 && !steer) this.yawRate = 0
    const angle = previous.angle + (this.yawRate + this.spin) * dt
    // Tyres regain lateral grip fastest with opposite lock. Keep the nose
    // independent of the velocity vector even when an impact starts a slide.
    const lag =
      this.drifting && !counter
        ? this.throttle
          ? 0.14 + 0.115 * pace
          : 0.09 + 0.055 * pace
        : (0.036 + 0.061 * pace) / (1 + Math.max(0, this.load) * 0.28)
    const relaxation = (lag + (!this.drifting ? Math.abs(this.slide) * 0.09 : 0)) / this.tuning.grip
    this.slide = approach(
      this.slide,
      (this.yawRate + this.spin) * relaxation,
      counter ? 20 : 1 / relaxation,
      dt,
    )
    this.spin = approach(this.spin, 0, counter ? 13 : 7, dt)
    const travel = angle - this.slide
    const sin = Math.sin(travel),
      cos = Math.cos(travel)
    this.vx = approach(this.vx, 0, counter ? 8 : 5.5, dt)
    this.pos = {
      x: previous.x + meters * sin + this.vx * dt * cos,
      z: previous.z - meters * cos + this.vx * dt * sin,
      angle,
    }
    const { x, z } = this.pos
    const wall = constrain(this.pos)
    const travelled = Math.hypot(this.pos.x - previous.x, this.pos.z - previous.z)
    if (wall) {
      // Pay the impact once. A glancing scrape should still allow steering
      // away, whereas a head-on stop requires the driver to back out.
      const blocked = Math.hypot(x - this.pos.x, z - this.pos.z)
      const incidence = Math.min(1, blocked / Math.max(Math.abs(meters), 1e-6))
      const speed = Math.abs(this.speed) * (this.scrape ? 1 : 1 - 0.5 * incidence)
      // Scrub speed under load, but retain enough traction at low speed to
      // drive parallel to the barrier and steer out of an oblique contact.
      const friction = 28 + speed * (0.16 + 1.6 * incidence * incidence)
      this.speed = incidence > 0.99 ? 0 : Math.sign(this.speed) * Math.max(0, speed - friction * dt)
      this.scrape = 0.18
    }
    if (this.drifting && !wall) this.fuel = Math.min(100, this.fuel + dt * 12)
    this.s += travelled
    this.wheelDistance += Math.sign(meters) * travelled
    const next = locate(this.pos)
    if (
      next.next !== this.path.next &&
      remaining(next, this.gates) > remaining(this.path, this.gates) + span
    )
      this.detour = true
    this.path = next
    checkGate(this, previous, this.time, dt)
    if (this.detour && this.position === 1) this.detour = false
  }
  private handbrake(turn: FinishTurn, dt: number) {
    this.wheelDistance += turn.step(dt)
    this.pos = turn.body.pos
    this.speed = turn.speed * 3.6
    this.yawRate = turn.body.spin
    this.braking = this.drifting = this.speed > 2
    this.load = approach(this.load, this.braking ? Math.cos(this.pos.angle - turn.heading) : 0, 8, dt)
    this.steering = turn.side * clamp(1 - this.finishAge * 2.4, 0, 1)
    this.slide = this.drifting ? clamp(this.yawRate * 0.2, -0.55, 0.55) : 0
  }
  override step(input: Controls, dt: number) {
    if (dt <= 0) return
    if (this.turn) {
      this.finishAge += dt
      if (!this.turn.stopped) this.handbrake(this.turn, dt)
    } else {
      this.move(input, dt)
      if (this.finish !== undefined) {
        this.turn = new FinishTurn(body(this), this.tuning.grip, this.variation)
        // Keep the fraction left over from this tick for the rivals' clock.
        this.finishAge = this.time - this.finish
        this.time = this.finish
        this.impact = undefined
        this.scrape = this.vx = this.spin = 0
        this.throttle = this.boosting = false
      }
    }
    const now = this.time + this.finishAge
    this.slip = false
    for (const index of this.occupied) this.trafficGrid[index] = undefined
    this.occupied.length = 0
    for (const car of this.cars) {
      if (car.speed !== 76) car.speed = approach(car.speed, 76, car.recovery ? 0.45 : 1.6, dt)
      follow(car, dt)
      this.contact(this, car, dt)
      const { x, z } = car.pos
      this.trafficContacts(car, dt)
      const index = cell(x) + cell(z) * stride
      car.neighbour = this.trafficGrid[index]
      this.trafficGrid[index] = car
      this.occupied.push(index)
    }
    for (const bot of this.bots) {
      if (bot.turn) this.slideBot(bot, bot.turn, now, dt)
      else if (bot.finish === undefined) this.steer(bot, dt, now)
    }
    for (let i = 0; i < this.bots.length; i++) {
      const b = this.bots[i]
      this.trafficContacts(b, dt)
      this.contact(this, b, dt)
      for (let j = 0; j < i; j++) this.contact(b, this.bots[j], dt)
    }
    if (this.slip) this.fuel = Math.min(100, this.fuel + 15 * dt)
  }
}
