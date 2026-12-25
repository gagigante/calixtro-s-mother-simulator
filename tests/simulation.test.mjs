import test from 'node:test'
import assert from 'node:assert/strict'
import { Race, neutral, lane, district, sectorLength } from '../src/simulation.ts'

function run(race, seconds, input = {}) {
  for (let i = 0; i < Math.round(seconds * 120); i++) race.step({ ...neutral, ...input }, 1 / 120)
}
function obstacle(race, offset = 0, z = 8) {
  return {
    ...race.traffic[0],
    id: -1,
    s: race.s + z,
    x: race.x + offset,
    passed: false,
    nearest: Infinity,
    speed: 58,
  }
}
test('idle player must evade the first obstacle, a crash freezes the simulation', () => {
  const r = new Race(() => 0.25)
  run(r, 4)
  assert.equal(r.crash, true)
  const end = r.s
  run(r, 4, { turn: 1 })
  assert.equal(r.s, end)
})
test('steering left avoids the opening car and coasting builds slipstream', () => {
  const r = new Race(() => 0.5)
  run(r, 2.45)
  assert.ok(r.slip && r.fuel > 60)
  run(r, 0.4, { turn: -1 })
  run(r, 0.8)
  assert.equal(r.crash, false)
  assert.equal(r.passed, 1)
  assert.ok(Math.abs(r.x - lane(1)) < 0.3)
})
test('drifting recovers fuel, nitro spends it, braking cancels boost', () => {
  const r = new Race()
  r.traffic = []
  run(r, 0.5, { turn: -1, drift: true })
  assert.ok(r.drifting && r.fuel > 60)
  run(r, 1, { nitro: true })
  assert.ok(r.speed > 240 && r.fuel < 50)
  run(r, 1, { brake: true, nitro: true })
  assert.ok(!r.boosting && r.speed < 112)
})
test('releasing drift smoothly realigns the car with or without steering', () => {
  for (const turn of [-1, 0, 1]) {
    const r = new Race()
    const direction = turn || 1
    r.x = 0
    run(r, 0.35, { turn: direction, drift: true })
    const initial = Math.abs(r.yaw)
    assert.ok(initial > 0.3)
    run(r, 1 / 60, { turn })
    const first = Math.abs(r.yaw)
    assert.equal(r.drifting, false)
    assert.ok(first > initial * 0.8 && first < initial)
    run(r, 0.12, { turn })
    const midway = Math.abs(r.yaw)
    assert.ok(midway < first && midway > 0.05)
    run(r, 0.26, { turn })
    assert.ok(Math.abs(r.yaw) < midway)
    assert.ok(Math.abs(r.slideAngle) < 0.01)
    if (turn) assert.ok(r.yaw * turn < -0.15 && r.yaw * turn > -0.25)
    else assert.ok(Math.abs(r.yaw) < 0.015)
  }
})
test('near passes count once, chain up to 8x and then expire', () => {
  const r = new Race()
  for (let i = 0; i < 10; i++) {
    r.traffic = [obstacle(r, 2.3)]
    run(r, 0.8)
  }
  assert.equal(r.close, 10)
  assert.equal(r.combo, 8)
  assert.equal(r.wins, 1)
  run(r, 5)
  assert.equal(r.combo, 1)
})
test('repeated sectors, tunnel and bridge bonuses are awarded once', () => {
  const r = new Race()
  r.s = sectorLength * 2
  r.traffic = []
  r.fuel = 100
  r.next = sectorLength * 4
  run(r, 3.4, { nitro: true })
  assert.equal(r.wins, 1)
  r.s = sectorLength * 3
  r.traffic = []
  r.fuel = 100
  run(r, 1.3, { nitro: true })
  assert.equal(r.wins, 2)
  assert.equal(district(sectorLength * 4), 0)
})
test('seeded drive traverses multiple cycles with bounded traffic and no unavoidable rows', () => {
  let seed = 888
  const r = new Race(() => (seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 120 * 200 && !r.crash; i++) {
    const upcoming = r.traffic.filter((c) => c.s - r.s >= -4.1)
    const first = upcoming[0]
    const group = upcoming.filter((c) => Math.abs(c.s - first.s) < 10)
    const choices = [0, 1, 2, 3].map(lane).filter((x) => !group.some((c) => c.x === x))
    assert.ok(choices.length > 0 && r.traffic.length < 40)
    const target = choices.sort((a, b) => Math.abs(r.x - a) - Math.abs(r.x - b))[0]
    const move = Math.sign(target - r.x - r.vx * 0.09)
    r.step({ ...neutral, turn: move }, 1 / 120)
  }
  assert.ok(!r.crash && r.s > 8000)
})
