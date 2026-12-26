import { chassis, collision, trafficShapes, type Impact, type Model } from './contact.ts'

export const districts = ['Orla de Ipanema', 'Centro Neon', 'Túnel Remix', 'Ponte da Baía']
export const challenges = [
  { label: 'Ultrapasse 5 carros', target: 5 },
  { label: 'Passe de raspão 2 vezes', target: 2 },
  { label: 'Use 3 s de nitro', target: 3 },
  { label: 'Chegue a 270 km/h', target: 270 },
]
export const sectorLength = 950
export const district = (s: number) => Math.floor(Math.max(0, s) / sectorLength) % districts.length
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
export const approach = (x: number, target: number, rate: number, dt: number) =>
  x + (target - x) * (1 - Math.exp(-rate * dt))
export const lane = (i: number) => (i - 1.5) * 3.85
// The renderer and physics share this road centerline (metres).
export const center = (s: number) =>
  24 * Math.cos(s / 109) + 12 * Math.cos(s / 70) + 39 * Math.sin(s / 212)
export const slope = (s: number) => (center(s + 1) - center(s - 1)) / 2
export const curvature = (s: number) => (slope(s + 3) - slope(s - 3)) / 6
export type Controls = { turn: number; gas: boolean; brake: boolean; drift: boolean; nitro: boolean }
export type Car = {
  s: number
  x: number
  speed: number
  id: number
  model: number
  color: number
  passed: boolean
  nearest: number
}
export const neutral: Controls = { turn: 0, gas: false, brake: false, drift: false, nitro: false }
export class Race {
  s = 0
  x = lane(2)
  vx = 0
  private selectedModel: Model = 'fluence'
  get model() {
    return this.selectedModel
  }
  set model(value: Model) {
    this.selectedModel = value
  }
  steering = 0
  yawRate = 0
  protected slide = 0
  load = 0
  impact?: Impact
  wreck?: { id: number; forward: number; right: number; twist: number }
  get tuning() {
    return chassis[this.model]
  }
  get slideAngle() {
    return this.slide
  }
  get wheelAngle() {
    const lock = 0.46 - 0.23 * clamp(Math.abs(this.speed) / 210, 0, 1)
    return clamp(-this.steering * lock + this.slide * 0.94, -0.5, 0.5)
  }
  get yaw() {
    return -Math.atan2(this.vx, this.speed / 3.6) * 0.74 - this.slide
  }
  speed = 105
  score = 0
  fuel = 60
  combo = 1
  chain = 0
  passed = 0
  close = 0
  bestCombo = 1
  crash = false
  boosting = false
  drifting = false
  slip = false
  braking = false
  scrape = 0
  peak = 0
  time = 0
  elapsedDrift = 0
  traffic: Car[] = []
  challengeProgress = 0
  challengeWon = false
  wins = 0
  private sector = 0
  private locked = false
  private serial = 0
  private next = 70
  private gap = 1
  private random: () => number
  readonly mode: 'endless' | 'street' | 'drag'
  throttle = false
  constructor(random = Math.random, mode: 'endless' | 'street' | 'drag' = 'endless') {
    this.random = random
    this.mode = mode
    if (mode === 'endless') this.populate()
  }
  private populate() {
    while (this.next < this.s + 440) {
      const level = clamp(this.s / 5000, 0, 1)
      const gap = this.serial === 0 ? 1 : clamp(this.gap + Math.floor(this.random() * 3) - 1, 0, 3)
      this.gap = gap
      const count =
        this.serial === 0
          ? 1
          : 1 + Number(this.random() < 0.55 + level * 0.4) + Number(this.random() < level * 0.7)
      const lanes = [0, 1, 2, 3].filter((i) => i !== gap)
      // Each group leaves a lane open within one lane of the previous opening.
      for (let i = 0; i < count; i++) {
        const index =
          this.serial === 0 ? 2 : lanes.splice(Math.floor(this.random() * lanes.length), 1)[0]
        this.traffic.push({
          id: this.serial++,
          x: lane(index),
          s: this.next + this.random() * 5,
          speed: 58 + level * 12,
          model: Math.floor(this.random() * 3),
          color: Math.floor(this.random() * 7),
          passed: false,
          nearest: Infinity,
        })
      }
      this.next += 83 - level * 32 + this.random() * 22
    }
  }
  private reward(base: number, charge: number, link: boolean) {
    if (link) {
      this.combo = this.chain > 0 ? Math.min(8, this.combo + 1) : 1
      this.bestCombo = Math.max(this.bestCombo, this.combo)
      this.chain = 4.5
    }
    this.fuel = Math.min(100, this.fuel + charge)
    this.score += Math.round(base * this.combo)
  }
  private challenge(dt: number, passed: number, near: number) {
    const current = Math.floor(this.s / sectorLength)
    if (this.sector !== current) {
      this.sector = current
      this.challengeProgress = 0
      this.challengeWon = false
    }
    if (this.challengeWon) return
    const d = district(this.s)
    if (d === 0) this.challengeProgress += this.passed - passed
    else if (d === 1) this.challengeProgress += this.close - near
    else if (d === 2 && this.boosting) this.challengeProgress += dt
    else if (d === 3) this.challengeProgress = Math.max(this.challengeProgress, this.speed)
    if (this.challengeProgress >= challenges[d].target) {
      this.challengeWon = true
      this.wins++
      this.reward(500, 40, false)
    }
  }
  protected changeSpeed(dt: number) {
    const target = this.braking
      ? 78
      : this.boosting
        ? 306
        : this.drifting
          ? 135
          : this.throttle
            ? 239
            : 155 + Math.min(36, this.s / 130)
    this.speed = approach(this.speed, target, this.boosting ? 1.65 : this.braking ? 2.2 : 0.82, dt)
  }
  protected accelerate(input: Controls, dt: number) {
    this.time += dt
    this.chain = Math.max(0, this.chain - dt)
    if (!this.chain) this.combo = 1
    if (!input.nitro) this.locked = false
    if (this.fuel <= 0) this.locked = true
    this.braking = input.brake
    this.throttle = input.gas && !input.brake
    this.boosting =
      !this.locked &&
      input.nitro &&
      !input.brake &&
      this.speed >= 0 &&
      this.fuel > 0 &&
      (this.mode === 'endless' || this.throttle)
    this.drifting =
      input.drift && !!input.turn && !this.boosting && this.speed > (this.drifting ? 89 : 92)
    const before = this.speed
    this.changeSpeed(dt)
    // Positive load means weight on the front tyres. A lift transfers less
    // weight than braking, and reapplying the throttle unwinds it gradually.
    this.load = approach(this.load, clamp((before - this.speed) / (dt * 120), -0.7, 1), 9, dt)
    const turn = clamp(input.turn, -1, 1)
    const pace = clamp(Math.abs(this.speed) / 250, 0, 1)
    const unwind = !turn || turn * this.steering < 0
    const endless = this.mode === 'endless'
    const windUp = endless ? 14 - pace * 3 : this.drifting ? 16 : 8.5 - 4.6 * pace
    const rate = unwind ? (endless ? 15 : 22) : windUp
    this.steering = approach(this.steering, turn, rate * this.tuning.response, dt)
    if (!turn && Math.abs(this.steering) < 0.0001) this.steering = 0
    this.peak = Math.max(this.speed, this.peak)
    if (this.boosting) this.fuel = Math.max(0, this.fuel - 28 * dt)
    this.scrape = Math.max(0, this.scrape - dt)
    return (this.speed * dt) / 3.6
  }
  private drive(input: Controls, dt: number) {
    const advance = this.accelerate(input, dt)
    const pull = ((curvature(this.s) * this.speed * this.speed) / 155) * clamp((this.s - 110) / 90, 0, 1)
    const pace = clamp((this.speed - 80) / 200, 0, 1)
    const target = this.steering * (this.drifting ? 12 + 2 * pace : 9.3 + pace)
    const grip = this.drifting ? 6 : (13 - 2 * pace) * this.tuning.grip
    this.vx = approach(this.vx, target - pull * (this.drifting ? 0.18 : 1), grip, dt)
    this.x += this.vx * dt
    if (Math.abs(this.x) > 7.15) {
      this.x = clamp(this.x, -7.15, 7.15)
      this.vx = 0
      this.speed = Math.max(78, this.speed - 135 * dt)
      this.chain = 0
      this.combo = 1
      this.drifting = false
      this.scrape = 0.18
    }
    const drift = (0.23 + pace * 0.18 + (this.throttle ? 0.05 : 0)) / this.tuning.grip
    this.slide = approach(
      this.slide,
      this.drifting ? this.steering * drift : 0,
      this.drifting ? 12 : 10,
      dt,
    )
    if (this.drifting) {
      this.elapsedDrift += dt
      this.fuel = Math.min(100, this.fuel + dt * 12)
    } else if (this.elapsedDrift) {
      if (this.elapsedDrift > 0.36 && !this.scrape) this.reward(this.elapsedDrift * 120, 0, false)
      this.elapsedDrift = 0
    }
    this.s += advance
    return advance
  }
  step(input: Controls, dt: number) {
    if (this.crash || dt <= 0) return
    const advance = this.drive(input, dt)
    this.score += advance * (this.boosting ? 2 : 1) * this.combo
    const passed = this.passed,
      near = this.close
    this.slip = false
    for (const c of this.traffic) {
      c.s += (c.speed * dt) / 3.6
      const z = c.s - this.s,
        dx = Math.abs(c.x - this.x)
      if (z > 5 && z < 30 && dx < 1.25 && !this.boosting) this.slip = true
      if (Math.abs(z) < 5.1 && dx < 5.1) {
        if (Math.abs(z) < 4.05) c.nearest = Math.min(c.nearest, dx)
        // Same local coordinates as World.track, including the bend in the road.
        const tangent = slope(this.s)
        const hit = collision(
          {
            pos: { x: this.x, z: 0, angle: -this.yaw },
            shape: this.tuning,
            course: 0,
            forward: this.speed / 3.6,
            right: this.vx,
            spin: 0,
          },
          {
            pos: {
              x: c.x + center(c.s) - center(this.s) - z * tangent,
              z: -z,
              angle: Math.atan(slope(c.s) - tangent),
            },
            shape: trafficShapes[c.model],
            course: 0,
            forward: c.speed / 3.6,
            right: 0,
            spin: 0,
          },
          dt,
        )
        if (hit) {
          this.impact = { ...hit.impact, time: this.time }
          this.wreck = { id: c.id, ...hit.second }
          this.crash = true
          return
        }
      }
      if (z < -this.tuning.halfLength - trafficShapes[c.model].halfLength && !c.passed) {
        c.passed = true
        this.passed++
        if (c.nearest < 2.72) {
          this.close++
          this.reward(250, 25, true)
        } else {
          this.score += 35 * this.combo
          this.fuel = Math.min(100, this.fuel + 4)
        }
      }
    }
    if (this.slip) this.fuel = Math.min(100, this.fuel + 15 * dt)
    this.challenge(dt, passed, near)
    this.traffic = this.traffic.filter((c) => c.s > this.s - 16)
    this.populate()
  }
}
