import { chassis, trafficShapes, type Model } from './contact.ts'
import { Race, approach, clamp, lane, type Controls } from './simulation.ts'
import {
  approachSpeed,
  brink,
  curvature,
  deck,
  gravity,
  holding,
  jumpSpeed,
  maps,
  push,
  quarterMile,
  slope,
  type TrackMap,
} from './maps.ts'
import { layout } from './drag-layout.ts'
import { pilot, type Pilot } from './drag-pilot.ts'
import { rivals } from './street.ts'

export const redline = 7000
export const idle = 1000
// Where each kind of upshift starts. Anything below is early.
export type Bands = { good: number; perfect: number; late: number }
// The revs climb slower in every gear, so the targets narrow to stay a matter of timing.
export const bands = (gear: number): Bands => {
  const late = 6800
  const perfect = late - 450 + gear * 75
  return { good: perfect - 550 + gear * 80, perfect, late }
}
// On the line the free engine revs far too quickly for a target that small.
export const launching: Bands = { good: 4850, perfect: 5800, late: 6800 }
// Speed gained by a perfect upshift, in km/h, and the seconds it takes to arrive.
export const bonus = 5
export const surging = 1.5
// Turbo pressure in psi. Open throttle and high revs fill it, and any lift empties it at once.
export const fullBoost = 30
export const vacuum = -8
export function spool(psi: number, rpm: number, gas: boolean, dt: number) {
  if (!gas) return Math.max(vacuum, psi - 70 * dt)
  const target = fullBoost * clamp((rpm - 1500) / 3500, 0, 1)
  return psi < target
    ? Math.min(target, psi + (5 + (14 * rpm) / redline) * dt)
    : Math.max(target, psi - 20 * dt)
}
// Share of the engine's force at a given pressure. It sets the pull and also the top speed.
const thrust = (psi: number) => 0.8 + 0.24 * clamp(psi / fullBoost, 0, 1)
export type Grade = 'early' | 'good' | 'perfect' | 'late'
export const grade = (rpm: number, at: Bands): Grade =>
  rpm > at.late ? 'late' : rpm >= at.perfect ? 'perfect' : rpm >= at.good ? 'good' : 'early'
// Road speed at the redline in each gear. Aerodynamics hold sixth below its limiter.
export const gears = [78, 122, 168, 216, 266, 330]
const topSpeed = 292
const pull = 30.5
// Seconds in the red that melt the engine. The warning blinks after two.
export const meltdown = 3
export const patience = 2
export const lanes = [0, 1, 2, 3]

export type Outcome = 'crash' | 'blown' | 'water' | 'ravine'
// A number picks that gear directly, counting from one.
export type Tap = 'up' | 'down' | 'left' | 'right' | number
export type Runner = {
  readonly id: number
  model: Model
  s: number
  // Lateral position and speed, plus the lane the car is heading for.
  x: number
  vx: number
  lane: number
  // Height of the wheels and vertical speed.
  y: number
  climb: number
  airborne: boolean
  speed: number
  gear: number
  rpm: number
  // Seconds left with the clutch in, and the quality of the getaway.
  cut: number
  traction: number
  heat: number
  // Turbo pressure, and speed still to come from a perfect shift.
  pressure: number
  surge: number
  fuel: number
  boosting: boolean
  // How much the tyres have let go in a bend, from 0 to 1.
  skid: number
  // Until when the driver steers against the slide, when the car was last seen running wide and when
  // it last slid into another lane.
  pull: number
  stray: number
  lost: number
  jolt: number
  // Off the throttle until this moment, to let a trapped neighbour in.
  lift: number
  out?: Outcome
  ended?: number
  finish?: number
  split?: number
}
export type Bot = Runner & {
  name: string
  marker: string
  pilot: Pilot
  wheelDistance: number
  // RivalCars lights the brake lamps when a driver is held below this speed.
  speedLimit: number
}

export type Pedals = Pick<Controls, 'gas' | 'brake' | 'nitro'>
type Placed = { id: number; s: number; hit: Map<number, number> }
export type Pothole = Placed & { kind: 'hole'; lane: number }
export type Cones = Placed & { kind: 'cones'; lane: number }
export type Branch = Placed & { kind: 'branch'; lane: number }
// When it was hit, and the speed the impact left it with.
type Struck = { struck?: number; shoved?: number }
export type Broken = Placed & Struck & { kind: 'broken'; lane: number; model: number; color: number }
export type Civilian = Placed &
  Struck & {
    kind: 'car'
    x: number
    // Coming the other way.
    oncoming?: boolean
    // Meeting point and moment. All traffic holds the same pace, so the gaps stay open.
    meet: number
    due: number
    model: number
    color: number
    // Lane this driver swerves into, and when they made up their mind.
    swerve?: number
    signal?: number
    // From 0 to 1 while it pulls over before the closed bridge.
    aside: number
  }
