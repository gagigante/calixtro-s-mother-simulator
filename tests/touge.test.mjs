import test from 'node:test'
import assert from 'node:assert/strict'
import { DragRace, civilianX, cruising, fullBoost, gears, pace } from '../src/drag.ts'
import { pilot } from '../src/drag-pilot.ts'
import {
  approachSpeed,
  brink,
  cornerSpeed,
  curvature,
  deck,
  drift,
  maps,
  push,
  spot,
} from '../src/maps.ts'
import { lane, neutral } from '../src/simulation.ts'

const map = maps.find((m) => m.touge)
const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647
const gas = { ...neutral, gas: true }
// An empty road with only the player on it.
function solo(state = {}) {
  const r = new DragRace(map, seeded(5))
  r.obstacles.length = r.bots.length = 0
  r.racers.length = 1
  r.rpm = 6300
  r.step(gas, 1 / 120)
  r.events.length = 0
  return Object.assign(r, state)
}
function run(r, seconds, input = {}) {
  for (let i = 0; i < Math.round(seconds * 120); i++) r.step({ ...gas, ...input }, 1 / 120)
}
const at = (speed) => ({ speed, gear: gears.findIndex((g) => g > speed * 1.02), pressure: fullBoost })
const placed = (o) => ({ id: 99, hit: new Map(), aside: 0, model: 0, color: 0, ...o })
const deadly = (o) => o.kind === 'car' || o.kind === 'broken'

test('the road is mostly bends, with a square one and two hairpins, and never meets itself', () => {
  const turns = map.bends.map((b) => Math.abs(b[2]))
  assert.equal(turns.filter((t) => t === 90).length, 1)
  assert.equal(turns.filter((t) => t === 120).length, 2)
  assert.ok(turns.length >= 15)
  let straight = 0
  const points = []
  for (let s = 0; s < map.length; s += 10) {
    if (Math.abs(curvature(map, s)) < 1 / 900) straight += 10
    const { x, z } = spot(map, s)
    points.push([x, z])
  }
  assert.ok(straight / map.length < 0.25, String(straight / map.length))
  // Stretches more than 300 m apart along the road stay well apart on the ground.
  points.forEach(([x, z], i) => {
    for (let j = i + 30; j < points.length; j++)
      assert.ok(Math.hypot(points[j][0] - x, points[j][1] - z) > 150, i * 10 + ' and ' + j * 10)
  })
  // It drops towards the reservoir without ever getting steeper than a real road.
  assert.ok(deck(map, 0) - deck(map, map.length) > 50 && deck(map, map.end) > 5)
  for (let s = 0; s < map.end; s += 5) assert.ok(Math.abs(deck(map, s + 5) - deck(map, s)) / 5 < 0.08)
})

// Go round a bend at a steady speed. A tapping driver steers towards the inside while the car slides.
function take(bend, speed, { lane: from = 2, tapping = false } = {}) {
  const r = solo({ s: bend[0] - 20, ...at(speed), lane: from, x: lane(from) })
  let next = 0
  while (!r.out && r.s < bend[0] + bend[1] + 30) {
    if (tapping && r.skid > 0.25 && r.time > next) {
      r.tap(bend[2] < 0 ? 'left' : 'right')
      next = r.time + 0.3
    }
    r.step({ ...neutral, gas: r.speed < speed + 3 }, 1 / 120)
  }
  return r
}
const outwards = (bend, r) => (lane(2) - r.x) * Math.sign(bend[2])

test('the faster the car and the tighter the bend, the further it runs wide', () => {
  for (const bend of map.bends) {
    let before = 0
    for (let speed = 120; speed <= 260; speed += 20) {
      const r = take(bend, speed)
      if (r.out) {
        assert.equal(r.out, 'ravine')
        before = 99
        continue
      }
      // Once a speed ends in the ravine, no higher one gets through.
      const wide = outwards(bend, r)
      assert.ok(wide >= before - 0.3, bend.join(' ') + ' at ' + speed)
      before = wide
    }
  }
  const by = (degrees) => map.bends.filter((b) => Math.abs(b[2]) === degrees)
  // Gentle bends can be taken flat out, and ordinary ones cost a lane or two at full speed.
  for (const bend of [...by(30), ...by(35)]) assert.equal(take(bend, 240).lane, 2)
  for (const bend of [...by(60), ...by(65)]) {
    assert.equal(take(bend, 180).lane, 2)
    assert.notEqual(take(bend, 220).lane, 2)
  }
  // Only the hairpins ask for the brake.
  for (const bend of by(120)) {
    assert.equal(take(bend, 140).lane, 2)
    assert.equal(take(bend, 200).out, 'ravine')
    assert.equal(take(bend, 250, { tapping: true }).out, 'ravine')
  }
})

