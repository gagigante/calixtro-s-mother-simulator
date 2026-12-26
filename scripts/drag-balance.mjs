// How often each kind of driver wins, over reproducible races without a display.
// Usage: node scripts/drag-balance.mjs [races] [map id]
import { DragRace } from '../src/drag.ts'
import { pilot } from '../src/drag-pilot.ts'
import { maps } from '../src/maps.ts'
import { neutral } from '../src/simulation.ts'

const races = Number(process.argv[2] ?? 300)
const map = maps.find((m) => m.id === process.argv[3]) ?? maps[0]
const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647
const mean = (list) => (list.reduce((a, b) => a + b, 0) / list.length).toFixed(1)

for (const [name, skill, rpm] of [
  ['Quase perfeito', 0.97, 6350],
  ['Mediano', 0.75, 5400],
  ['Troca mal', 0.35, 3000],
]) {
  const places = [0, 0, 0, 0]
  const lost = { crash: 0, blown: 0, water: 0, ravine: 0 }
  const times = []
  for (let seed = 1; seed <= races; seed++) {
    const r = new DragRace(map, seeded(seed * 7919 + 13))
    const dice = seeded(seed * 104729 + 7)
    const driver = { skill, noticed: new Map(), think: 0, shiftAt: 0, gear: -1, launch: () => rpm }
    r.rpm = rpm
    while (!r.over && r.time < 150) r.step({ ...neutral, ...pilot(r, r, driver, dice) }, 1 / 120)
    r.settle()
    if (r.finish === undefined) lost[r.out]++
    else {
      times.push(r.finish)
      places[r.position - 1]++
    }
  }
  const share = (n) => Math.round((n / races) * 100) + '%'
  console.log(
    `${name}: vitórias ${share(places[0])}, 2º a 4º ${share(places[1] + places[2] + places[3])}, PT ${share(lost.crash)}, motor ${share(lost.blown)}, ${map.jump ? 'represa' : 'barranco'} ${share(lost.water + lost.ravine)}, tempo médio ${mean(times)} s`,
  )
}