export type Lorry = Placed & { kind: 'lorry'; dir: 1 | -1; start?: number; stopped?: number }
export type Obstacle = Pothole | Cones | Branch | Broken | Civilian | Lorry
export type Tone = 'perfect' | 'good' | 'warn' | 'late' | 'bad'
export type Cue = { text: string; tone: Tone; time: number }
export type DragEvent =
  | 'shift'
  | 'perfect'
  | 'hole'
  | 'cones'
  | 'branch'
  | 'bump'
  | 'under'
  | 'jump'
  | 'land'
  | 'refused'
  | 'sneeze'
  | Outcome

export const cruising = 90
// Speed of an obstacle along the road, in km/h. Only two-way traffic says which way it goes,
// and there a wreck counts as standing still, because drivers may have to stop behind one.
export const pace = (o: Obstacle) => {
  if (o.kind !== 'car') return 0
  if (o.oncoming !== undefined && o.struck !== undefined) return 0
  return o.oncoming ? -cruising : cruising
}
// Half of the space under the trailer, then the tractor ahead and the axles behind.
export const lorry = { opening: 4.7, tractor: 6.2, axles: 4, halfWidth: 1.3 }
const stretch = lorry.opening + lorry.tractor
const sharing = 1.9

export const torque = (rpm: number) => Math.max(0.24, 1 - 3 * (rpm / redline - 0.86) ** 2)
// A slipping clutch keeps first gear in the power band away from the line.
const drive = (speed: number, gear: number) =>
  pull *
  torque(Math.max((speed / gears[gear]) * redline, gear ? 0 : 4200)) *
  (gears[0] / gears[gear]) ** 0.62
const drag = drive(topSpeed, 5) / topSpeed ** 2
// Engine speed the wheels ask for. After a shift the needle takes a moment to get there.
export const revs = (r: Runner) => clamp((r.speed / gears[r.gear]) * redline, idle, redline)

// Position of the middle of the trailer. It noses out quickly, then crawls across.
export function lorryX(o: Lorry, time: number) {
  const t = o.start === undefined ? 0 : Math.max(0, Math.min(time, o.stopped ?? Infinity) - o.start)
  const entry = 2.6
  const dash = t < entry ? 8.2 * t - (3.1 * t * t) / entry : 8.2 * entry - 3.1 * entry
  return o.dir * (dash + Math.max(0, t - entry) * 2 - 19)
}
export type Span = 'clear' | 'under' | 'solid'
export function underLorry(o: Lorry, x: number, time: number, halfWidth: number): Span {
  // Measure along the direction of travel. The tractor leads.
  const along = (x - lorryX(o, time)) * o.dir
  if (Math.abs(along) < lorry.opening - halfWidth) return 'under'
  if (along > stretch + halfWidth || along < -lorry.opening - lorry.axles - halfWidth) return 'clear'
  return 'solid'
}

const shoulder = 9.7
export function civilianX(o: Civilian, time: number) {
  let { x } = o
  if (o.swerve !== undefined && o.signal !== undefined) {
    const t = clamp((time - o.signal - 0.95) / 0.8, 0, 1)
    x += (lane(o.swerve) - x) * t * t * (3 - 2 * t)
  }
  return x + (shoulder - x) * o.aside
}

// Where a sliding wreck comes to rest across the road.
export const wreckX = (r: Runner) => clamp(r.x + r.vx / 2.4, -7.4, 7.4)
// Room a driver should keep from either end of the lorry when picking a lane.
export const berth = 0.4
// What the obstacles that only slow a car leave of its speed.
const toll = { hole: 0.8, cones: 0.88, branch: 0.75 }
const warning = { hole: 'Buraco!', cones: 'Cones!', branch: 'Galho!' }

export class DragRace extends Race implements Runner {
  readonly id = 0
  readonly map: TrackMap
  lane = 2
  y = 0
  climb = 0
  airborne = false
  gear = 0
  rpm = idle
  cut = 0
  traction = 1
  heat = 0
  pressure = vacuum
  surge = 0
  skid = 0
  pull = -9
  stray = -9
  lost = -9
  jolt = -9
  lift = 0
  out?: Outcome
  ended?: number
  finish?: number
  split?: number
  override speed = 0
  readonly bots: Bot[]
  readonly racers: Runner[]
  obstacles: Obstacle[]
  shifts: Record<Grade, number> = { early: 0, good: 0, perfect: 0, late: 0 }
  // Seconds spent past the point where the upshift was due.
  overdue = 0
  cue?: Cue
  // Filled by the simulation and drained once per frame for sound and scenery.
  events: DragEvent[] = []
  launched = false
  // Turbo pressure let go the last time the throttle closed.
  released = 0
  private filling = new Set<Runner>()
  // Obstacles within reach of the pack, refreshed a few times per second.
  private near: Obstacle[] = []
  private scan = 0
  // A lane change asked for while a rival was alongside.
  private held?: { step: number; until: number }
  // Direction and moment that waiting lane change went through.
  private gone = { step: 0, time: -9 }
  private dry = new Set<Runner>()
  private dice: () => number

