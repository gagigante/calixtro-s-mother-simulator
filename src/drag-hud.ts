import { icon } from './art'
import { patience, redline, type DragRace } from './drag'
import { brink, drift, jumpSpeed, maps, quarterMile, spot, type TrackMap } from './maps'
import { clamp } from './simulation'
import { clock } from './street-hud'

// Seven strokes per digit, as on a dashboard clock. The unlit ones stay faintly visible.
const strokes: Record<string, string> = {
  a: 'M2.6 1.5H9.4',
  b: 'M10.5 2.6V8.9',
  c: 'M10.5 11.1V17.4',
  d: 'M2.6 18.5H9.4',
  e: 'M1.5 11.1V17.4',
  f: 'M1.5 2.6V8.9',
  g: 'M2.6 10H9.4',
}
const lit: Record<string, string> = {
  '0': 'abcdef',
  '1': 'bc',
  '2': 'abged',
  '3': 'abgcd',
  '4': 'fgbc',
  '5': 'afgcd',
  '6': 'afgedc',
  '7': 'abc',
  '8': 'abcdefg',
  '9': 'abcdfg',
  N: 'ceg',
}
function digits(id: string, count: number) {
  const cell = `<svg viewBox="0 0 12 20">${Object.values(strokes)
    .map((d) => `<path d="${d}"/>`)
    .join('')}</svg>`
  return `<strong id="${id}" class="unseen"></strong><span id="${id}-lit" class="digits" aria-hidden="true">${cell.repeat(count)}</span>`
}
function light(id: string, text: string) {
  const box = document.getElementById(id + '-lit')!
  if (box.dataset.shown === text) return
  box.dataset.shown = text
  const padded = text.padStart(box.children.length)
  ;[...box.children].forEach((cell, i) => {
    const on = lit[padded[i]] ?? ''
    Object.keys(strokes).forEach((key, k) => cell.children[k].classList.toggle('on', on.includes(key)))
  })
}

// Both gauges are arcs of one circle: the tachometer bows left, the temperature bows right.
const radius = 190
const polar = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180
  return `${(200 + r * Math.cos(a)).toFixed(2)} ${(150 + r * Math.sin(a)).toFixed(2)}`
}
const arc = (from: number, to: number, r = radius) =>
  `M${polar(from, r)}A${r} ${r} 0 0 ${to > from ? 1 : 0} ${polar(to, r)}`
const full = 8000
const byRevs = (rpm: number) => 132 + (rpm / full) * 96
const [low, high] = [-10, 40]
const byPsi = (psi: number) => 132 + ((psi - low) / (high - low)) * 54
const scale = (
  at: (v: number) => number,
  [from, to, step, every]: number[],
  [major, minor, outer]: number[],
) =>
  Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => {
    const long = i % every === 0
    const deg = at(from + i * step)
    return `<path class="${long ? 'major' : ''}" d="M${polar(deg, long ? major : minor)}L${polar(deg, outer)}"/>`
  }).join('')
const needle = '<path d="M326 147.6L394 149v2L326 152.4z"/>'

