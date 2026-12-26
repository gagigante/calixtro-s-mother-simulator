import test from 'node:test'
import assert from 'node:assert/strict'
import { neutral, lane } from '../src/simulation.ts'
import { testDriver } from '../scripts/street-driver.mjs'
import { StreetRace } from '../src/street.ts'
import { finishX, finishZ, turnDuration } from '../src/street-finish.ts'
import { chassis, collision } from '../src/contact.ts'
import {
  advance,
  checkpoints,
  gateRadius,
  locate,
  exit,
  heading,
  node,
  pose,
  radius,
  remaining,
  size,
  span,
  suggest,
} from '../src/course.ts'

const tick = 1 / 120
function emptyRace() {
  const r = new StreetRace(() => 0.5)
  r.cars = []
  r.bots = []
  return r
}
function driveFor(r, ticks, controls = {}) {
  for (let i = 0; i < ticks; i++) r.step({ ...neutral, ...controls }, tick)
}

test('two columns of five put the player last and never repeat a model, even after a fallback', () => {
  const garage = Object.keys(chassis)
  const starters = new Set(garage.filter((id) => id !== 'palioKayko'))
  for (const model of garage) {
    const r = new StreetRace()
    r.model = model
    const grid = [r, ...r.bots]
    assert.equal(grid.length, 10)
    assert.equal(r.position, 10)
    assert.equal(new Set(r.bots.map((b) => b.name)).size, 9)
    assert.equal(new Set(r.bots.map((b) => b.marker)).size, 9)
    const expected = new Set(starters)
    if (model === 'palioKayko') {
      expected.delete('fluence')
      expected.add(model)
    }
    assert.deepEqual(new Set(grid.map((d) => d.model)), expected)
    assert.ok(r.bots.every((b) => b.pos.z < r.pos.z))
    for (const column of [1, 2]) {
      const cars = grid.filter((d) => Math.abs(d.pos.x - 2 * span - lane(column)) < 1e-6)
      assert.equal(cars.length, 5)
      for (let i = 1; i < cars.length; i++) assert.ok(cars[i - 1].pos.z - cars[i].pos.z > 4.6)
    }
    r.model = 'fluence'
    assert.deepEqual(new Set(grid.map((d) => d.model)), starters)
  }
})

test('all three Palios share handling', () => {
  assert.equal(chassis.palioMordeFronha, chassis.palio)
  assert.equal(chassis.palioKayko, chassis.palio)
})

test('the grid starts at rest, only the accelerator can launch the player', () => {
  const r = new StreetRace(() => 0.5)
  const start = { ...r.pos }
  assert.ok([r, ...r.bots].every((d) => d.speed === 0))
  driveFor(r, 120)
  driveFor(r, 120, { turn: 1, drift: true, nitro: true })
  assert.equal(r.speed, 0)
  assert.equal(r.s, 0)
  assert.equal(r.fuel, 60)
  assert.deepEqual(r.pos, start)
  assert.ok(r.bots.every((d) => d.speed > 90 && d.pos.z < start.z))

  const grid = new StreetRace(() => 0.5)
  driveFor(grid, 120, { gas: true })
  assert.ok(grid.speed > 45 && grid.speed < 65)
  driveFor(grid, 120, { gas: true })
  assert.ok(grid.speed > 100 && grid.bots.every((d) => Math.abs(d.speed - grid.speed) < 1))
})

test('the pack can clear oncoming traffic in either lane on the opening straight', () => {
  for (const value of [0.25, 0.75]) {
    const r = new StreetRace(() => value)
    const initial = r.bots.map((b) => b.x)
    driveFor(r, 5 * 120, { gas: true })
    assert.ok(r.bots.some((b, i) => Math.abs(b.x - initial[i]) > 3))
    assert.ok(r.bots.every((b) => b.speed > 130))
    assert.equal(r.hits, 0)
  }
})

test('a rival matches slower traffic when all lanes are blocked, then takes the opening', () => {
  const r = new StreetRace(() => 0.5)
  const bot = r.bots[0]
  r.bots = [bot]
  bot.speed = 225
  bot.path.left = 195
  bot.x = bot.target = lane(1)
  bot.pos = pose(bot.path, bot.x)
  r.cars.length = 4
  for (const [i, c] of r.cars.entries()) {
    c.path = { ...bot.path, left: bot.path.left - 35 }
    c.x = c.target = lane(i)
    c.pos = pose(c.path, c.x)
  }
  for (let i = 0; i < 240; i++) {
    r.step(neutral, tick)
    assert.ok(r.cars.every((c) => c.speed === 76))
  }
  assert.ok(bot.speed > 65 && bot.speed < 95)
  r.cars.splice(2, 1)
  driveFor(r, 120)
  assert.equal(bot.target, lane(2))
  assert.ok(bot.speed > 100 && bot.x > 1)
})

