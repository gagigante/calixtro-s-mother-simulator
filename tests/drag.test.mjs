import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DragRace,
  bands,
  bonus,
  surging,
  fullBoost,
  civilianX,
  cruising,
  gears,
  grade,
  idle,
  lorryX,
  meltdown,
  patience,
  redline,
  revs,
  underLorry,
} from '../src/drag.ts'
import { pilot } from '../src/drag-pilot.ts'
import { curvature, deck, heading, jumpSpeed, maps, spot } from '../src/maps.ts'
import { lane, neutral } from '../src/simulation.ts'

const map = maps[0]
const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647
const gas = { ...neutral, gas: true }
// An empty road with only the player on it.
function solo(state = {}) {
  const r = new DragRace(map, seeded(5))
  r.obstacles.length = 0
  r.bots.length = 0
  r.racers.length = 1
  r.rpm = 6300
  r.step(gas, 1 / 120)
  r.events.length = 0
  return Object.assign(r, state)
}
function run(r, seconds, input = {}) {
  for (let i = 0; i < Math.round(seconds * 120); i++) r.step({ ...gas, ...input }, 1 / 120)
}
const atRevs = (gear, rpm) => ({ gear, rpm, speed: (gears[gear] * rpm) / redline, cut: 0 })
// The middle of one of the shift ranges of a gear.
const during = (kind, gear) => {
  const { good, perfect, late } = bands(gear)
  return kind === 'good' ? (good + perfect) / 2 : (perfect + late) / 2
}
const placed = (o) => ({ id: 99, hit: new Map(), aside: 0, ...o })

test('the grid idles in neutral and a launch in the green beats bogging or wheelspin', () => {
  const reached = [2500, 6300, redline].map((rpm) => {
    const r = new DragRace(map, seeded(5))
    r.obstacles.length = 0
    r.rpm = rpm
    run(r, 2)
    return r.s
  })
  assert.ok(reached[1] > reached[0] + 1 && reached[1] > reached[2] + 1)
  const r = new DragRace(map, seeded(5))
  for (let i = 0; i < 60; i++) r.rev(true, 1 / 120)
  assert.ok(r.rpm > idle && r.s === 0 && r.time === 0)
  r.tap('up')
  assert.equal(r.gear, 0)
  for (let i = 0; i < 120 * 9; i++) r.rev(true, 1 / 120)
  assert.ok(r.heat > 0 && r.heat < 1 && !r.out)
})

test('shifts are graded early, good, perfect or late, and only perfect ones pay', () => {
  const shift = (rpm) => {
    const r = solo(atRevs(1, rpm))
    const { fuel } = r
    r.tap('up')
    assert.equal(r.gear, 2)
    // A second press while the clutch is in must not skip a gear.
    r.tap('up')
    assert.equal(r.gear, 2)
    return { cut: r.cut, bonus: r.fuel - fuel, text: r.cue.text, shifts: r.shifts }
  }
  const perfect = shift(during('perfect', 1))
  assert.ok(perfect.bonus > 0 && perfect.text === 'Troca perfeita!')
  assert.deepEqual(perfect.shifts, { early: 0, good: 0, perfect: 1, late: 0 })
  for (const [rpm, text, kind] of [
    [during('good', 1), 'Boa troca', 'good'],
    [3500, 'Troca cedo demais', 'early'],
    [redline, 'Troca atrasada', 'late'],
  ]) {
    const other = shift(rpm)
    assert.equal(other.text, text)
    assert.equal(other.bonus, 0)
    assert.equal(other.shifts[kind], 1)
    assert.ok(other.cut > perfect.cut)
  }
})

test('the shift ranges are tight in every gear, but blue still announces green', () => {
  const r = solo()
  const windows = { good: [0, 0, 0, 0, 0], perfect: [0, 0, 0, 0, 0] }
  while (r.gear < 5 && r.time < 60) {
    const now = grade(revs(r), bands(r.gear))
    if (now in windows) windows[now][r.gear] += 1 / 120
    if (now === 'late') r.tap('up')
    run(r, 1 / 120)
  }
  const { good, perfect } = windows
  const text = [good, perfect].map((list) => list.map((w) => w.toFixed(2)).join(' ')).join(' | ')
  // From the first blue there is a third of a second before the shift is late.
  assert.ok(
    good.every((w, i) => w >= 0.15 && w + perfect[i] >= 0.32),
    text,
  )
  assert.ok(
    perfect.every((w) => w >= 0.15 && w < 1.6),
    text,
  )
  assert.ok(windows.perfect.slice(1).every((w, i) => w > windows.perfect[i]))
})