// It fills the left side of the screen, so its strokes and figures are finer.
const revCounter = `<div id="tach" role="img" aria-label="Conta-giros, marcha e nitro">
  <svg viewBox="0 0 150 300" aria-hidden="true">
    <path class="plate" d="${arc(129, 231, 184.5)}"/>
    <path class="band" d="${arc(132, 228)}"/>
    <path class="band red" d="${arc(byRevs(redline), byRevs(full))}"/>
    <g class="ticks">${scale(byRevs, [0, full, 500, 2], [184.5, 188, 195])}</g>
    <g class="numbers">${Array.from({ length: 9 }, (_, i) => {
      const [x, y] = polar(byRevs(i * 1000), 176).split(' ')
      return `<text x="${x}" y="${y}">${i}</text>`
    }).join('')}</g>
    <path class="rail" d="${arc(130, 178, 203.5)}"/>
    <path id="nitro" pathLength="100" d="${arc(130, 178, 203.5)}"/>
    <g id="needle" class="needle"><path d="M358 148.4L395 149.4v1.2L358 151.6z"/></g>
  </svg>
  <span class="gearbox">${digits('gear', 1)}</span>
  <span class="mark">${icon('Flame')}</span>
</div>`
// Turbo pressure, mirrored so the scale also reads from the bottom up.
// The rail around it is the engine temperature.
const boostGauge = `<div id="turbo" role="img" aria-label="Pressão do turbo e temperatura do motor">
  <svg viewBox="0 0 150 300" aria-hidden="true">
    <g transform="matrix(-1 0 0 1 150 0)">
      <path class="plate" d="${arc(129, 189, 172)}"/>
      <path class="band" d="${arc(132, 186)}"/>
      <path class="band red" d="${arc(byPsi(low), byPsi(-4))}"/>
      <path class="band red" d="${arc(byPsi(32.5), byPsi(high))}"/>
      <g class="ticks">${scale(byPsi, [low, high, 5, 2], [183, 187, 197])}</g>
      <path class="rail" d="${arc(130, 188, 206)}"/>
      <path id="heat" pathLength="100" d="${arc(130, 188, 206)}"/>
      <g id="boost" class="needle">${needle}</g>
    </g>
    <g class="numbers">${(
      [
        ['−', -7],
        ['0', 0],
        ['10', 10],
        ['20', 20],
        ['30', 30],
        ['+', 37],
      ] as const
    )
      .map(([text, psi]) => {
        const [x, y] = polar(byPsi(psi), 164).split(' ')
        return `<text x="${150 - Number(x)}" y="${y}">${text}</text>`
      })
      .join('')}<text class="unit" x="119" y="113">PSI</text></g>
  </svg>
  <span class="mark">${icon('Thermometer')}</span>
</div>`

const share = (map: TrackMap, s: number) => clamp(s / map.length, 0, 1) * 100
export const dragHud = (r: DragRace) => `
  <div class="cluster">
    <div class="place" role="img" aria-label="Posição"><b id="place"></b><b>${r.racers.length}</b></div>
    <div class="clock">${icon('Timer')}<b id="timer"></b></div>
    <div class="pace"><small>km/h</small>${digits('speed', 3)}</div>
  </div>
  <div id="shift" role="img" aria-label="Hora de subir a marcha">${icon('ChevronsUp')}<b id="advice"></b></div>
  <div class="strip">
    <div class="course" aria-hidden="true">
      <u style="left:${share(r.map, quarterMile)}%"></u>
      ${r.map.jump ? `<s style="left:${share(r.map, r.map.jump.lip)}%;width:${share(r.map, r.map.jump.gap) * 1.4}%"></s>` : ''}
      ${r.bots.map((b, i) => `<i id="bot${i}" style="background:${b.marker}"></i>`).join('')}<i id="me"></i>
    </div>
    <div class="ends"><span id="left"></span><span>${icon('Flag')}</span></div>
    <div class="lanes" role="img" aria-label="Perigos nas quatro faixas">${[0, 1, 2, 3].map((i) => `<i id="lane${i}">${icon('TriangleAlert')}</i>`).join('')}</div>
    <div id="need"></div>
    <div id="shout"></div>
  </div>`

export const dragInstruments = revCounter + boostGauge

// What the road asks for next: enough speed for the jump, or little enough for a bend.
function demand(r: DragRace): [text: string, look: string] {
  const { map, s, speed } = r
  if (map.jump) {
    const left = map.jump.lip - s
    if (left <= 0 || left >= 500) return ['', '']
    const minimum = Math.ceil(jumpSpeed(map.jump))
    const text = `Salto em ${Math.ceil(left)} m · mín. ${minimum} km/h`
    return [text, speed >= minimum ? 'ok' : 'low']
  }
  // A bend stays up until the hard part is behind.
  const bend = map.touge && map.bends.find(([from, length]) => from + length * 0.7 > s)
  if (!bend || bend[0] - s > 260) return ['', '']
  const [from, length, degrees] = bend
  const where = s < from ? ` em ${Math.ceil(from - s)} m` : ''
  const text = `${Math.abs(degrees)}° à ${degrees < 0 ? 'esquerda' : 'direita'}${where}`
  // What this speed would do from here, and how much road there is to do it on.
  const wide = drift(map, bend, s, speed)
  const room = brink + Math.sign(degrees) * r.x
  if (wide > room) {
    let safe = speed
    while (safe > 60 && drift(map, bend, s, safe) > room) safe -= 5
    const needed = (speed ** 2 - safe ** 2) / 440 + speed / 7
    return needed > from + length * 0.25 - s
      ? [text + ' · freie!', 'low blink']
      : [text + ' · alivie', 'soon']
  }
  // A lane is lost a little past its line, as in the simulation.
  const lanes = Math.floor((wide + 1.75) / 3.85)
  if (!lanes) return [text, 'ok']
  return [`${text} · vai abrir ${lanes} ${lanes > 1 ? 'faixas' : 'faixa'}`, 'soon']
}