test('all nine navigate live traffic and finish even with the player left at the start', () => {
  let seed = 149
  const r = new StreetRace(() => (seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 250 * 120 && !r.bots.every((b) => b.finish !== undefined); i++)
    r.step(neutral, tick)
  assert.ok(r.bots.every((b) => b.gates === checkpoints.length && b.finish <= r.time))
  assert.equal(r.position, 10)
  assert.ok(!r.finished)
  driveFor(r, 120 * 3)
  const stopped = r.bots.map((b) => ({ ...b.pos }))
  const distances = stopped.map((pos) => Math.hypot(pos.x - finishX, pos.z - finishZ))
  assert.ok(r.bots.every((bot) => bot.speed === 0))
  assert.ok(Math.max(...distances) < gateRadius)
  // This field has both fast straight entries and slower corner entries.
  // No shared parking radius should pull them back into formation.
  assert.ok(Math.max(...distances) - Math.min(...distances) > 6)
  // A late player reaches a junction already occupied by nine drivers.
  driveFor(r, 120 * 15)
  assert.deepEqual(
    r.bots.map((b) => b.pos),
    stopped,
  )
  r.path = { next: checkpoints.at(-1), dir: 0, left: 28, turn: 0 }
  r.pos = pose(r.path, 0)
  r.gates = checkpoints.length - 1
  r.speed = 220
  driveFor(r, 120 * 6)
  assert.ok(r.finished && r.position === 10)
  // A late arrival can move another car, but the field must settle
  // without interpenetrating even when two bumpers come to rest together.
  assert.ok(r.settled)
  for (const [i, driver] of r.finishers.entries()) {
    assert.equal(driver.speed, 0)
    for (const other of r.finishers.slice(0, i)) {
      const contact = collision(driver.turn.body, other.turn.body, tick)
      assert.ok(!contact || contact.depth < 0.001)
    }
  }
})

test('lifting off coasts to rest, cancels nitro and cannot create propulsion even during a drift', () => {
  const r = emptyRace()
  driveFor(r, 120, { gas: true, nitro: true })
  assert.ok(r.speed > 85 && r.boosting && r.fuel < 60)
  const { speed, fuel, s } = r
  driveFor(r, 120, { nitro: true })
  assert.ok(!r.boosting && r.speed < speed && r.speed > speed * 0.7 && r.s > s)
  assert.equal(r.fuel, fuel)
  driveFor(r, 120 * 10)
  assert.equal(r.speed, 0)
  driveFor(r, 10, { gas: true, brake: true, nitro: true })
  assert.ok(!r.throttle && !r.boosting && !r.speed)
  r.speed = 115
  driveFor(r, 24, { turn: 1, drift: true })
  assert.ok(r.drifting && r.speed < 115)
})

test('short taps at speed stay in the lane, settle smoothly and can be cancelled with opposite lock', () => {
  for (const ticks of [10, 12, 14]) {
    const r = emptyRace()
    const x = r.pos.x
    r.speed = 200
    driveFor(r, ticks, { gas: true, turn: 1 })
    const initial = r.pos.angle
    const rate = r.yawRate
    driveFor(r, 8, { gas: true })
    assert.ok(r.steering > 0 && r.yawRate > 0 && r.yawRate < rate)
    driveFor(r, 112 - ticks, { gas: true })
    const settled = r.pos.angle
    assert.ok(settled > initial && settled < 0.035 && !r.yawRate)
    assert.ok(r.pos.x > x + 0.5 && r.pos.x < x + (lane(2) - lane(1)) / 2)
    driveFor(r, ticks, { gas: true, turn: -1 })
    assert.ok(r.pos.angle < settled && r.yawRate < 0)
    driveFor(r, 36, { gas: true })
    assert.ok(Math.abs(r.pos.angle) < settled * 0.3)
  }
})

test('lifting, braking and drifting give distinct steering responses at the same intersection', () => {
  const turn = (controls) => {
    const r = emptyRace()
    r.speed = 200
    r.pos = { x: span * 2, z: span * 5 + radius, angle: 0 }
    r.path = locate(r.pos)
    driveFor(r, 91, { turn: 1, ...controls })
    assert.equal(r.scrape, 0)
    return r
  }
  const powered = turn({ gas: true })
  const coast = turn({})
  const brake = turn({ brake: true })
  const drift = turn({ drift: true })
  const powerSlide = turn({ drift: true, gas: true })
  assert.ok(powered.pos.angle < coast.pos.angle && coast.pos.angle < brake.pos.angle)
  assert.ok(brake.pos.angle < drift.pos.angle && drift.pos.angle < powerSlide.pos.angle)
  assert.ok(powered.speed > coast.speed && coast.speed > powerSlide.speed)
  assert.ok(powerSlide.speed > drift.speed && drift.speed > brake.speed)
  assert.ok(Math.abs(drift.yaw) < Math.abs(powerSlide.yaw))
})

test('a sustained powered drift stays engaged near the entry speed until the driver lifts', () => {
  const r = emptyRace()
  r.speed = 100
  r.pos = { x: 2 * span, z: 5 * span + 16, angle: 0 }
  r.path = locate(r.pos)
  for (let i = 0; i < 80; i++) {
    r.step({ ...neutral, gas: true, drift: true, turn: 1 }, tick)
    assert.ok(r.drifting && !r.scrape)
  }
  driveFor(r, 18, { drift: true, turn: 1 })
  assert.ok(!r.drifting && r.speed < 92)
})

test('the accelerator modulates an ongoing slide without triggering drift on its own', () => {
  for (const drift of [false, true]) {
    const r = emptyRace()
    r.speed = 200
    r.pos = { x: 2 * span, z: 5 * span + radius, angle: 0 }
    r.path = locate(r.pos)
    const steer = { turn: 1, drift }
    driveFor(r, 42, { ...steer, gas: true })
    const initial = Math.abs(r.yaw)
    driveFor(r, 24, steer)
    const lifted = Math.abs(r.yaw)
    assert.equal(r.drifting, drift)
    driveFor(r, 24, { ...steer, gas: true })
    assert.equal(r.drifting, drift)
    if (drift) {
      assert.ok(lifted < initial - 0.05 && Math.abs(r.yaw) > lifted + 0.05)
      // Unwind before the apex. The remaining angular velocity completes the turn.
      assert.ok(r.pos.angle < Math.PI / 2 && !r.scrape)
      driveFor(r, 120, { gas: true })
      assert.ok(Math.abs(r.pos.angle - Math.PI / 2) < 0.01)
      assert.ok(r.pos.x > 2 * span + 60 && !r.scrape && r.speed > 190)
    }
  }
})

test('launch nitro buys a lead but at least one rival stays within 50 m on the opening straight', () => {
  const r = new StreetRace(() => 0.5)
  r.cars = []
  driveFor(r, 120 * 2, { gas: true, nitro: true })
  driveFor(r, 120 * 3, { gas: true })
  const gaps = r.bots.map((b) => b.pos.z - r.pos.z)
  assert.ok(gaps.every((gap) => gap > 0))
  assert.ok(Math.min(...gaps) < 50 && r.bots.some((b) => b.speed > r.speed))
})

test('both driving styles can clear the empty course with decisions only every 100 ms', () => {
  for (const style of ['freio', 'drift']) {
    const r = emptyRace()
    const drive = testDriver(style)
    for (let i = 0; i < 1800 && !r.finished; i++) driveFor(r, 12, drive(r))
    assert.ok(r.finished && r.time >= 120 && r.time <= 180)
  }
})

test('every approach to every checkpoint has a shortest legal route, including goals behind us', () => {
  for (let next = 0; next < size * size; next++)
    for (let dir = 0; dir < 4; dir++)
      for (const [index, goal] of checkpoints.entries()) {
        const p = { next, dir, turn: 0, left: 150 }
        const expected = remaining(p, index)
        let travelled = p.left
        while (p.next !== goal) {
          const turn = suggest(p, index)
          assert.notEqual(turn, 2)
          p.next = exit(p, turn)
          assert.notEqual(p.next, -1)
          p.dir = heading(p, turn)
          travelled += span
          assert.ok(travelled <= expected)
        }
        assert.equal(travelled, expected)
      }
})

test('all exits are continuous for all lanes through both ends of the arc', () => {
  for (let dir = 0; dir < 4; dir++)
    for (const turn of [0, 1, 3])
      for (const x of [0, 1, 2, 3].map(lane)) {
        const p = { next: node(3, 3), dir, turn, left: radius }
        for (const left of [radius, -radius + 0.001]) {
          p.left = left
          const a = pose(p, x)
          advance(p, 0.002)
          const b = pose(p, x)
          assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.003)
          assert.ok(Math.cos(a.angle - b.angle) > 0.999)
        }
      }
})