test('the call to shift follows the revs, and turns urgent after two seconds', () => {
  const call = (rpm) => solo(atRevs(2, rpm)).advice
  assert.deepEqual([4000, during('good', 2), during('perfect', 2), redline].map(call), [
    undefined,
    'good',
    'perfect',
    'late',
  ])
  assert.equal(solo(atRevs(5, 6900)).advice, undefined)
  const r = solo(atRevs(1, redline))
  run(r, patience - 0.1)
  assert.ok(r.overdue < patience && !r.out)
  run(r, 0.3)
  assert.ok(r.overdue > patience && !r.out)
  r.tap('up')
  assert.equal(r.advice, undefined)
  run(r, 0.5)
  assert.equal(r.overdue, 0)
})

test('the revs sweep between gears instead of jumping', () => {
  const sweep = (r, action, falling) => {
    r.tap(action)
    const seen = [r.rpm]
    let settled = 0
    for (let i = 0; i < 60; i++) {
      run(r, 1 / 120)
      assert.ok(Math.abs(r.rpm - seen.at(-1)) < 100)
      seen.push(r.rpm)
      if (Math.abs(r.rpm - revs(r)) < 60) settled ||= i
    }
    assert.ok(settled > 8 && settled < 40, String(settled))
    assert.ok(falling ? seen[6] < seen[0] : seen[6] > seen[0])
  }
  sweep(solo(atRevs(1, during('perfect', 1))), 'up', true)
  sweep(solo(atRevs(3, 4200)), 'down', false)
})

test('the number keys pick a gear directly', () => {
  const r = solo(atRevs(1, during('perfect', 1)))
  r.tap(3)
  assert.equal(r.gear, 2)
  assert.equal(r.shifts.perfect, 1)
  run(r, 0.5)
  r.tap(3)
  assert.equal(r.cut, 0)
  // Skipping a gear is never a good shift.
  Object.assign(r, atRevs(2, during('perfect', 2)))
  r.tap(5)
  assert.deepEqual([r.gear, r.shifts.early], [4, 1])
  run(r, 0.5)
  r.tap(1)
  assert.equal(r.gear, 4)
  assert.ok(r.events.includes('refused'))
  Object.assign(r, { ...atRevs(4, 3500), cut: 0 })
  r.tap(3)
  assert.equal(r.gear, 2)
  r.cut = 0
  for (const wrong of [0, 7]) r.tap(wrong)
  assert.equal(r.gear, 2)
})

test('the car only moves on the throttle, and the brake beats lifting off', () => {
  const still = new DragRace(map, seeded(5))
  still.obstacles.length = 0
  run(still, 3, { gas: false })
  assert.equal(still.s, 0)
  const after = (input) => {
    const r = solo({ ...atRevs(4, 5800) })
    run(r, 1, input)
    return r.speed
  }
  const [flat, coast, brake] = [after({}), after({ gas: false }), after({ gas: false, brake: true })]
  assert.ok(flat > coast + 10 && coast > brake + 40, [flat, coast, brake].join(' '))
  assert.ok(after({ gas: false, nitro: true }) > flat)
  // Off the throttle, the engine cools even in the red.
  const r = solo({ ...atRevs(1, 6950), heat: 0.5 })
  run(r, 0.5, { gas: false })
  assert.ok(r.heat < 0.5)
})

test('downshifts recover drive, but never past the redline', () => {
  const slow = solo(atRevs(4, 4600))
  const kept = solo(atRevs(4, 4600))
  slow.tap('down')
  assert.equal(slow.gear, 3)
  run(slow, 3)
  run(kept, 3)
  assert.ok(slow.speed > kept.speed + 2)
  const fast = solo(atRevs(4, 6500))
  fast.tap('down')
  assert.equal(fast.gear, 4)
  assert.ok(fast.events.includes('refused'))
})

test('a perfect shift pays its speed little by little, and lifting off forfeits the rest', () => {
  const gap = (seconds, input) => {
    const [paid, plain] = [true, false].map((keep) => {
      const r = solo({ ...atRevs(2, during('perfect', 2)), pressure: fullBoost })
      r.tap('up')
      if (!keep) r.surge = 0
      const { speed } = r
      run(r, 1 / 120)
      assert.ok(Math.abs(r.speed - speed) < 0.6)
      run(r, seconds, input)
      return r.speed
    })
    return paid - plain
  }
  const [half, whole, later] = [surging / 2, surging, surging * 2].map((s) => gap(s))
  assert.ok(Math.abs(half - bonus / 2) < 0.4 && Math.abs(whole - bonus) < 0.6, `${half} ${whole}`)
  assert.ok(later <= whole + 0.1)
  assert.ok(gap(surging, { gas: false }) < 0.1)
})