test('steering towards the inside holds the lane without throwing the car into the next one', () => {
  for (const bend of map.bends) {
    const speed = Math.min(230, cornerSpeed(map, bend) * 1.3)
    const r = take(bend, speed, { tapping: true })
    assert.equal(r.out, undefined, bend.join(' '))
    assert.ok(Math.abs(outwards(bend, r)) < 4.2, bend.join(' ') + ': ' + outwards(bend, r))
  }
  // Right after losing a lane, one tap goes back to it.
  for (const delay of [0, 0.1, 0.25, 0.5]) {
    const bend = map.bends.find((b) => b[2] === 75)
    const r = solo({ s: bend[0], ...at(215) })
    while (r.lane === 2) run(r, 1 / 120)
    run(r, delay)
    r.tap('right')
    assert.equal(r.lane, 2, String(delay))
    run(r, 1.5)
    assert.ok(r.lane === 2 && Math.abs(r.x - lane(2)) < 1, delay + ': ' + r.x)
  }
  // A tap that comes late, with the car already settling, still counts as holding the lane.
  const [from, length] = map.bends.find((b) => b[2] === 90)
  const r = solo({ s: from, ...at(205) })
  while (r.slid(r) < 0.8) run(r, 1 / 120)
  r.tap('right')
  run(r, 0.3)
  r.tap('right')
  assert.equal(r.lane, 2)
  while (r.s < from + length + 90) run(r, 1 / 120, { gas: false })
  // With the bend behind, the same tap changes lanes as usual.
  r.tap('right')
  assert.equal(r.lane, 3)
})

test('braking brings a sliding car back, and the fall ends the race down the slope', () => {
  const [from] = map.bends.find((b) => b[2] === -120)
  const enter = () => solo({ s: from, ...at(200) })
  const saved = enter()
  while (saved.skid < 0.5) run(saved, 1 / 120)
  assert.ok(Math.abs(saved.slideAngle) > 0.16)
  run(saved, 0.3)
  run(saved, 1.4, { gas: false, brake: true })
  assert.equal(saved.out, undefined)

  const lost = enter()
  while (!lost.out) run(lost, 1 / 120)
  assert.equal(lost.outcome, 'ravine')
  assert.ok(lost.airborne && Math.abs(lost.x) > brink && lost.events.includes('ravine'))
  const top = lost.y
  while (!lost.over) run(lost, 0.05)
  assert.ok(lost.y < top - 6, String(top - lost.y))
  // Nothing brings it back, and the results still have every time.
  run(lost, 1)
  assert.equal(lost.finish, undefined)
  assert.equal(lost.standings.length, 1)
})

test('the pace the rivals plan for leaves room to brake, and other maps have none of this', () => {
  for (const start of [120, 560, 1000, 1400, 1960]) {
    const r = solo({ s: start, ...at(Math.min(320, approachSpeed(map, start))) })
    while (r.s < start + 330) {
      const slow = r.speed > approachSpeed(map, r.s) - 2
      if (r.slid(r) > 0.6 && r.time > r.pull) r.tap(curvature(map, r.s) < 0 ? 'left' : 'right')
      r.step({ ...neutral, gas: !slow, brake: slow }, 1 / 120)
      assert.ok(r.speed < approachSpeed(map, r.s) * 1.03, r.s.toFixed(0) + ' m at ' + r.speed.toFixed(0))
    }
    assert.equal(r.out, undefined)
  }
  assert.equal(approachSpeed(maps[0], 500), Infinity)
  assert.equal(push(maps[0], 500, 300), 0)
})

test('the forecast in the notice matches where the car ends up', () => {
  for (const bend of map.bends)
    for (const speed of [160, 200, 240]) {
      const wide = drift(map, bend, bend[0], speed)
      const r = take(bend, speed)
      if (wide < 1) assert.equal(r.lane, 2, bend.join(' ') + ' at ' + speed)
      if (wide > 13) assert.equal(r.out, 'ravine', bend.join(' ') + ' at ' + speed)
    }
})