const words = { good: 'Boa', perfect: 'Perfeita', late: 'Atrasada' }
export function dragText(r: DragRace, write: (id: string, text: string) => void, countdown: number) {
  const at = (id: string) => document.getElementById(id)!
  const { map } = r
  write('place', String(r.position))
  write('timer', clock(r.finish ?? r.time))
  write('left', Math.max(0, Math.ceil(map.length - r.s)) + ' m')
  write('gear', countdown > 0 ? 'N' : String(r.gear + 1))
  light('gear', countdown > 0 ? 'N' : String(r.gear + 1))
  light('speed', String(Math.round(r.speed)))
  at('me').style.left = share(map, r.s) + '%'
  r.bots.forEach((b, i) => {
    const dot = at('bot' + i)
    dot.style.left = share(map, b.s) + '%'
    dot.classList.toggle('out', !!b.out)
  })

  const racing = !r.outcome
  at('needle').style.transform = `rotate(${byRevs(r.rpm)}deg)`
  at('boost').style.transform = `rotate(${byPsi(r.pressure)}deg)`
  at('turbo').classList.toggle('hot', r.heat > 0.4)
  at('heat').style.strokeDashoffset = String(100 - r.heat * 100)
  at('nitro').style.strokeDashoffset = String(100 - r.fuel)
  // The gauge never marks the best moment. The call to shift does, in its own colour.
  const { advice } = r
  at('shift').className = advice ? advice + (r.overdue > patience ? ' blink' : '') : ''
  at('hud').dataset.shift = advice ?? ''
  write('advice', advice ? (countdown > 0 && advice === 'late' ? 'Alivie' : words[advice]) : '')

  const hazards = countdown > 0 || !racing || r.airborne ? [0, 0, 0, 0] : r.hazards()
  hazards.forEach((level, i) => {
    const cell = at('lane' + i)
    cell.classList.toggle('slow', level === 1)
    cell.classList.toggle('deadly', level === 2)
    cell.classList.toggle('mine', r.lane === i)
  })

  const [need, look] = racing && countdown <= 0 ? demand(r) : ['', '']
  write('need', need)
  at('need').className = look

  const { cue } = r
  const fresh = cue && (r.time - cue.time < 0.95 || (cue.tone === 'bad' && !r.over))
  const hint = countdown > 0 ? 'Acelere e deixe o ícone verde' : ''
  write('shout', fresh ? cue.text : hint)
  at('shout').className = fresh ? cue.tone : ''
}

export type DragResult = { time: number; split: number; peak: number; place: number; date: string }
export type DragRecords = Record<string, DragResult[]>