test('the turbo fills on the throttle, empties on a lift and suffers with a bad shift', () => {
  const r = solo({ ...atRevs(3, 4000), pressure: 0 })
  run(r, 0.5)
  const early = r.pressure
  run(r, 2.5)
  assert.ok(early > 3 && early < 12 && r.pressure > 25, `${early} ${r.pressure}`)
  run(r, 0.2, { gas: false })
  assert.ok(r.pressure < fullBoost - 10)
  run(r, 0.6, { gas: false })
  assert.ok(r.pressure < 0)
  const lost = [during('perfect', 2), during('good', 2), redline].map((rpm) => {
    const car = solo({ ...atRevs(2, rpm), pressure: fullBoost })
    car.tap('up')
    let low = fullBoost
    for (let i = 0; i < 60; i++) {
      run(car, 1 / 120)
      low = Math.min(low, car.pressure)
    }
    return fullBoost - low
  })
  assert.ok(lost[0] > 3 && lost[1] > lost[0] + 3 && lost[2] > lost[1] + 3, lost.join(' '))
})

test('the turbo sneezes once when a lift or a shift lets the pressure go', () => {
  const sneezes = (r) => r.events.filter((event) => event === 'sneeze').length
  const r = solo({ ...atRevs(3, 5200), pressure: fullBoost })
  run(r, 0.5)
  assert.equal(sneezes(r), 0)
  run(r, 0.5, { gas: false })
  assert.equal(sneezes(r), 1)
  assert.ok(r.released > fullBoost - 1)
  // An empty turbo has nothing to let go.
  run(r, 0.1)
  run(r, 0.1, { gas: false })
  assert.equal(sneezes(r), 1)
  const shifting = solo({ ...atRevs(2, during('good', 2)), pressure: fullBoost })
  shifting.tap('up')
  run(shifting, 0.5)
  assert.equal(sneezes(shifting), 1)
})

test('more turbo pressure means stronger pull and a higher top speed', () => {
  const flat = (psi, seconds, state) => {
    const r = solo({ ...state, s: -9000 })
    for (let i = 0; i < seconds * 120; i++) {
      r.pressure = psi
      run(r, 1 / 120)
    }
    return r.speed
  }
  const [empty, half, full] = [0, 15, 30].map((psi) => flat(psi, 60, atRevs(5, 5500)))
  assert.ok(half > empty + 8 && full > half + 8, [empty, half, full].join(' '))
  const from = atRevs(2, 4000)
  assert.ok(flat(30, 1, from) > flat(0, 1, from) + 3)
})

test('three seconds in the red melt the engine in any gear, after the warning blinks', () => {
  assert.ok(meltdown <= 3 && patience < meltdown)
  for (const nitro of [false, true])
    for (let gear = 0; gear < 5; gear++) {
      const r = solo({ ...atRevs(gear, bands(gear).late - 50), heat: 0, fuel: 100 })
      let late = 0
      let blinked = false
      while (!r.out && late < 5) {
        run(r, 1 / 120, { nitro })
        if (r.advice === 'late') late += 1 / 120
        blinked ||= r.overdue > patience
      }
      assert.equal(r.out, 'blown')
      assert.ok(blinked && late > 2.3 && late <= 3.05, `${gear + 1}: ${late.toFixed(2)} s`)
    }
})

test('ignoring the redline melts the engine, a late shift saves it and sixth never overheats', () => {
  const r = solo()
  while (!r.out && r.time < 20) run(r, 0.05)
  assert.equal(r.outcome, 'blown')
  assert.ok(r.time < 9)
  assert.equal(r.over, false)
  run(r, 4)
  assert.ok(r.over && r.speed < 5)
  r.tap('up')
  assert.equal(r.gear, 0)
  const saved = solo(atRevs(0, redline))
  run(saved, 2)
  assert.ok(saved.heat > 0.5)
  saved.tap('up')
  run(saved, 3)
  assert.ok(!saved.out && saved.heat < 0.5)
  const flat = solo({ ...atRevs(5, 6900), s: -4000 })
  run(flat, 20, { nitro: true })
  assert.ok(!flat.out && flat.heat === 0)
})

