// Controlled inputs for the handling comparison. Keep the setup independent
// of the race driver so a change in its driving line can't change these results.
import { StreetRace } from '../src/street.ts'
import { locate, pose, radius, size, span } from '../src/course.ts'
import { neutral } from '../src/simulation.ts'

const fixed = (n) => +n.toFixed(2)
const degrees = (radians) => fixed((radians * 180) / Math.PI)
function setup() {
  const r = new StreetRace(() => 0.5)
  r.bots = []
  r.cars = []
  r.pos = { x: 2 * span, z: 5 * span + radius, angle: 0 }
  r.path = locate(r.pos)
  r.speed = 200
  return r
}
function drive(r, ticks, input) {
  for (let i = 0; i < ticks; i++) r.step({ ...neutral, ...input }, 1 / 120)
}

const tap = setup()
drive(tap, 12, { turn: 1, gas: true })
const initial = degrees(tap.pos.angle)
drive(tap, 108, { gas: true })
console.log('Toque de 100 ms a 200 km/h', {
  giroAoSoltar: initial,
  giroApos1s: degrees(tap.pos.angle),
  metrosLaterais: fixed(tap.pos.x - 2 * span),
})
const entry = {
  gás: { gas: true },
  livre: {},
  freio: { brake: true },
  drift: { drift: true },
  'drift com gás': { drift: true, gas: true },
}
console.table(
  Object.entries(entry).map(([pedal, input]) => {
    const r = setup()
    drive(r, 91, { ...input, turn: 1 })
    return { pedal, giro: degrees(r.pos.angle), deslizamento: degrees(-r.yaw), kmh: fixed(r.speed) }
  }),
)

function impact(choque, offset, opposing = false) {
  const r = new StreetRace(() => 0.5)
  r.speed = 218.5
  r.bots = []
  r.cars.length = 1
  const car = r.cars[0]
  car.x = car.target = (r.pos.x - 2 * span + offset) * (opposing ? -1 : 1)
  car.path = opposing
    ? { ...r.path, next: r.path.next + size, dir: 2, left: span - r.path.left + 60 }
    : { ...r.path, left: r.path.left - 30 }
  car.pos = pose(car.path, car.x)
  for (let i = 0; i < 120; i++) {
    const antes = fixed(r.speed)
    r.step(neutral, 1 / 120)
    if (r.hits)
      return { choque, antes, depois: fixed(r.speed), outro: fixed(car.speed), lateral: fixed(r.vx) }
  }
  throw new Error('Sem contato em ' + choque)
}
console.table([impact('Quina', 1.8), impact('Traseira', 0), impact('Frontal', 0, true)])