test('ignoring the GPS drives straight through the crossing and into a dead end without steering', () => {
  const r = emptyRace()
  const start = r.pos.x
  assert.equal(suggest(r.path, 0), 1)
  for (let i = 0; i < 120 * 40; i++) r.step({ ...neutral, gas: true }, tick)
  assert.equal(r.pos.angle, 0)
  assert.equal(r.pos.x, start)
  assert.equal(r.pos.z, -radius + 2.5)
  assert.equal(r.gates, 0)
  assert.equal(r.speed, 0)
  assert.ok(!r.crash && r.scrape)
  driveFor(r, 120, { gas: true, turn: 1 })
  assert.equal(r.pos.angle, 0)
  assert.equal(r.speed, 0)
})

test('an angled wall contact slows the car but preserves enough traction to steer out', () => {
  for (const side of [-1, 1]) {
    const r = emptyRace()
    const angle = (side * Math.PI) / 4
    r.pos = { x: span * 2 + side * 5, z: span * 5 + 160, angle }
    r.path = locate(r.pos)
    r.speed = 85
    driveFor(r, 240, { gas: true })
    assert.equal(r.pos.angle, angle)
    assert.ok(r.scrape && r.speed > 20 && r.speed < 85)
    for (let i = 0; i < 150 && r.pos.angle * side > -0.05; i++)
      r.step({ ...neutral, gas: true, turn: -side }, tick)
    driveFor(r, 90, { gas: true })
    assert.ok(!r.scrape && r.speed > 60 && !r.crash)
  }
})