test('one tap moves exactly one lane and the guard rails hold', () => {
  const r = solo({ speed: 160, gear: 2 })
  r.tap('left')
  run(r, 1.1)
  assert.equal(r.lane, 1)
  assert.ok(Math.abs(r.x - lane(1)) < 0.05)
  r.tap('right')
  r.tap('right')
  run(r, 1.6)
  assert.ok(Math.abs(r.x - lane(3)) < 0.05)
  r.tap('right')
  run(r, 0.3)
  assert.equal(r.lane, 3)
})

test('changing lanes takes longer the faster the car goes', () => {
  const time = (speed) => {
    const r = solo({ speed, gear: gears.findIndex((top) => top > speed), s: 500 })
    r.tap('left')
    const start = r.time
    while (Math.abs(r.x - lane(1)) > 0.2 && r.time < start + 5) {
      r.speed = speed
      run(r, 1 / 120)
    }
    return r.time - start
  }
  const [slow, fast, flat] = [100, 200, 285].map(time)
  assert.ok(
    slow > 0.45 && fast > slow + 0.05 && flat > fast + 0.05 && flat < 0.9,
    [slow, fast, flat].join(),
  )
})

test('traffic drives on, holds its lanes open and pulls over before the closed bridge', () => {
  const r = new DragRace(map, seeded(21))
  // Alone, because a rival could hit one of the cars being measured.
  r.bots.length = 0
  r.racers.length = 1
  const p = { skill: 1, noticed: new Map(), think: 0, shiftAt: 0, gear: -1, launch: () => 0 }
  const dice = seeded(7)
  let before
  let checked = 0
  while (r.s < map.bridge - 500 && !r.out) {
    r.step({ ...gas, nitro: pilot(r, r, p, dice) }, 1 / 120)
    const seen = r.obstacles.filter((c) => c.kind === 'car' && c.s > r.s && c.s - r.s < 300)
    for (const c of seen)
      if (before?.has(c)) {
        const pace = (c.s - before.get(c)) * 120 * 3.6
        assert.ok(Math.abs(pace - cruising) < 15, pace.toFixed(0))
        checked++
      }
    before = new Map(seen.map((c) => [c, c.s]))
  }
  assert.ok(checked > 1000, String(checked))
  const late = new DragRace(map, seeded(21))
  late.bots.length = 0
  late.racers.length = 1
  late.step(gas, 1 / 120)
  late.s = map.bridge - 500
  for (let i = 0; i < 120 * 60; i++) {
    late.speed = 5
    late.x = lane(0)
    late.step(neutral, 1 / 120)
  }
  for (const c of late.obstacles.filter((o) => o.kind === 'car' && o.s > late.s + 40))
    assert.ok(c.s < map.lip - 20, c.s.toFixed(0))
})

test('the road bends, runs straight at the crossings and lines up with the bridge', () => {
  assert.ok(map.bends.some((b) => b[2] > 20) && map.bends.some((b) => b[2] < -20))
  for (const s of [0, ...map.crossings, map.lip, map.length])
    assert.ok(Math.abs(curvature(map, s)) < 1e-9)
  assert.ok(Math.abs(heading(map, map.bridge)) < 1e-6)
  for (let s = 0; s < map.length; s += 5) {
    const [a, b] = [spot(map, s), spot(map, s + 5)]
    assert.ok(Math.abs(Math.hypot(b.x - a.x, b.z - a.z) - 5) < 0.02)
    assert.ok(Math.abs(curvature(map, s)) < 1 / 200)
    // Positions across the road keep their distance from the middle.
    const side = spot(map, s, lane(3))
    assert.ok(Math.abs(Math.hypot(side.x - a.x, side.z - a.z) - lane(3)) < 1e-6)
  }
})