  constructor(map = maps[0], random = Math.random) {
    super(random, 'drag')
    this.map = map
    this.dice = random
    this.bots = grid(random)
    this.racers = [this, ...this.bots]
    this.obstacles = layout(map, random, schedule(map))
    for (const r of this.racers) r.y = deck(map, 0)!
  }
  // The tyres squeal while the car slides out of a bend.
  override get slideAngle() {
    return this.skid * 0.42
  }
  override get model() {
    return super.model
  }
  override set model(value: Model) {
    // Swap cars with whoever was already driving the player's choice.
    const other = this.bots.find((b) => b.model === value)
    if (other) other.model = super.model
    super.model = value
  }
  get outcome() {
    return this.finish === undefined ? this.out : 'finish'
  }
  // Let the wreck, the smoke or the celebration play out before the results.
  get over() {
    if (this.ended === undefined) return false
    const wait = { finish: 1.9, crash: 1.7, blown: 3.2, water: 1.5, ravine: 2.3 }[this.outcome!]
    return this.time - this.ended > wait
  }
  get standings() {
    const rank = (r: Runner) =>
      r.finish !== undefined ? 1e6 - r.finish : r.out ? r.s - 1e6 : Math.min(r.s, this.map.length)
    return [...this.racers].sort((a, b) => rank(b) - rank(a))
  }
  get position() {
    return 1 + this.standings.indexOf(this)
  }
  // What an upshift would be worth right now. Sixth has nothing above it.
  get advice() {
    if (this.outcome || this.airborne || this.cut > 0) return
    if (this.launched && this.gear === gears.length - 1) return
    const now = this.launched ? grade(revs(this), bands(this.gear)) : grade(this.rpm, launching)
    return now === 'early' ? undefined : now
  }
  private say(r: Runner, text: string, tone: Tone) {
    if (r === this) this.cue = { text, tone, time: this.time }
  }
  private emit(r: Runner, event: DragEvent) {
    if (r === this) this.events.push(event)
  }

  // The grid waits in neutral. Blipping the throttle sets up the launch.
  rev(gas: boolean, dt: number) {
    this.rpm = clamp(this.rpm + (gas ? 6200 : -5200) * dt, idle, redline)
    // Without load the turbo only fills part of the way.
    this.breathe(this, gas, dt)
    this.pressure = Math.min(12, this.pressure)
    // Holding the limiter on the line costs temperature, not the engine.
    this.heat = clamp(this.heat + (this.rpm >= redline ? 0.3 : -0.2) * dt, 0, 0.5)
  }
  private launch() {
    this.launched = true
    for (const bot of this.bots) bot.rpm = bot.pilot.launch(this.dice)
    for (const r of this.racers) {
      const now = grade(r.rpm, launching)
      const perfect = now === 'perfect'
      // Too few revs bog the engine down, too many spin the tyres.
      r.traction = perfect ? 1.3 : now === 'late' ? 0.72 : 0.62 + (0.38 * r.rpm) / launching.perfect
      if (perfect) this.refuel(r, 10)
      if (r === this)
        this.say(
          r,
          {
            perfect: 'Largada perfeita',
            good: 'Boa largada',
            late: 'Patinou',
            early: 'Largada fraca',
          }[now],
          now === 'early' ? 'warn' : now,
        )
    }
  }
  private refuel(r: Runner, fuel: number) {
    r.fuel = Math.min(100, r.fuel + fuel)
  }