test('steering changes the heading continuously and releasing it never aligns to the road', () => {
  for (const direction of [-1, 1]) {
    const r = emptyRace()
    const x = r.pos.x
    r.speed = 105
    driveFor(r, 16, { turn: direction })
    const initial = r.pos.angle
    assert.ok(initial * direction > 0.025 && (r.pos.x - x) * direction > 0)
    driveFor(r, 80, { gas: true })
    const angle = r.pos.angle
    assert.ok(angle * direction > 0.055 && angle * direction < 0.09)
    driveFor(r, 420, { gas: true })
    assert.equal(r.pos.angle, angle)
    assert.ok(r.scrape && r.speed > 80)
  }
})

test('drift rotates faster and actually drives out on the perpendicular street in either direction', () => {
  for (const turn of [-1, 1]) {
    const regular = emptyRace(),
      drift = emptyRace()
    for (const r of [regular, drift]) {
      r.speed = 200
      r.pos = { x: span * 2, z: span * 5 + radius, angle: 0 }
      r.path = locate(r.pos)
      driveFor(r, 88, { gas: true, turn, drift: r === drift })
    }
    assert.ok(Math.abs(drift.pos.angle) > Math.abs(regular.pos.angle) * 1.6)
    assert.ok(Math.abs(drift.yaw) > 0.44 && !drift.scrape)
    const angle = drift.pos.angle
    driveFor(drift, 150, { gas: true })
    assert.ok((drift.pos.angle - angle) * turn > 0.06)
    assert.ok(Math.abs(drift.pos.angle - (turn * Math.PI) / 2) < 0.015)
    assert.ok(Math.abs(drift.yaw) < 0.001)
    assert.ok((drift.pos.x - 2 * span) * turn > 60 && !drift.scrape)
    assert.equal(drift.path.next, node(2 + turn, 5))
  }
})

test('braking stops before reverse, steering inverts and forward drive needs gas', () => {
  for (const turn of [-1, 1]) {
    const r = emptyRace()
    const brake = { ...neutral, brake: true }
    r.speed = 105
    while (r.speed > 0) r.step(brake, tick)
    const z = r.pos.z
    for (let i = 0; i < 25; i++) r.step(brake, tick)
    assert.equal(r.speed, 0)
    for (let i = 0; i < 75; i++) r.step({ ...brake, turn, nitro: true, drift: true }, tick)
    assert.ok(r.speed < 0 && r.speed >= -42 && r.pos.z > z && r.pos.angle * turn < 0)
    assert.ok(!r.drifting && !r.boosting)
    driveFor(r, 42)
    assert.ok(r.speed < 0)
    driveFor(r, 120)
    assert.equal(r.speed, 0)
    driveFor(r, 42, { gas: true })
    assert.ok(r.speed > 0)
  }
})