test('holes and cones only cost speed, once each, and traffic ends the race', () => {
  const loss = ['hole', 'cones'].map((kind) => {
    const r = solo({ speed: 200, gear: 4, s: 500 })
    r.obstacles.push(placed({ kind, s: 510, lane: 2 }))
    run(r, 0.5)
    assert.equal(r.out, undefined)
    assert.deepEqual(r.events, [kind])
    return 200 - r.speed
  })
  assert.ok(loss[0] > loss[1] && loss[1] > 10)
  const dodge = solo({ speed: 200, gear: 4, s: 500 })
  dodge.obstacles.push(placed({ kind: 'hole', s: 560, lane: 2 }))
  dodge.tap('left')
  run(dodge, 1.5)
  assert.deepEqual(dodge.events, [])
  const r = solo({ speed: 200, gear: 4, s: 500 })
  r.obstacles.push(placed({ kind: 'car', s: 0, meet: 530, due: r.time, x: lane(2), model: 0, color: 0 }))
  run(r, 2)
  assert.equal(r.outcome, 'crash')
  assert.ok(r.impact && !r.over)
  run(r, 2)
  assert.ok(r.over && r.speed === 0)
  // The wreck must not drive through the car it hit, even flat out.
  const fast = solo({ speed: 280, gear: 5, s: 500 })
  const hit = placed({ kind: 'car', s: 0, meet: 530, due: fast.time, x: lane(2), model: 0, color: 0 })
  fast.obstacles.push(hit)
  for (let i = 0; i < 360; i++) {
    run(fast, 1 / 120)
    if (fast.out) assert.ok(hit.s - fast.s > 3.8, (hit.s - fast.s).toFixed(2))
  }
  assert.equal(fast.out, 'crash')
})

test('the lorry clears the car under its trailer and stops it at both ends', () => {
  const o = placed({ kind: 'lorry', s: 780, dir: 1, start: 0 })
  for (const dir of [1, -1]) {
    o.dir = dir
    const x = (along) => lorryX(o, 9) + along * dir
    assert.equal(underLorry(o, x(0), 9, 0.9), 'under')
    assert.equal(underLorry(o, x(7), 9, 0.9), 'solid')
    assert.equal(underLorry(o, x(-6), 9, 0.9), 'solid')
    assert.equal(underLorry(o, x(13), 9, 0.9), 'clear')
    assert.equal(underLorry(o, x(-11), 9, 0.9), 'clear')
    // There is a way through at every moment of the crossing.
    for (let t = 0; t < 40; t += 0.05)
      assert.ok([0, 1, 2, 3].some((i) => underLorry(o, lane(i), t, 0.92) !== 'solid'))
  }
  const pass = (along) => {
    const r = solo({ speed: 220, gear: 4, s: 760, fuel: 50 })
    const parked = { ...o, dir: 1, start: r.time - 5.5, stopped: r.time, hit: new Map() }
    r.x = lorryX(parked, r.time) + along
    // Hold the line through the gap instead of drifting back to a lane centre.
    Object.defineProperty(r, 'vx', { get: () => 0, set() {} })
    r.obstacles.push(parked)
    run(r, 0.6)
    return r
  }
  const under = pass(0)
  assert.equal(under.out, undefined)
  assert.ok(under.events.includes('under') && under.fuel > 70)
  for (const along of [7, -6]) assert.equal(pass(along).outcome, 'crash')
})

test('the gap needs the advertised speed and the finish is timed on the line', () => {
  assert.ok(Math.abs(jumpSpeed(map) - 220) < 2)
  assert.equal(deck(map, map.lip + 10), undefined)
  const jump = (speed) => {
    const r = solo({ speed, gear: 5, s: map.lip - 0.5 })
    r.y = deck(map, r.s)
    run(r, 0.1)
    assert.ok(r.airborne)
    // No steering or shifting in the air.
    r.tap('left')
    r.tap('down')
    assert.deepEqual([r.lane, r.gear], [2, 5])
    while (!r.over && r.time < 30) run(r, 0.05)
    return r
  }
  assert.equal(jump(215).outcome, 'water')
  const r = jump(225)
  assert.equal(r.outcome, 'finish')
  assert.ok(r.finish > 0 && r.finish < r.time && r.y === 0)
})

test('crossing the line keeps the speed, the revs and the turbo of the arrival', () => {
  const r = solo({ ...atRevs(5, 5600), s: map.length - 20, pressure: fullBoost })
  while (r.finish === undefined) run(r, 1 / 120)
  const { speed, rpm } = r
  r.events.length = 0
  // Letting go of the pedal, or braking, no longer matters.
  run(r, 1, { gas: false, brake: true })
  run(r, 0.5, { gas: false })
  assert.equal(r.speed, speed)
  assert.ok(Math.abs(r.rpm - rpm) < 60 && r.pressure > fullBoost - 5)
  assert.ok(!r.events.includes('sneeze'))
})

