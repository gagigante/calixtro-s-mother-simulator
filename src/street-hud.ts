import {
  checkpoints,
  col,
  row,
  directions,
  arrows,
  suggest,
  exit,
  heading,
  size,
  span,
  radius,
  gateRadius,
  remaining,
} from './course'
import type { StreetRace } from './street'

export function clock(seconds: number) {
  const cs = Math.round(seconds * 100)
  const two = (value: number) => String(value).padStart(2, '0')
  return two(Math.floor(cs / 6000)) + ':' + two(Math.floor(cs / 100) % 60) + ',' + two(cs % 100)
}

export const streetHud = `
  <div class="metric"><small>Posição</small><strong id="place"></strong><div id="timer"></div></div>
  <canvas id="map" width="300" height="300" aria-label="Rota até o checkpoint atual e o seguinte, com a frente do carro para cima"></canvas>
  <div class="navigation">
    <small id="gate"></small>
    <div id="guide"></div>
    <div id="corner"></div>
  </div>`

export function streetText(r: StreetRace, write: (id: string, text: string) => void) {
  const path = r.path
  const turn = suggest(path, r.gates)
  const goal = checkpoints[r.gates]
  write('place', r.position + 'º / ' + (1 + r.bots.length))
  write('timer', clock(r.time))
  write(
    'gate',
    (r.gates === checkpoints.length - 1
      ? 'Chegada'
      : 'CP ' + Math.min(r.gates + 1, checkpoints.length) + ' / ' + checkpoints.length) +
      ' · ' +
      Math.max(0, Math.ceil(remaining(path, r.gates) - gateRadius)) +
      ' m',
  )
  const finish = path.next === goal && r.gates === checkpoints.length - 1
  write('guide', finish ? 'Chegada' : 'Rota ' + arrows[turn] + ' ' + directions[turn])
  write(
    'corner',
    finish
      ? ''
      : path.left <= radius
        ? 'Cruzamento'
        : 'Esquina em ' + Math.ceil(path.left - radius) + ' m',
  )
  const map = document.getElementById('map') as HTMLCanvasElement
  drawMap(map.getContext('2d')!, r)
}

export function drawMap(c: CanvasRenderingContext2D, r: StreetRace) {
  const center = c.canvas.width / 2
  const colHere = r.pos.x / span
  const rowHere = r.pos.z / span
  const p = { ...r.path }
  let extent = 2.25
  // Leave p at the gate so the preview starts with the same approach heading.
  function leg(index: number) {
    const goal = checkpoints[index]
    const nodes: number[] = []
    if (goal === undefined) return nodes
    for (let i = 0; i < size * 2 + 2; i++) {
      nodes.push(p.next)
      extent = Math.max(extent, Math.hypot(col(p.next) - colHere, row(p.next) - rowHere))
      if (p.next === goal) break
      const turn = suggest(p, index)
      p.next = exit(p, turn)
      p.dir = heading(p, turn)
    }
    return nodes
  }
  const current = leg(r.gates)
  const preview = leg(r.gates + 1)
  const block = (center - 20) / extent
  const x = (i: number) => (i - colHere) * block
  const z = (i: number) => (i - rowHere) * block
  c.clearRect(0, 0, c.canvas.width, c.canvas.height)
  c.save()
  c.translate(center, center)
  // Rotate the city opposite the car's nose, even between cardinal headings.
  c.save()
  c.rotate(-r.pos.angle)
  c.lineCap = 'round'
  c.lineWidth = Math.min(7, block * 0.18)
  c.strokeStyle = '#a8a1c799'
  c.beginPath()
  for (let i = 0; i < size; i++) {
    c.moveTo(x(i), z(0))
    c.lineTo(x(i), z(size - 1))
    c.moveTo(x(0), z(i))
    c.lineTo(x(size - 1), z(i))
  }
  c.stroke()
  function route(nodes: number[], ahead: boolean) {
    if (!nodes.length) return
    c.beginPath()
    if (!ahead) c.moveTo(0, 0)
    for (const n of nodes) c.lineTo(x(col(n)), z(row(n)))
    c.lineJoin = 'round'
    c.lineWidth = ahead ? 6 : 10
    c.strokeStyle = ahead ? '#a6edff' : '#5cf4ff'
    c.setLineDash(ahead ? [7, 12] : [])
    c.stroke()
  }
  route(preview, true)
  route(current, false)
  for (const b of r.bots) {
    // Pin distant rivals to the rim at their bearing from the player.
    const dx = x(b.pos.x / span)
    const dz = z(b.pos.z / span)
    const scale = Math.max(1, Math.hypot(dx, dz) / (center - 10))
    c.fillStyle = b.marker
    c.beginPath()
    c.arc(dx / scale, dz / scale, 7, 0, Math.PI * 2)
    c.fill()
  }
  function ring(n: number | undefined, radius: number, color: string) {
    if (n === undefined) return
    c.beginPath()
    c.arc(x(col(n)), z(row(n)), radius, 0, Math.PI * 2)
    // Cut out the street and route so the ring stays hollow at small sizes.
    c.globalCompositeOperation = 'destination-out'
    c.fill()
    c.globalCompositeOperation = 'source-over'
    c.strokeStyle = '#080617'
    c.lineWidth = 10
    c.stroke()
    c.strokeStyle = color
    c.lineWidth = 6
    c.stroke()
  }
  ring(preview.at(-1), 11, '#a6edff')
  ring(current.at(-1), 14, '#ffe35f')
  c.restore()
  c.beginPath()
  c.moveTo(0, -16)
  c.lineTo(13, 14)
  c.lineTo(0, 9)
  c.lineTo(-13, 14)
  c.closePath()
  c.fillStyle = 'white'
  c.strokeStyle = '#080617'
  c.lineWidth = 4
  c.stroke()
  c.fill()
  c.restore()
}