test('a centred rear-end hit transfers speed to the vehicle ahead without an arbitrary sideways kick', () => {
  for (const rival of [false, true])
    for (let i = 0; i < 4; i++) {
      const r = new StreetRace(() => 0.5)
      const car = rival ? r.bots[0] : r.cars[0]
      r.cars = rival ? [] : [car]
      r.bots = rival ? [car] : []
      car.target = car.x = lane(i)
      r.pos = pose(r.path, car.x)
      r.speed = 230
      car.path = { ...r.path, left: r.path.left - 4.6 }
      car.pos = pose(car.path, car.x)
      const before = car.speed
      r.step(neutral, tick)
      assert.equal(r.hits, 1)
      assert.ok(r.speed < 190 && r.speed > 0 && Math.abs(r.vx) < 0.2)
      assert.ok(car.speed > before + 60 && car.speed > r.speed)
      driveFor(r, 120)
      assert.ok(!r.crash && r.s > 25 && r.pos.z - car.pos.z > 4.5)
      assert.equal(r.hits, 1)
      assert.equal(r.score, 0)
    }
})
test('missing a gate cannot credit the next one, even on a different route', () => {
  const r = emptyRace()
  r.path = { next: checkpoints[1], dir: 1, left: 0.1, turn: 1 }
  r.pos = pose(r.path, 0)
  r.step(neutral, tick)
  assert.equal(r.gates, 0)
  assert.ok(!r.finished)
})
test('sub-frame crossings fix the player time and place while the rest of the field finishes', () => {
  const r = new StreetRace(() => 0.1)
  r.cars = []
  for (const [i, d] of [r, ...r.bots].entries()) {
    d.gates = checkpoints.length - 1
    d.speed = 220
    const x = lane(i % 4)
    if (d !== r) d.x = x
    d.path = {
      next: checkpoints.at(-1),
      dir: 0,
      left: Math.sqrt(gateRadius ** 2 - x ** 2) + [0.3, 0.1, 0.4, 0.5][i % 4] + 10 * Math.floor(i / 4),
      turn: 0,
    }
    d.pos = pose(d.path, x)
  }
  r.step(neutral, tick)
  assert.equal(r.position, 2)
  assert.ok(r.finished && r.time < tick)
  assert.deepEqual(r.finishers, [r.bots[0], r, r.bots[1], r.bots[2]])
  const first = r.finishers.map((driver) => driver.finish)
  const end = r.time
  assert.equal(r.time + r.finishAge, tick)
  driveFor(r, 120)
  assert.equal(r.finishers.length, 10)
  assert.deepEqual(
    r.finishers.slice(0, first.length).map((driver) => driver.finish),
    first,
  )
  assert.equal(r.position, 2)
  assert.equal(r.time, end)
})

test('civil traffic keeps driving past the last finisher without changing the results', () => {
  const r = new StreetRace(() => 0.5)
  const civil = r.cars[0]
  r.cars = [civil]
  for (const bot of r.bots) bot.finish = 100
  r.time = 120
  r.gates = checkpoints.length - 1
  r.path = { next: checkpoints.at(-1), dir: 0, left: 23, turn: 0 }
  r.pos = pose(r.path, 0)
  r.speed = 210
  civil.path = { ...r.path, left: 13 }
  civil.x = civil.target = lane(3)
  civil.pos = pose(civil.path, civil.x)
  driveFor(r, 120 * 3)
  assert.equal(r.position, 10)
  const { time, hits } = r
  const before = civil.pos.z
  driveFor(r, 120 * 2)
  assert.ok(Math.abs(before - civil.pos.z - (2 * 76) / 3.6) < 1e-6)
  assert.deepEqual([r.time, r.hits, r.position], [time, hits, 10])
})