test('rivals block a lane change, unless the driver is boxed in behind traffic', () => {
  const setup = () => {
    const r = new DragRace(map, seeded(5))
    r.obstacles.length = 0
    r.bots.length = 1
    r.racers.length = 2
    const [bot] = r.bots
    run(r, 0.1)
    Object.assign(r, { s: 600, ...atRevs(3, 5000), lane: 2, x: lane(2) })
    Object.assign(bot, { s: 599, ...atRevs(3, 5000), lane: 1, x: lane(1) })
    return { r, bot }
  }
  const { r, bot } = setup()
  r.tap('left')
  assert.equal(r.lane, 2)
  assert.equal(r.cue.text, 'Fechado!')
  assert.ok(bot.lift <= r.time && !r.out)
  const boxed = setup()
  const car = { kind: 'car', s: 640, due: boxed.r.time, x: lane(2), model: 0, color: 0 }
  boxed.r.obstacles.push(placed({ ...car, meet: 640 }))
  run(boxed.r, 1 / 120)
  boxed.r.tap('left')
  run(boxed.r, 4)
  assert.equal(boxed.r.out, undefined)
  assert.equal(boxed.r.lane, 1)
})

test('a wrecked rival shows on the warning strip and costs speed, never the race', () => {
  const r = new DragRace(map, seeded(5))
  r.obstacles.length = 0
  r.bots.length = 1
  r.racers.length = 2
  run(r, 2)
  Object.assign(r, { s: 600, ...atRevs(3, 5500), lane: 1, x: lane(1) })
  // The wreck slid out of the lane it was driving in.
  const wreck = { s: 640, speed: 0, lane: 0, x: lane(1) - 1, vx: 0, out: 'crash', ended: r.time }
  Object.assign(r.bots[0], wreck)
  assert.deepEqual(r.hazards(), [0, 1, 0, 0])
  let slowest = r.speed
  const before = r.speed
  for (let i = 0; i < 144; i++) {
    run(r, 1 / 120)
    slowest = Math.min(slowest, r.speed)
  }
  assert.equal(r.out, undefined)
  assert.ok(r.s > 645 && slowest < before * 0.85 && slowest > before * 0.7, slowest.toFixed(1))
})

test('choosing a rival’s car hands them the previous one', () => {
  const r = new DragRace(map, seeded(11))
  const taken = r.bots[1].model
  r.model = taken
  assert.equal(r.model, taken)
  assert.equal(new Set([r.model, ...r.bots.map((b) => b.model)]).size, 4)
})

test('layouts stay survivable: no wave seals the road and nothing deadly guards the ramp', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const { obstacles } = new DragRace(map, seeded(seed * 991))
    const lorries = obstacles.filter((o) => o.kind === 'lorry')
    const cars = obstacles.filter((o) => o.kind === 'car')
    assert.ok(lorries.length >= 1 && lorries.length <= 2 && cars.length >= 5)
    for (const car of cars) {
      assert.ok(car.meet < map.lip - 250)
      const wave = cars.filter((c) => Math.abs(c.meet - car.meet) < 20)
      const blocked = new Set(wave.flatMap((c) => [c.x, civilianX({ ...c, signal: 0 }, 9)]))
      assert.ok(blocked.size < 4)
      for (const l of lorries) assert.ok(car.meet < l.s - 200 || car.meet > l.s + 80)
    }
    for (const o of obstacles) assert.ok(o.s < map.lip)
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
  while (!r.over && r.time < 90) {
    if (pending && r.time >= pending.at) {
      press(r, pending.action)
      pending = undefined
    }
    r.step({ ...gas, nitro: pilot(r, r, p, dice) }, 1 / 120)
  }
  return r
}
test('a driver who takes 250 ms to react always has a way out over 300 random races', () => {
  let missed = 0
  for (let seed = 1; seed <= 300; seed++) {
    const { outcome } = play(seed, 1, 0.25)
    assert.ok(outcome === 'finish' || outcome === 'water', outcome + ' on seed ' + seed)
    if (outcome === 'water') missed++
  }
  // Hitting everything on the way can still leave too little speed for the gap.
  assert.ok(missed <= 3, String(missed))
})

test('rivals are beatable by good shifting and punish bad driving', () => {
  // scripts/drag-balance.mjs measures the same odds over larger samples.
  const races = 70
  const wins = [0.97, 0.75, 0.35].map((skill) => {
    let won = 0
    for (let seed = 1; seed <= races; seed++) {
      const r = play(seed, skill)
      r.settle()
      for (const b of r.bots) assert.ok(b.out || b.finish > 0)
      assert.equal(r.standings.length, 4)
      if (r.finish && r.position === 1) won++
    }
    return won / races
  })
  assert.ok(wins[0] > 0.7 && wins[1] > 0.2 && wins[1] < 0.55 && wins[2] < 0.25, wins.join(' '))
})
