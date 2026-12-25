// Replay identical traffic with different manual driving inputs.
import { StreetRace } from '../src/street.ts'
import { testDriver } from './street-driver.mjs'
const count = Number(process.argv[2] ?? 10)
const interval = Number(process.argv[3] ?? 1)
if (![count, interval].every((n) => Number.isInteger(n) && n > 0)) {
  throw Error('Use números inteiros positivos para as sementes e o intervalo de comandos.')
}
console.log(`${count} sementes por perfil, comandos a cada ${((interval * 1000) / 120).toFixed(1)} ms`)
const summary = []
for (const style of ['freio', 'drift', 'nitro', 'desvio', 'desvio final']) {
  let seconds = 0,
    hits = 0,
    wins = 0,
    completed = 0,
    near = 0,
    ticks = 0,
    wall = 0,
    longestSlow = 0
  for (let i = 0; i < count; i++) {
    let seed = 149 + 257 * i
    const race = new StreetRace(() => (seed = (seed * 16807) % 2147483647) / 2147483647)
    const drive = testDriver(style)
    let controls,
      slow = 0
    for (let t = 0; t < 120 * 220 && !race.finished; t++) {
      if (t % 12 === 0) {
        if (
          race.bots.some(
            (b) => b.finish === undefined && Math.hypot(b.pos.x - race.pos.x, b.pos.z - race.pos.z) < 50,
          )
        )
          near++
        if (race.scrape) wall++
        ticks++
      }
      if (t % interval === 0) {
        controls = drive(race)
        controls.nitro = style === 'nitro' && t < 120 * 2.15
      }
      race.step(controls, 1 / 120)
      if (race.crash) throw Error('Batida fatal')
      slow = t > 360 && race.speed < 30 ? slow + 1 : 0
      longestSlow = Math.max(longestSlow, slow)
    }
    if (race.finished) {
      completed++
      if (race.position === 1) wins++
      seconds += race.time
    }
    hits += race.hits
  }
  summary.push({
    style,
    completed,
    wins,
    seconds: completed ? +(seconds / completed).toFixed(1) : null,
    hits: +(hits / count).toFixed(1),
    longestUnder30: +(longestSlow / 120).toFixed(2),
    wallPct: Math.round((wall / ticks) * 100),
    nearPct: Math.round((near / ticks) * 100),
  })
}
console.table(summary)