test('oncoming and broken-down cars end the race, and a branch only costs speed', () => {
  const crash = (o, state) => {
    const r = solo({ s: 460, speed: 120, gear: 2, ...state })
    r.obstacles.push(placed(o))
    run(r, 2)
    return r
  }
  const head = crash(
    { kind: 'car', oncoming: true, s: 540, meet: 540, due: 0.9, x: lane(1) },
    { lane: 1, x: lane(1) },
  )
  assert.equal(head.out, 'crash')
  assert.ok(head.speed < 60)
  assert.equal(crash({ kind: 'broken', s: 520, lane: 3 }, { lane: 3, x: lane(3) }).out, 'crash')
  // The same cars leave the driver's own lane alone.
  assert.equal(crash({ kind: 'broken', s: 520, lane: 3 }).out, undefined)

  const r = solo({ s: 460, speed: 120, gear: 2 })
  r.obstacles.push(placed({ kind: 'branch', s: 480, lane: 2 }))
  let before
  while (!r.events.includes('branch')) {
    before = r.speed
    run(r, 1 / 120)
  }
  assert.ok(Math.abs(r.speed / before - 0.75) < 0.01, String(r.speed / before))
  run(r, 1)
  assert.equal(r.events.filter((e) => e === 'branch').length, 1)
  assert.equal(r.outcome, undefined)
})

test('oncoming cars run towards the grid and the warning allows for the closing speed', () => {
  const car = placed({ kind: 'car', oncoming: true, s: 900, meet: 900, due: 0, x: lane(1) })
  assert.equal(pace(car), -cruising)
  const r = solo({ s: 460, speed: 180, gear: 4 })
  r.obstacles.push(car)
  run(r, 0.5)
  const before = car.s
  run(r, 0.5)
  assert.ok(before - car.s > 10 && before - car.s < 15)
  // At a combined 270 km/h it counts as near from far more than its own 2.8 s away.
  car.s = r.s + 190
  assert.deepEqual(r.hazards(), [0, 2, 0, 0])
  car.oncoming = false
  assert.deepEqual(r.hazards(), [0, 0, 0, 0])
})

test('traffic behind a braking driver keeps its distance', () => {
  const r = solo({ s: 460, speed: 70, gear: 1 })
  const behind = placed({ kind: 'car', oncoming: false, s: 448, meet: 448, due: r.time, x: lane(2) })
  r.obstacles.push(behind)
  for (let i = 0; i < 8; i++) run(r, 0.5, { gas: r.speed < 45 })
  assert.equal(r.outcome, undefined)
  assert.ok(r.s - behind.s > 4.7, String(r.s - behind.s))
})

test('a stopped driver can steer around whatever is ahead, even next to a wreck', () => {
  const r = solo({ s: 460, speed: 0, lane: 3, x: lane(3) })
  r.obstacles.push(placed({ kind: 'broken', s: 467, lane: 3 }))
  r.tap('left')
  run(r, 1.6, { gas: false })
  assert.ok(Math.abs(r.x - lane(2)) < 1.2, String(r.x))

  // A pile-up beside and a broken-down car ahead still leave a way out.
  const boxed = solo({ s: 460, speed: 0, lane: 3, x: lane(3) })
  boxed.obstacles.push(
    placed({ kind: 'broken', s: 466, lane: 3 }),
    placed({
      kind: 'car',
      oncoming: false,
      s: 457,
      x: lane(2),
      meet: 457,
      due: 0,
      struck: 0,
      shoved: 0,
    }),
  )
  boxed.tap('left')
  run(boxed, 2, { gas: false })
  run(boxed, 2)
  assert.equal(boxed.outcome, undefined)
  assert.ok(boxed.s > 470 && boxed.lane === 2, String(boxed.s))

  const full = new DragRace(map, seeded(5))
  full.obstacles.length = 0
  run(full, 0.1)
  const [wreck, ...others] = full.bots
  others.forEach((b, i) => (b.s = 900 + i * 50))
  Object.assign(wreck, { s: 460, x: lane(2), lane: 2, speed: 0, out: 'crash', ended: 0 })
  Object.assign(full, { s: 460, x: lane(3), lane: 3, speed: 0 })
  full.tap('left')
  assert.equal(full.lane, 2)
})