  tap(action: Tap) {
    this.command(this, action)
  }
  command(r: Runner, action: Tap) {
    if (!this.launched || r.out || r.finish !== undefined || r.airborne) return
    if (action === 'left' || action === 'right') return this.steer(r, action === 'left' ? -1 : 1)
    const gear = action === 'up' ? r.gear + 1 : action === 'down' ? r.gear - 1 : action - 1
    if (r.cut > 0 || !(gear in gears)) return
    if (gear > r.gear) this.shiftUp(r, gear)
    else if (gear < r.gear) this.shiftDown(r, gear)
  }
  private shiftUp(r: Runner, gear: number) {
    // Skipping a gear drops the engine out of its power, so it always counts as early.
    const now = gear > r.gear + 1 ? 'early' : grade(revs(r), bands(r.gear))
    r.cut = { early: 0.34, good: 0.2, perfect: 0.1, late: 0.34 }[now]
    if (now === 'perfect') {
      this.refuel(r, 8)
      r.surge += bonus
    }
    if (r === this) this.shifts[now]++
    this.say(
      r,
      {
        early: 'Troca cedo demais',
        good: 'Boa troca',
        perfect: 'Troca perfeita!',
        late: 'Troca atrasada',
      }[now],
      now === 'early' ? 'warn' : now,
    )
    this.emit(r, now === 'perfect' ? 'perfect' : 'shift')
    r.gear = gear
  }
  private shiftDown(r: Runner, gear: number) {
    if (r.speed > gears[gear] * 1.02) {
      this.say(r, 'Giro alto demais', 'warn')
      this.emit(r, 'refused')
      return
    }
    r.gear = gear
    r.cut = 0.14
    this.emit(r, 'shift')
  }
  private beside(r: Runner, target: number) {
    return this.racers.find(
      (o) =>
        o !== r &&
        !o.airborne &&
        // A wreck gets shouldered aside. It must not trap a driver who has stopped next to it.
        !(this.map.touge && o.out) &&
        (o.lane === target || Math.abs(o.x - lane(target)) < sharing) &&
        Math.abs(o.s - r.s) < chassis[o.model].halfLength + chassis[r.model].halfLength + 0.3,
    )
  }
  // How far a sliding car has already left its lane towards the outside of the bend, in metres.
  slid(r: Runner) {
    return r.skid > 0 ? (lane(r.lane) - r.x) * Math.sign(curvature(this.map, r.s)) : 0
  }
  private steer(r: Runner, step: number) {
    // Steering against a slide holds the lane. Only a settled car moves on to the next one, or a
    // tap that comes a moment late would send it into the oncoming traffic.
    if (this.map.touge) r.pull = this.time + 1.2
    if (this.time - r.stray < 0.4 && step === Math.sign(curvature(this.map, r.s))) return
    const target = r.lane + step
    if (target < 0 || target > 3) return
    // A repeated tap for a change that just went through must not reach the wrong side of the road.
    const { gone } = this
    if (r === this && this.map.touge && gone.step === step && this.time - gone.time < 0.35) return
    const other = this.beside(r, target)
    if (!other) {
      r.lane = target
      if (r === this) this.held = undefined
      return
    }
    // Braking alone may not save a driver boxed in behind traffic.
    // The rival alongside lifts, or the trapped car tucks in behind the leader.
    const trapped = this.hazards(r)[r.lane] === 2
    if (trapped) {
      const yielding = other === this || other.s > r.s + 1.5 ? r : other
      // On the mountain both may be crawling already, and then somebody has to go first.
      const stalled = this.map.touge && yielding.speed < 40
      if (this.time > yielding.lift && !stalled) yielding.lift = this.time + 0.5
    }
    if (r !== this) return
    // Lean on the rival and go as soon as there is room.
    this.held = { step, until: this.time + (trapped ? 1.3 : 0.45) }
    r.vx += step * 3
    this.say(r, 'Fechado!', 'warn')
    this.emit(r, 'bump')
  }