test('a civilian in the path of the slide yields without moving the player or recording another hit', () => {
  const r = new StreetRace(() => 0.5)
  r.bots = []
  r.cars.length = 1
  r.gates = checkpoints.length - 1
  r.path = { next: checkpoints.at(-1), dir: 0, left: 23, turn: 0 }
  r.pos = pose(r.path, 0)
  r.speed = 225
  const car = r.cars[0]
  car.path = { ...r.path, dir: 2, left: 10 }
  car.x = car.target = lane(2)
  car.pos = pose(car.path, car.x)
  r.step(neutral, tick)
  const time = r.time
  let closest = Infinity
  for (let i = 0; i < 120 * turnDuration; i++) {
    r.step(neutral, tick)
    closest = Math.min(closest, Math.hypot(car.pos.x - r.pos.x, car.pos.z - r.pos.z))
  }
  assert.ok(closest > 1.9 && closest < 5)
  const clear = emptyRace()
  clear.gates = checkpoints.length - 1
  clear.path = { next: checkpoints.at(-1), dir: 0, left: 23, turn: 0 }
  clear.pos = pose(clear.path, 0)
  clear.speed = 225
  driveFor(clear, 120 * 3)
  assert.deepEqual(r.pos, clear.pos)
  assert.deepEqual([r.time, r.hits, r.fuel], [time, 0, 60])
})

test('the finish slide turns across the road, countersteers and stops on all four approaches', () => {
  for (const dir of [0, 1, 2, 3]) {
    const r = emptyRace()
    r.path = { next: checkpoints.at(-1), dir, left: 22.95, turn: 0 }
    r.pos = pose(r.path, dir % 2 ? -1 : 1)
    const start = r.pos
    r.gates = checkpoints.length - 1
    r.speed = 230
    const held = { gas: true, turn: 1, nitro: true }
    driveFor(r, 60, held)
    assert.ok(r.finished && r.drifting && r.braking && !r.boosting)
    assert.ok(Math.abs(Math.sin(r.pos.angle - start.angle)) > 0.95)
    assert.ok(Math.abs(r.wheelAngle) > 0.3)
    assert.ok(r.speed > 100 && r.speed < 230)
    const time = r.time,
      distance = r.s,
      fuel = r.fuel
    driveFor(r, 120 * turnDuration, held)
    assert.ok(Math.cos(r.pos.angle - start.angle) < -0.95)
    assert.ok(Math.hypot(r.pos.x - start.x, r.pos.z - start.z) > 40)
    assert.equal(r.speed, 0)
    assert.ok(!r.drifting && !r.braking)
    const stopped = { ...r.pos }
    driveFor(r, 120, held)
    assert.deepEqual(r.pos, stopped)
    assert.deepEqual([r.time, r.s, r.fuel], [time, distance, fuel])
  }
})

test('reversing through the last gate still produces one half turn and a single result', () => {
  const r = emptyRace()
  r.path = { next: checkpoints.at(-1), dir: 0, left: 23.02, turn: 0 }
  r.pos = pose(r.path, 0)
  r.pos.angle = Math.PI
  r.gates = checkpoints.length - 1
  r.speed = -35
  driveFor(r, 120 * 3, { brake: true })
  assert.equal(r.finishers.length, 1)
  assert.ok(Math.cos(r.pos.angle) > 0.95)
  assert.equal(r.speed, 0)
})
test('a driver can recover from a missed turn and finish using the regular controls', () => {
  const r = new StreetRace(() => 0.36)
  const drive = testDriver('desvio')
  let missed = false
  for (let t = 0; t < 120 * 210 && !r.finished; t++) {
    if (r.path.dir === 0 && r.path.next === node(2, 4)) missed = true
    r.step(drive(r), tick)
    assert.ok(!r.crash)
  }
  assert.ok(missed && r.finished && r.hits > 0)
  assert.ok(r.time > 120 && r.time < 180)
  assert.equal(r.gates, checkpoints.length)
  assert.equal(r.bots.length, 9)
  assert.ok(r.bots.every((b) => b.gates >= checkpoints.length - 1))
  assert.equal(r.position, 1 + r.bots.filter((b) => b.finish <= r.time).length)
})

test('recover from a head-on barrier by reversing and turning after all rivals finish', () => {
  const r = new StreetRace(() => 0.5)
  r.cars = []
  // Get clear of the pack so the impact is square to the end barrier.
  driveFor(r, 240, { gas: true, nitro: true })
  for (let i = 0; i < 120 * 250 && !r.bots.every((b) => b.finish !== undefined); i++)
    r.step({ ...neutral, gas: true }, tick)
  assert.ok(!r.finished && r.bots.every((b) => b.finish !== undefined))
  assert.equal(r.position, 10)
  assert.equal(r.speed, 0)
  assert.equal(r.pos.z, -radius + 2.5)
  for (let i = 0; i < 600 && r.pos.angle < Math.PI / 2 - 0.006; i++)
    r.step({ ...neutral, brake: true, turn: r.pos.z < -9 ? 0 : -1 }, tick)
  assert.ok(r.speed < 0 && r.pos.z > -7)
  const drive = testDriver()
  for (let i = 0; i < 120 * 240 && !r.finished; i++) r.step(drive(r), tick)
  assert.ok(r.finished && !r.crash)
  assert.equal(r.position, 10)
  assert.ok(r.time > Math.max(...r.bots.map((b) => b.finish)))
})