test('the draw keeps a way through: one shoulder free, few holes and nobody stranded in a blind bend', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const { obstacles } = new DragRace(map, seeded(seed * 991))
    const of = (kind) => obstacles.filter((o) => o.kind === kind)
    const [cars, broken, holes] = [of('car'), of('broken'), of('hole')]
    assert.equal(of('lorry').length, 0)
    assert.ok(cars.some((c) => c.oncoming) && cars.some((c) => !c.oncoming))
    for (const c of cars) assert.equal(civilianX(c, 0), lane(c.oncoming ? 1 : 2))
    assert.ok(broken.length >= 4, seed + ': ' + broken.length)
    assert.ok(of('branch').length >= 6)
    // Far fewer than on the motorway, where a race draws about twenty.
    assert.ok(holes.filter((o) => o.lane === 1 || o.lane === 2).length <= 2)
    broken.forEach((o, i) => {
      assert.ok(o.lane === 0 || o.lane === 3)
      for (const other of broken.slice(i + 1)) assert.ok(Math.abs(other.s - o.s) >= 200)
      // Nor on the side where a fast car runs wide.
      for (const [from, length, turn] of map.bends)
        if (o.s > from && o.s < from + length) assert.equal(o.lane, turn < 0 ? 0 : 3)
      for (const bend of map.bends)
        if (cornerSpeed(map, bend) < 162) assert.ok(o.s < bend[0] || o.s > bend[0] + bend[1] + 60)
    })
    for (const o of obstacles) assert.ok(o.s > 180 && o.s < map.length - 150)
    // Nothing that costs speed hides right in front of something that ends the race.
    for (const o of of('branch')) for (const b of broken) assert.ok(Math.abs(o.s - b.s) >= 45)
  }
})

// Same buttons as the player, pressed by a driver of the given skill, some seconds after deciding.
function play(seed, skill, reaction = 0) {
  const r = new DragRace(map, seeded(seed * 7919 + 13))
  const dice = seeded(seed * 104729 + 7)
  const p = { skill, noticed: new Map(), think: 0, shiftAt: 0, gear: -1, launch: () => 0 }
  r.rpm = skill > 0.9 ? 6350 : skill > 0.6 ? 5400 : 3000
  const press = r.command.bind(r)
  let pending
  if (reaction)
    r.command = (who, action) => {
      if (who !== r) press(who, action)
      else pending ??= { action, at: r.time + reaction }
    }
  while (!r.over && r.time < 150) {
    if (pending && r.time >= pending.at) {
      press(r, pending.action)
      pending = undefined
    }
    r.step({ ...neutral, ...pilot(r, r, p, dice) }, 1 / 120)
  }
  return r
}
test('a careful driver who takes 250 ms to react nearly always gets home, in little over a minute', () => {
  const lost = []
  const times = []
  for (let seed = 1; seed <= 120; seed++) {
    const r = play(seed, 1, 0.25)
    if (r.finish) times.push(r.finish)
    else lost.push(seed + ' ' + r.outcome)
  }
  assert.ok(lost.length <= 2, lost.join(', '))
  const mean = times.reduce((a, b) => a + b, 0) / times.length
  assert.ok(mean > 62 && mean < 72, String(mean))
})

test('rivals brake for the bends, light their lamps and lose to a clean drive', () => {
  const races = 50
  let braked = 0
  const watch = new DragRace(map, seeded(77))
  for (let i = 0; i < 120 * 30; i++) {
    watch.step(neutral, 1 / 120)
    braked += watch.bots.filter((b) => b.speedLimit < b.speed).length
  }
  assert.ok(braked > 120, String(braked))
  const wins = [0.97, 0.75, 0.35].map((skill) => {
    let won = 0
    for (let seed = 1; seed <= races; seed++) {
      const r = play(seed, skill)
      r.settle()
      for (const b of r.bots) assert.ok(b.out || b.finish > 0)
      if (r.finish && r.position === 1) won++
    }
    return won / races
  })
  assert.ok(wins[0] > 0.65 && wins[1] > 0.25 && wins[1] < 0.65 && wins[2] < 0.25, wins.join(' '))
})