  private end(r: Runner, out: Outcome) {
    if (r.out || r.finish !== undefined) return
    r.out = out
    r.ended = this.time
    r.boosting = false
    this.emit(r, out)
    const text = {
      crash: 'PT!',
      blown: 'Motor fundiu',
      water: 'Caiu na represa',
      ravine: 'Caiu no barranco',
    }
    this.say(r, text[out], 'bad')
  }
  private propel(r: Runner, { gas, brake, nitro }: Pedals, dt: number) {
    r.cut = Math.max(0, r.cut - dt)
    if (!nitro) this.dry.delete(r)
    if (r.fuel <= 0) this.dry.add(r)
    const racing = !r.out && r.finish === undefined
    r.boosting = racing && nitro && !r.airborne && !this.dry.has(r)
    if (r.boosting) r.fuel = Math.max(0, r.fuel - 20 * dt)
    const resist = drag * r.speed ** 2
    const lifting = this.time < r.lift
    const home = r.finish !== undefined
    this.breathe(r, home || (racing && gas && !lifting && r.cut <= 0), dt)
    if (!racing || !gas) r.surge = 0
    if (r.airborne) {
      // Nothing to push against, so the engine follows the pedal.
      if (racing) this.spin(r, gas ? redline : 3200, dt)
      return
    }
    // Past the line everybody holds the speed they arrived at.
    if (home) return this.spin(r, revs(r), dt)
    if (!racing) {
      const brake = r.out === 'crash' ? 150 : r.out === 'blown' ? 44 : 0
      r.speed = Math.max(0, r.speed - (brake + resist) * dt)
      r.rpm = Math.max(0, r.rpm - 5200 * dt)
      return
    }
    r.traction = approach(r.traction, 1, 0.9, dt)
    const turning = revs(r)
    // The clutch slips away from the line. After that the wheels set the revs.
    const slip = r.gear === 0 && gas ? 3000 * clamp(1 - r.speed / 34, 0, 1) : 0
    this.spin(r, Math.max(turning, idle + slip), dt)
    const pulling = gas && r.cut <= 0 && turning < redline
    const force = pulling
      ? drive(r.speed, r.gear) * thrust(r.pressure) * r.traction * (r.boosting ? 1.45 : 1)
      : 0
    // Off the pedal the engine holds the car back.
    const hold = brake ? 78 : gas ? 0 : 7 + (9 * turning) / redline
    const kick = Math.min(r.surge, (bonus / surging) * dt)
    r.surge -= kick
    const change = lifting ? -75 : force - hold - resist
    r.speed = clamp(r.speed + change * dt + kick, 0, Math.max(gears[r.gear], r.speed))
    // Sixth has nowhere left to go, so it never overheats.
    const late = turning > bands(r.gear).late && r.gear < gears.length - 1
    if (r === this) this.overdue = late ? this.overdue + dt : 0
    if (late && gas) r.heat += (dt / meltdown) * (r.boosting ? 1.2 : 1)
    else r.heat = Math.max(0, r.heat - 0.26 * dt)
    if (r.heat >= 1) this.end(r, 'blown')
  }
  // Closing the throttle on a full turbo vents the pressure at once.
  private breathe(r: Runner, open: boolean, dt: number) {
    if (open) this.filling.add(r)
    else if (this.filling.delete(r) && r.pressure > 8 && !r.out) {
      if (r === this) this.released = r.pressure
      this.emit(r, 'sneeze')
    }
    r.pressure = spool(r.pressure, r.rpm, open, dt)
  }
  // The crankshaft has weight: revs fall between gears and flare on a downshift.
  private spin(r: Runner, target: number, dt: number) {
    const top = clamp(target, idle, redline)
    r.rpm = clamp(top, r.rpm - 8200 * dt, r.rpm + 11000 * dt)
  }
  private place(r: Runner, dt: number) {
    const offset = lane(r.lane) - r.x
    if (r.out !== 'crash' && !r.airborne) {
      // A fast car needs more road to move over, and a slow one cannot slide sideways.
      const fast = clamp(r.speed / 280, 0, 1)
      // On the mountain a driver may stop behind a broken-down car and still has to get out.
      const crawl = this.map.touge && !r.out ? 1.8 : 0
      const reach = Math.max(crawl, Math.min(10.5 - 4 * fast, (r.speed / 3.6) * 0.5))
      const aim = clamp(offset * (6.6 - 2.2 * fast), -reach, reach)
      r.vx = approach(r.vx, this.drift(r, aim, dt), 13 - 4 * fast, dt)
    } else r.vx = approach(r.vx, 0, r.airborne ? 0 : 2.4, dt)
    const { length, jump, touge } = this.map
    if (r.out === 'ravine') return this.tumble(r, dt)
    const edge = touge && !r.out && r.finish === undefined ? Infinity : 7.4
    r.x = clamp(r.x + r.vx * dt, -edge, edge)
    const before = r.s
    r.s += (r.speed * dt) / 3.6
    if (touge && Math.abs(r.x) > brink) {
      r.airborne = true
      r.climb = 0
      r.vx = Math.sign(r.x) * 8.2
      // The verge takes most of the speed, so the car goes down here and not far ahead.
      r.speed = Math.min(r.speed * 0.5, 85)
      this.end(r, 'ravine')
    }
    // Without a jump there is no edge to reach.
    const { lip, gap, ramp } = jump ?? { lip: Infinity, gap: 0, ramp: 0 }
    // A wreck or a dead engine rolls to a stop before the drop.
    if ((r.out === 'crash' || r.out === 'blown') && before <= lip - 3 && r.s > lip - 3) {
      r.s = lip - 3
      r.speed = 0
    }
    if (r.split === undefined && r.s >= quarterMile) r.split = this.crossing(r, quarterMile, dt)
    if (before <= lip && r.s > lip) {
      r.airborne = true
      r.climb = (r.speed / 3.6) * Math.sin(ramp)
      this.emit(r, 'jump')
    }
    const ground = deck(this.map, r.s)
    if (!r.airborne) r.y = ground ?? r.y
    else {
      r.climb -= gravity * dt
      r.y += r.climb * dt
      if (before < lip + gap && r.s >= lip + gap && r.y < ground! - 0.12) {
        // Short of the far side. Stop against the broken edge and drop.
        r.s = lip + gap - 2.4
        r.speed = 0
        this.end(r, 'water')
      } else if (ground !== undefined && r.y <= ground && !r.out) {
        r.airborne = false
        r.y = ground
        r.climb = 0
        r.jolt = this.time
        r.speed *= 0.97
        this.emit(r, 'land')
      } else if (r.y < -3) this.end(r, 'water')
      if (r.y < -11) {
        r.y = -11
        r.speed = 0
      }
    }
    if (r.finish === undefined && !r.out && r.s >= length) {
      r.finish = this.crossing(r, length, dt)
      r.ended = this.time
      r.boosting = false
    }
  }
  // The faster the car and the tighter the bend, the more it runs wide, lane by lane.
  private drift(r: Runner, aim: number, dt: number) {
    const force = r.finish === undefined && !r.out ? push(this.map, r.s, r.speed) : 0
    r.skid = approach(r.skid, clamp(force / 4, 0, 1), force > 0 ? 9 : 5, dt)
    if (!force) return aim
    const outside = -Math.sign(curvature(this.map, r.s))
    // Sliding tyres also wash off some speed.
    r.speed -= Math.min(20, 3 * force) * dt
    const pulling = this.time < r.pull
    if (this.slid(r) > 0.35 && this.time - r.lost > 1) r.stray = this.time
    const wide = r.lane + outside
    // Past the line, the car belongs to the next lane. A driver pulling back in gets longer.
    if (this.slid(r) > (pulling ? 5.8 : 2.1) && wide >= 0 && wide <= 3) {
      r.lane = wide
      // For a moment, a tap towards the inside goes back to the lane just lost.
      r.stray = -9
      r.lost = this.time
      const last = wide === 0 || wide === 3
      this.say(r, last ? `Puxa pra ${outside > 0 ? 'esquerda' : 'direita'}!` : 'Abriu!', 'warn')
    }
    const grip = pulling ? holding.pulling : holding.idle
    const inward = -outside * Math.min(-outside * aim, grip)
    return inward + outside * force
  }
  // Off the road there is only the slope. It takes the speed out of the car on the way down.
  private tumble(r: Runner, dt: number) {
    r.x += r.vx * dt
    r.s += (r.speed * dt) / 3.6
    r.climb -= gravity * dt
    r.y += r.climb * dt
    const floor = deck(this.map, r.s)! - slope(Math.abs(r.x) - brink)
    if (r.y > floor + 0.5) return
    r.vx = approach(r.vx, 0, 0.8, dt)
    r.speed = approach(r.speed, 0, 1.6, dt)
    if (r.y > floor) return
    if (r.climb < -4) r.jolt = this.time
    r.y = floor
    r.climb = Math.max(0, -r.climb * 0.24)
  }
  private crossing(r: Runner, line: number, dt: number) {
    const metres = (r.speed * dt) / 3.6
    return this.time - (metres ? clamp((r.s - line) / metres, 0, 1) : 0) * dt
  }