test('a collision while backing up cannot shift the car into forward gear', () => {
  const r = new StreetRace(() => 0.25)
  r.bots = []
  const brake = { ...neutral, brake: true }
  for (let i = 0; i < 150; i++) r.step(brake, tick)
  assert.ok(r.speed < 0)
  const car = r.cars[0]
  r.cars = [car]
  car.x = lane(2)
  car.path = { ...r.path, left: r.path.left + 4.6 }
  const speed = r.speed
  r.step(brake, tick)
  assert.equal(r.hits, 1)
  assert.ok(!r.crash && r.speed < 0 && r.speed > speed)
})

test('reversing behind another vehicle never charges nitro from slipstream', () => {
  const r = new StreetRace(() => 0.5)
  r.bots = []
  const brake = { ...neutral, brake: true }
  for (let i = 0; i < 150; i++) r.step(brake, tick)
  const car = r.cars[0]
  r.cars = [car]
  car.x = lane(2)
  car.path = { ...r.path, left: r.path.left - 10 }
  const fuel = r.fuel
  r.step(brake, tick)
  assert.ok(r.speed < 0 && !r.slip)
  assert.equal(r.fuel, fuel)
})

test('countersteering catches a powered slide faster than centring the wheel in every garage car', () => {
  const angles = {}
  for (const model of Object.keys(chassis)) {
    const release = emptyRace(),
      counter = emptyRace()
    for (const r of [release, counter]) {
      r.model = model
      r.speed = 200
      r.pos = { x: 2 * span, z: 5 * span + radius, angle: 0 }
      r.path = locate(r.pos)
      driveFor(r, 72, { gas: true, drift: true, turn: 1 })
      assert.ok(r.slideAngle > 0.4 && r.wheelAngle > 0)
    }
    angles[model] = counter.slideAngle
    driveFor(release, 15, { gas: true })
    driveFor(counter, 15, { gas: true, turn: -1 })
    assert.ok(release.slideAngle > 0.14 && release.yawRate > 0)
    assert.ok(counter.slideAngle > 0 && counter.slideAngle < 0.07 && counter.yawRate < 0)
    assert.ok(counter.pos.angle < release.pos.angle && !counter.scrape)
  }
  assert.ok(angles.palio > angles.fluence && angles.fluence > angles.golf)
})

test('steering grows progressively, and reversing direction crosses centre without a snap', () => {
  const angles = []
  for (const turn of [0.25, 0.5, 0.75, 1]) {
    const r = emptyRace()
    r.speed = 165
    driveFor(r, 36, { gas: true, turn })
    angles.push(r.pos.angle)
    const before = r.steering
    driveFor(r, 1, { gas: true, turn: -turn })
    assert.ok(r.yawRate > 0 && r.steering > 0 && r.steering < before)
    driveFor(r, 18, { gas: true, turn: -turn })
    assert.ok(r.yawRate < 0 && r.steering < 0)
  }
  for (let i = 1; i < angles.length; i++) assert.ok(angles[i] > angles[i - 1] * 1.3)
})

test('a rival turns, parks and holds the original time even before the player finishes', () => {
  const r = new StreetRace(() => 0.5)
  r.cars = []
  const bot = r.bots[0]
  r.bots = [bot]
  bot.gates = checkpoints.length - 1
  bot.speed = 210
  bot.target = bot.x = lane(2)
  bot.path = { next: checkpoints.at(-1), dir: 0, left: gateRadius + 0.1, turn: 0 }
  bot.pos = pose(bot.path, bot.x)
  r.step(neutral, tick)
  const { finish, pos } = bot
  assert.ok(finish > 0 && finish < tick)
  driveFor(r, 60)
  assert.ok(Math.abs(Math.sin(bot.pos.angle - pos.angle)) > 0.95)
  assert.ok(pos.z - bot.pos.z > 15 && bot.speed > 0 && bot.speed < 210)
  driveFor(r, 120 * turnDuration)
  assert.equal(bot.speed, 0)
  assert.ok(Math.cos(bot.pos.angle - pos.angle) < -0.95)
  const parked = { ...bot.pos }
  const wheels = bot.wheelDistance
  driveFor(r, 120 * 5)
  assert.deepEqual(bot.pos, parked)
  assert.equal(bot.wheelDistance, wheels)
  assert.equal(bot.finish, finish)
  assert.ok(!r.finished && r.position === 2)
})

