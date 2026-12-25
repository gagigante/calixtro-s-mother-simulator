import test from 'node:test'
import assert from 'node:assert/strict'
import { chassis, collision, trafficShapes } from '../src/contact.ts'
import { pose, span } from '../src/course.ts'
import { neutral, Race } from '../src/simulation.ts'
import { StreetRace } from '../src/street.ts'

const tick = 1 / 120
const gas = { ...neutral, gas: true }
function body(x, z, speed, angle = 0) {
  return {
    pos: { x, z, angle },
    shape: chassis.fluence,
    course: angle,
    forward: speed / 3.6,
    right: 0,
    spin: 0,
  }
}
function near(a, b) {
  assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`)
}

test('a side rub preserves forward momentum, even under boost, and never attracts separating cars', () => {
  const a = body(0, 0, 306)
  const b = body(1.8, 0, 76)
  a.right = 2
  const { first, second, closing, depth } = collision(a, b, tick)
  near(closing, 2)
  near(depth, 0.02)
  assert.ok(first.right < -1 && second.right > 1)
  assert.ok(first.forward < 0 && first.forward > -0.25)
  near(first.forward, -second.forward)
  a.right = -2
  const apart = collision(a, b, tick)
  near(apart.first.forward, 0)
  near(apart.first.right, 0)
  assert.ok(apart.first.dx < 0 && apart.second.dx > 0)
})

test('the long side of a turned car is hittable and opposite ends rotate in opposite directions', () => {
  const front = body(0, -3.1, 0, Math.PI / 2)
  const rear = body(0, -3.1, 0, Math.PI / 2)
  const a = collision(body(1.35, 0, 180), front, tick)
  const b = collision(body(-1.35, 0, 180), rear, tick)
  assert.ok(a.second.twist < -5 && b.second.twist > 5)
  near(a.second.twist, -b.second.twist)
  near(a.first.forward, b.first.forward)
  assert.ok(!collision(body(0, 0, 180), body(0, -3.5, 0, Math.PI / 2), tick))
  assert.ok(!collision(body(0, 0, 180), body(1.79, -4.56, 0), tick))
})

test('impulses respect mass, approach speed and exchanging the two participants', () => {
  const a = body(0, 0, 200)
  const b = body(0, -4.48, 76)
  const light = collision(a, { ...b, shape: trafficShapes[2] }, tick)
  b.shape = trafficShapes[1]
  const heavy = collision(a, b, tick)
  const exchanged = collision(b, a, tick)
  assert.ok(heavy.first.forward < light.first.forward)
  assert.ok(heavy.second.forward < light.second.forward)
  near(heavy.first.forward, exchanged.second.forward)
  near(heavy.first.forward * a.shape.mass, -heavy.second.forward * b.shape.mass)
  near(heavy.first.dx, 0)
  near(heavy.first.twist, 0)
  assert.ok(collision(body(0, 0, 90), b, tick).impact.strength < heavy.impact.strength * 0.15)
})

function roadHit(offset, opposite = false, speed = 200) {
  const r = new StreetRace(() => 0.5)
  const car = r.cars[0]
  r.bots = []
  r.cars = [car]
  r.speed = speed
  car.x = car.target = (r.pos.x - 2 * span + offset) * (opposite ? -1 : 1)
  car.path = opposite
    ? { ...r.path, next: r.path.next + 7, dir: 2, left: span - r.path.left + 5.5 }
    : { ...r.path, left: r.path.left - 5.5 }
  car.pos = pose(car.path, car.x)
  for (let i = 0; i < 120 && !r.hits; i++) r.step(neutral, tick)
  assert.equal(r.hits, 1)
  assert.ok(!r.crash && !r.finished && r.cars[0] === car)
  return r
}
test('head-on, rear-end and clipped bumper impacts at the same speed have different outcomes', () => {
  const head = roadHit(0, true),
    rear = roadHit(0),
    clip = roadHit(1.8)
  assert.ok(head.speed < 40 && rear.speed > 100 && clip.speed > rear.speed + 35)
  assert.ok(head.impact.strength > rear.impact.strength && rear.impact.strength > clip.impact.strength)
  assert.ok(head.cars[0].speed < 0 && rear.cars[0].speed > 120)
  assert.ok(clip.vx < 0 && clip.cars[0].vx > 0)
  const mirror = roadHit(-1.8)
  near(clip.vx, -mirror.vx)
  near(clip.spin, -mirror.spin)
  near(clip.impact.side, -mirror.impact.side)
  assert.ok(clip.impact.side > 0.75 && clip.impact.ahead > 2)
})
test('after a head-on the other driver clears the lane and neither vehicle teleports or vanishes', () => {
  for (const offset of [0, -0.3, 0.3]) {
    const r = roadHit(offset, true)
    const other = r.cars[0]
    for (let i = 0; i < 360; i++) {
      const before = { ...other.pos }
      r.step(gas, tick)
      assert.equal(r.cars[0], other)
      assert.ok(Math.hypot(other.pos.x - before.x, other.pos.z - before.z) < 0.75)
      assert.ok(Math.hypot(other.pos.x - r.pos.x, other.pos.z - r.pos.z) > 1.8)
    }
    assert.ok(!r.crash && r.speed > 50 && other.pos.z > r.pos.z + 12)
    assert.equal(r.hits, 1)
  }
})
test('a contact does not give immunity to a second car and sustained pressure counts once per car', () => {
  const r = new StreetRace(() => 0.5)
  r.bots = []
  r.cars.length = 2
  for (const [i, c] of r.cars.entries()) {
    c.x = c.target = r.pos.x - 2 * span + (i ? 1 : -1) * 1.89
    c.path = { ...r.path }
    c.pos = pose(c.path, c.x)
  }
  r.speed = 76
  r.step(neutral, tick)
  assert.equal(r.hits, 2)
  for (let i = 0; i < 100; i++) r.step(neutral, tick)
  assert.equal(r.hits, 2)
  assert.ok(r.cars[1].pos.x - r.cars[0].pos.x > 3.8)
})
test('a shunt propagates to a second civilian across traffic cells', () => {
  const r = new StreetRace(() => 0.5)
  r.bots = []
  r.cars.length = 2
  const [rear, front] = r.cars
  r.speed = 230
  for (const [i, c] of r.cars.entries()) {
    c.x = c.target = r.pos.x - 2 * span
    c.path = { ...r.path, left: r.path.left - 5 - i * 5 }
    c.pos = pose(c.path, c.x)
  }
  for (let i = 0; i < 8; i++) r.step(neutral, tick)
  assert.equal(r.hits, 1)
  assert.ok(front.speed > 90 && rear.speed > 76)
  assert.ok(front.pos.z < rear.pos.z - 4.5)
})
test('a glancing contact is still fatal in endless, including on the smallest chassis', () => {
  for (const model of Object.keys(chassis)) {
    const r = new Race(() => 0.5)
    r.model = model
    const other = r.traffic[0]
    other.x = r.x + 1.78
    other.s = r.s + 6
    for (let i = 0; i < 60 && !r.crash; i++) r.step(neutral, tick)
    assert.ok(r.crash && r.impact.side > 0.65)
    const end = [r.s, r.score, r.time, other.s]
    r.step(gas, tick)
    assert.deepEqual([r.s, r.score, r.time, other.s], end)
    assert.equal(r.traffic[0], other)
  }
})