// A sketch of the course shown while choosing where to race.
export function mapCard(map: TrackMap, best?: DragResult) {
  const w = 460
  const { jump } = map
  const stops = Array.from({ length: 121 }, (_, i) => spot(map, (i / 120) * map.length))
  const across = stops.map((p) => p.x)
  const [low, high] = [Math.min(...across), Math.max(...across)]
  // Up the road is left to right, and a right-hand bend goes down.
  const x = (s: number) => 12 + (spot(map, s).z / stops[120].z) * (w - 24)
  const y = (s: number) => 14 + ((spot(map, s).x - low) / Math.max(1, high - low)) * 40
  let road = ''
  for (let s = 0; s <= (jump?.lip ?? map.length); s += jump ? 40 : 20)
    road += (s ? 'L' : 'M') + x(s).toFixed(1) + ' ' + y(s).toFixed(1)
  let water = `<path class="lake" d="M0 0H${w}V15Q${w * 0.8} 24 ${w * 0.66} 10T${w * 0.36} 9T0 5z"/>`
  let leap = ''
  if (jump) {
    const { lip, bridge } = jump
    const land = lip + jump.gap
    water = `<rect class="lake" x="${x(bridge)}" y="0" width="${w - x(bridge)}" height="68"/>`
    leap = `<path class="road" d="M${x(land)} ${y(land)}L${x(map.length)} ${y(map.length)}"/>
      <path class="jump" d="M${x(lip) - 4} ${y(lip) - 6}Q${(x(lip) + x(land)) / 2} ${y(lip) - 26} ${x(land) + 5} ${y(land) - 6}"/>`
  }
  const feature = jump ? `Salto a ${Math.round(jumpSpeed(jump))} km/h` : `${map.bends.length} curvas`
  return `<span class="mapcard"><span class="mapinfo"><strong>${map.name}</strong><small>${map.place}</small></span>
    <svg ${map.touge ? 'class="hills" ' : ''}viewBox="0 0 ${w} 68" preserveAspectRatio="none" aria-hidden="true">
      ${water}<path class="road" d="${road}"/>
      ${map.crossings.map((s) => `<path class="cross" d="M${x(s)} ${y(s) - 13}V${y(s) + 13}"/>`).join('')}
      ${leap}
    </svg>
    <span class="mapfoot"><span>${(map.length / 1000).toFixed(1).replace('.', ',')} km</span><span>${feature}</span><span>${best ? 'Recorde ' + clock(best.time) : 'Sem recorde'}</span></span></span>`
}

const reasons = {
  crash: ['Perda total', 'O Pedrão Guincho está a caminho.'],
  blown: ['Motor fundiu', 'Troque de marcha antes de o ícone piscar.'],
  water: ['Caiu na represa', 'Faltou velocidade para vencer o vão.'],
  ravine: ['Caiu no barranco', 'O carro abriu demais na curva. Puxe para dentro ou alivie antes.'],
}
const counted = { early: 'Cedo', good: 'Boas', perfect: 'Perfeitas', late: 'Atrasadas' }
export function dragResult(r: DragRace) {
  const won = r.finish !== undefined
  const [title, why] = won
    ? [r.position === 1 ? 'Vitória!' : r.position + 'º lugar', '']
    : reasons[r.out ?? 'crash']
  const line = (name: string, value: string, mine = false) =>
    `<span class="${mine ? 'mine' : ''}">${name}<b>${value}</b></span>`
  const names = { crash: 'PT', blown: 'Motor', water: 'Represa', ravine: 'Barranco' }
  const order = r.standings
    .map((car, i) => {
      const bot = r.bots.find((b) => b === car)
      const value = car.finish !== undefined ? clock(car.finish) : names[car.out ?? 'crash']
      return line(`${i + 1}º ${bot ? bot.name : 'Você'}`, value, !bot)
    })
    .join('')
  return {
    title,
    kicker: r.map.name,
    body: `<div class="result drag-result"><strong>${won ? clock(r.finish!) : Math.floor(r.s) + ' <small>m</small>'}</strong>
      ${why ? `<p>${why}</p>` : ''}
      <div>${line('402 m', r.split === undefined ? '–' : clock(r.split))}${line('Máxima', Math.round(r.peak) + ' km/h')}</div>
      <div class="shifts">${(['early', 'good', 'perfect', 'late'] as const)
        .map((k) => `<span class="${k}">${counted[k]}<b>${r.shifts[k]}</b></span>`)
        .join('')}</div>
      <div class="order">${order}</div></div>`,
  }
}

export function dragRecords(records: DragRecords) {
  return maps
    .filter((map) => records[map.id]?.length)
    .map(
      (map) =>
        `<h2>Quarto de milha · ${map.name}</h2><div class="board">${records[map.id]
          .slice(0, 3)
          .map(
            (r, i) =>
              `<div><b>0${i + 1}</b><small>${r.date}</small><span>${r.peak} km/h</span><strong>${clock(r.time)}</strong></div>`,
          )
          .join('')}</div>`,
    )
    .join('')
}