test('a late rival completes its slide after the scoreboard already shows all ten times', () => {
  const r = new StreetRace(() => 0.5)
  r.cars = []
  for (const [i, driver] of [r, ...r.bots].entries()) {
    const x = lane(i % 4)
    if (driver !== r) driver.target = driver.x = x
    driver.path = { next: checkpoints.at(-1), dir: i % 2, left: 25 + 36 * i, turn: 0 }
    driver.pos = pose(driver.path, x)
    driver.speed = 220
    driver.gates = checkpoints.length - 1
  }
  for (let i = 0; i < 1200 && r.finishers.length < 10; i++) r.step(neutral, tick)
  assert.equal(r.finishers.length, 10)
  assert.ok(r.finishAge > turnDuration)
  const last = r.finishers.at(-1)
  const times = r.finishers.map((d) => d.finish)
  driveFor(r, 60)
  assert.ok(last.speed > 0)
  driveFor(r, 120 * 3)
  const parked = r.finishers.map((d) => ({ ...d.pos }))
  assert.ok(r.finishers.every((d) => d.speed === 0))
  driveFor(r, 120 * 3)
  assert.deepEqual(
    r.finishers.map((d) => d.pos),
    parked,
  )
  assert.ok(r.settled)
  assert.deepEqual(
    r.finishers.map((d) => d.finish),
    times,
  )
})

test('a free slide carries the entry speed and direction through the gate', () => {
  function run(speed, angle) {
    const r = emptyRace()
    r.gates = checkpoints.length - 1
    r.path = { next: checkpoints.at(-1), dir: 0, left: 22.98, turn: 0 }
    r.pos = { ...pose(r.path, 0), angle }
    r.speed = speed
    driveFor(r, 360)
    assert.ok(r.settled)
    return r.pos
  }
  const slow = run(120, 0)
  const fast = run(230, 0)
  const angled = run(230, 0.15)
  assert.ok(slow.z - fast.z > 10)
  assert.ok(angled.x - fast.x > 4)
  assert.ok(angled.angle - fast.angle > 0.1)
})

test('two rivals crossing side by side deflect each other instead of returning to a path', () => {
  function run(count) {
    const r = new StreetRace(() => 0.5)
    r.cars = []
    r.bots.length = count
    for (const [i, b] of r.bots.entries()) {
      b.path = { next: checkpoints.at(-1), dir: 0, left: 22.95, turn: 0 }
      b.x = b.target = lane(i + 1)
      b.pos = pose(b.path, b.x)
      b.speed = 213
      b.gates = checkpoints.length - 1
    }
    driveFor(r, 120 * 4)
    assert.ok(r.bots.every((b) => b.turn.stopped))
    return r.bots[0]
  }
  const alone = run(1),
    together = run(2)
  assert.equal(alone.finish, together.finish)
  assert.ok(alone.pos.x - together.pos.x > 2)
  assert.ok(Math.abs(alone.pos.angle - together.pos.angle) > 0.3)
})

test('an incoming rival can shove a stopped player without changing the result', () => {
  const r = new StreetRace(() => 0.5)
  r.cars = []
  r.bots.length = 1
  const bot = r.bots[0]
  r.path = { next: checkpoints.at(-1), dir: 0, left: 23, turn: 0 }
  r.pos = pose(r.path, 0)
  r.speed = 142
  bot.path = { ...r.path, left: 285 }
  bot.target = bot.x = 0
  bot.pos = pose(bot.path, bot.x)
  bot.speed = 200
  bot.gates = r.gates = checkpoints.length - 1
  driveFor(r, 120 * 3)
  const before = { ...r.pos }
  const result = [r.time, r.position, r.hits, r.fuel]
  assert.ok(r.turn.stopped && !bot.turn)
  for (let i = 0; i < 120 * 4 && !r.impact; i++) r.step(neutral, tick)
  assert.ok(r.impact && r.speed > 10 && bot.turn)
  const time = bot.finish
  driveFor(r, 120 * 4)
  assert.ok(r.settled)
  assert.ok(Math.hypot(r.pos.x - before.x, r.pos.z - before.z) > 1)
  assert.equal(bot.finish, time)
  assert.deepEqual([r.time, r.position, r.hits, r.fuel], result)
})