  private survey() {
    this.scan = this.time + 0.1
    // The player always counts. The camera stays with a wreck.
    let back = this.s,
      front = this.s
    for (const r of this.racers) {
      if (r.out) continue
      back = Math.min(back, r.s)
      front = Math.max(front, r.s)
    }
    // Traffic still out of sight waits for a driver who is running late.
    const due = schedule(this.map)
    const running = this.racers.filter((r) => r === this || !r.out)
    for (const o of this.obstacles) {
      if (o.kind === 'car' && running.every((r) => o.s - r.s > 560))
        o.due = this.time + due(o.meet) - due(this.s)
      this.move(o, 0)
    }
    this.near = this.obstacles.filter((o) => o.s > back - 40 && o.s < front + 480)
  }
  private move(o: Obstacle, dt: number) {
    if (o.kind === 'car') {
      if (o.struck !== undefined) {
        o.s += (Math.max(0, o.shoved! - 130 * (this.time - o.struck)) * dt) / 3.6
        return
      }
      // Nobody gets rear-ended for being slow. The car behind waits.
      for (const r of this.racers)
        if (
          !o.oncoming &&
          r.speed < cruising &&
          r.s > o.s &&
          r.s - o.s < 14 &&
          Math.abs(r.x - civilianX(o, this.time)) < 2.3
        )
          o.due += dt * (1 - r.speed / cruising)
      const easing = 2.5 * Math.sin(this.time * 0.9 + o.id * 2.4)
      o.s = o.meet + easing + ((this.time - o.due) * pace(o)) / 3.6
      if (this.map.touge && !o.oncoming) this.yield(o, dt)
      // The bridge is closed to everyone else. Traffic stops in line on the shoulder.
      const over = o.s - ((this.map.jump?.bridge ?? Infinity) - 140)
      if (over > 0) {
        const room = 118 - (o.id % 14) * 7
        o.s += room * (1 - Math.exp(-over / room)) - over
        const t = clamp(over / 90, 0, 1)
        o.aside = t * t * (3 - 2 * t)
      }
      if (o.swerve !== undefined && o.signal === undefined) {
        const near = this.racers.some((r) => !r.out && o.s > r.s && o.s - r.s < 40 + r.speed * 0.55)
        if (near) o.signal = this.time
      }
    } else if (o.kind === 'broken' && o.struck !== undefined) {
      o.s += (Math.max(0, o.shoved! - 130 * (this.time - o.struck)) * dt) / 3.6
    } else if (o.kind === 'lorry' && o.start === undefined) {
      if (this.racers.some((r) => !r.out && o.s - r.s < 90 + r.speed)) o.start = this.time
    }
  }
  // At walking pace a wreck is pushed out of the way, or a pile-up could close the mountain road.
  shoves(r: Runner, o: Obstacle) {
    return !!this.map.touge && o.kind === 'car' && o.struck !== undefined && r.speed < 25
  }
  // Drivers brake for bends here, so the car behind also leaves room for one that cut in slowly.
  private yield(o: Civilian, dt: number) {
    for (const r of this.racers) {
      const gap = r.s - o.s
      const room = trafficShapes[o.model].halfLength + chassis[r.model].halfLength + 2
      if (gap < 4 || gap > room || Math.abs(r.x - civilianX(o, this.time)) > 2.6) continue
      const back = Math.min(room - gap, 7 * dt)
      o.s -= back
      o.due += (back * 3.6) / cruising
    }
  }
  private meet(r: Runner, o: Obstacle, before: number) {
    const { halfLength, halfWidth } = chassis[r.model]
    if (o.kind === 'hole' || o.kind === 'cones' || o.kind === 'branch') {
      if (before > o.s || r.s + halfLength < o.s || o.hit.has(r.id)) return
      if (Math.abs(r.x - lane(o.lane)) > 1.75) return
      o.hit.set(r.id, this.time)
      r.speed *= toll[o.kind]
      r.jolt = this.time
      this.emit(r, o.kind)
      this.say(r, warning[o.kind], 'warn')
      return
    }
    if (o.kind === 'car' || o.kind === 'broken') {
      const shape = trafficShapes[o.model]
      const x = o.kind === 'car' ? civilianX(o, this.time) : lane(o.lane)
      if (Math.abs(o.s - r.s) > halfLength + shape.halfLength) return
      if (Math.abs(r.x - x) > halfWidth + shape.halfWidth - 0.12) return
      if (o.kind === 'car' && this.shoves(r, o)) {
        // Nobody picks up speed while leaning on a wreck.
        o.x += (Math.sign(x - r.x) || 1) * 0.05
        r.speed = Math.min(r.speed, 22)
        return
      }
      // The wreck stays behind the car it hit, at any closing speed.
      if (o.struck === undefined) {
        o.struck = this.time
        // A head-on crash leaves little of the speed on either side.
        const head = o.kind === 'car' && o.oncoming
        if (head) r.speed *= 0.5
        o.shoved = Math.max(o.kind === 'broken' || head ? 0 : cruising, r.speed * 0.66)
      }
      this.wreckInto(r, Math.sign(x - r.x) || 1)
      return
    }
    if (Math.abs(o.s - r.s) > halfLength + lorry.halfWidth) return
    const span = underLorry(o, r.x, this.time, halfWidth)
    if (span === 'solid') {
      o.stopped ??= this.time
      r.speed *= 0.25
      this.wreckInto(r, 0)
    } else if (span === 'under' && !o.hit.has(r.id)) {
      o.hit.set(r.id, this.time)
      this.refuel(r, 25)
      this.emit(r, 'under')
      this.say(r, 'Por baixo!', 'perfect')
    }
  }
  private wreckInto(r: Runner, side: number) {
    if (r.out) return
    if (r === this) {
      const strength = clamp(this.speed / 200, 0.55, 1)
      this.impact = { time: this.time, strength, side, ahead: 2, twist: -side * 9 }
    }
    this.end(r, 'crash')
    r.speed *= 0.62
    r.vx = -side * 3.4
  }
  // Rivals never wreck each other. The car behind loses the momentum.
  private queue() {
    const racers = this.racers
    for (const a of racers)
      for (const b of racers) {
        if (a === b || a.airborne || b.airborne || b.s < a.s) continue
        const reach = chassis[a.model].halfLength + chassis[b.model].halfLength
        if (b.s - a.s > reach || Math.abs(a.x - b.x) > sharing) continue
        if (b.out && !a.out) {
          // A wreck can close the only free lane, so it is shouldered aside and costs speed.
          b.x = clamp(b.x + (Math.sign(b.x - a.x) || 1) * 0.2, -7.4, 7.4)
          if (this.time - a.jolt > 0.8) {
            a.jolt = this.time
            a.speed *= 0.8
            this.emit(a, 'bump')
            this.say(a, 'Destroço!', 'warn')
          }
          continue
        }
        // Alongside, ease apart. Behind, follow the bumper ahead.
        if (b.s - a.s < reach * 0.55) {
          const push = (sharing - Math.abs(a.x - b.x)) * (Math.sign(a.x - b.x) || 1)
          a.x += push * 0.08
          b.x -= push * 0.08
          continue
        }
        if (a.speed > b.speed + 8) {
          this.emit(a, 'bump')
          this.emit(b, 'bump')
        }
        a.s = b.s - reach
        a.speed = Math.min(a.speed, b.speed * 0.985)
      }
  }

  // How far behind a car still blocks its lane. On the mountain a slowed driver gets caught from behind.
  blind(r: Runner, o: Obstacle) {
    if (!this.map.touge) return 5.2
    const still = !pace(o)
    return still ? 4.75 : 5.2 + (Math.max(0, pace(o) - r.speed) / 3.6) * 0.9
  }
  // Nearest danger per lane inside the warning window: 1 slows the car, 2 ends the race.
  hazards(r: Runner = this, window = 2.8) {
    return lanes.map((i) => {
      let level = 0
      for (const o of this.obstacles) {
        const closing = Math.max(8, (r.speed - pace(o)) / 3.6)
        const wait = (o.s - r.s) / closing
        const solid = o.kind === 'car' || o.kind === 'broken'
        // Include a car still alongside, where a lane change would clip it.
        if (o.s - r.s < (solid ? -this.blind(r, o) : -2) || wait > window) continue
        if (o.kind === 'car') {
          const target = o.signal === undefined || o.swerve === undefined ? o.x : lane(o.swerve)
          const x = civilianX(o, this.time)
          if (Math.min(Math.abs(x - lane(i)), Math.abs(target - lane(i))) < 1.8) level = 2
        } else if (o.kind === 'lorry') {
          const width = chassis[r.model].halfWidth + berth
          if (underLorry(o, lane(i), this.time + wait, width) === 'solid') level = 2
        } else if (o.lane === i) level = Math.max(level, solid ? 2 : 1)
      }
      // A rival that is out of the race slows whoever hits it.
      for (const o of this.racers) {
        if (o === r || !o.out || o.airborne || o.s < r.s - 2) continue
        if ((o.s - r.s) / Math.max(8, (r.speed - o.speed) / 3.6) > window) continue
        if (Math.min(Math.abs(o.x - lane(i)), Math.abs(wreckX(o) - lane(i))) < sharing) level ||= 1
      }
      return level
    })
  }

  override step(input: Controls, dt: number) {
    if (dt <= 0) return
    if (!this.launched) this.launch()
    this.time += dt
    if (this.time >= this.scan) this.survey()
    for (const o of this.near) this.move(o, dt)
    if (this.held) {
      if (this.time > this.held.until || this.out) this.held = undefined
      else if (!this.beside(this, this.lane + this.held.step)) {
        this.lane += this.held.step
        this.gone = { step: this.held.step, time: this.time }
        this.held = undefined
      }
    }
    this.throttle = input.gas || input.nitro
    this.braking = input.brake && !this.throttle
    // Holding the nitro is also holding the throttle, so one thumb is enough.
    this.propel(this, { gas: this.throttle, brake: this.braking, nitro: input.nitro }, dt)
    for (const bot of this.bots) {
      const pedals = pilot(this, bot, bot.pilot, this.dice)
      this.propel(bot, pedals, dt)
      // Below the current speed only while braking, which lights the lamps.
      bot.speedLimit = pedals.brake ? 0 : Infinity
    }
    for (const r of this.racers) {
      const before = r.s
      this.place(r, dt)
      if (r.airborne || r.out || r.finish !== undefined) continue
      for (const o of this.near) if (Math.abs(o.s - r.s) < 12) this.meet(r, o, before)
    }
    this.queue()
    for (const bot of this.bots) bot.wheelDistance = bot.s
    this.peak = Math.max(this.peak, this.speed)
  }
  // Finish the race for everyone still on the road, so the results have every time.
  settle() {
    const idleHands = { turn: 0, gas: false, brake: false, drift: false, nitro: false }
    for (let i = 0; i < 120 * 150; i++) {
      if (this.bots.every((b) => b.out || b.finish !== undefined)) break
      this.step(idleHands, 1 / 120)
    }
    this.events.length = 0
  }
}

function grid(random: () => number): Bot[] {
  const pool = rivals.filter((r) => typeof r.model === 'string')
  // One quick driver, one steady one and one who makes mistakes.
  return [0.62, 0.57, 0.44].map((skill, i) => {
    const [{ name, marker, model }] = pool.splice(Math.floor(random() * pool.length), 1)
    const side = [1, 3, 0][i]
    return {
      id: i + 1,
      name,
      marker,
      model: model as Model,
      pilot: {
        skill,
        noticed: new Map(),
        think: i * 0.03,
        shiftAt: 0,
        gear: -1,
        launch: launcher(skill),
      },
      s: 0,
      x: lane(side),
      vx: 0,
      lane: side,
      y: 0,
      climb: 0,
      airborne: false,
      speed: 0,
      gear: 0,
      rpm: idle,
      cut: 0,
      traction: 1,
      heat: 0,
      pressure: 10,
      surge: 0,
      fuel: 60,
      boosting: false,
      skid: 0,
      pull: -9,
      stray: -9,
      lost: -9,
      jolt: -9,
      lift: 0,
      wheelDistance: 0,
      speedLimit: Infinity,
    }
  })
}
const launcher = (skill: number) => (random: () => number) =>
  random() < skill * 0.8 ? 6350 : random() < 0.5 ? 4600 : redline

// When a clean run reaches each point. Traffic is timed to meet the pack there.
const schedules = new Map<TrackMap, (s: number) => number>()
function schedule(map: TrackMap) {
  let at = schedules.get(map)
  if (at) return at
  const times: number[] = []
  let s = 0,
    speed = 0,
    gear = 0,
    cut = 0,
    psi = 10,
    surge = 0,
    time = 0
  while (s < map.length) {
    // Drop back into the power after slowing down for a bend.
    if (map.touge) while (gear > 0 && speed < gears[gear - 1] * 0.8) gear--
    if (gear < 5 && (speed / gears[gear]) * redline > bands(gear).perfect + 60) {
      gear++
      surge += bonus
      cut = 0.15
    }
    cut -= 1 / 60
    psi = spool(psi, (speed / gears[gear]) * redline + (gear ? 0 : 2500), cut <= 0, 1 / 60)
    const kick = Math.min(surge, bonus / surging / 60)
    surge -= kick
    speed += ((cut > 0 ? 0 : drive(speed, gear) * thrust(psi)) - drag * speed ** 2) / 60 + kick
    speed = Math.min(speed, approachSpeed(map, s))
    s += speed / 3.6 / 60
    time += 1 / 60
    while (times.length * 10 <= s) times.push(time)
  }
  at = (d) => times[clamp(Math.round(d / 10), 0, times.length - 1)]
  schedules.set(map, at)
  return at
}

export { jumpSpeed }
