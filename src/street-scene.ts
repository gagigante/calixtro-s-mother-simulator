import * as T from 'three'
import { batch, box, flat, glow, plane, texture } from './models'
import { asphalt } from './scenery'
import { checkpoints, col, curbRadius, gateRadius, radius, row, size, span } from './course'
import type { StreetRace } from './street'
import type { RivalCars } from './rival-cars'
import { finishX, finishZ } from './street-finish'
import type { filmLineup } from './street-camera'
import type { Players } from './world'
import { clamp } from './simulation'

function finishLights() {
  const set = new T.Group()
  const banner = new T.MeshBasicMaterial({
    map: texture(1024, 128, (c) => {
      c.fillStyle = '#150f24'
      c.fillRect(0, 0, 1024, 128)
      c.fillStyle = '#fff6db'
      for (let i = 0; i < 32; i++) {
        if (i >= 8 && i < 24) continue
        for (let j = 0; j < 4; j++) if ((i + j) % 2) c.fillRect(i * 32, j * 32, 32, 32)
      }
      c.textAlign = 'center'
      c.font = 'italic 900 89px sans-serif'
      c.fillText('CHEGADA', 512, 96)
    }),
  })
  plane(set, banner, 18.5, 2.3, 0, 6, 0)
  const post = flat(0x170d28)
  for (const side of [-1, 1]) {
    const color = side < 0 ? 0xff145d : 0x5cf4ff
    const tube = flat(color),
      spill = glow(color, 0.35)
    // Leave the whole street clear for long slides and passing traffic.
    const x = side * 9.25
    box(set, post, 0.36, 7, 0.36, x, 3.5, 0)
    box(set, tube, 0.18, 7, 0.1, x, 3.5, 0.21)
    box(set, tube, 9.25, 0.12, 0.16, x / 2, 4.86, 0)
    plane(set, spill, 4, 12, x, 3.3, 0.3)
    plane(set, spill, 7, 14, x, 0.01, 1, true)
  }
  return batch(set)
}

function junction() {
  const group = new T.Group()
  const surface = texture(1024, 1024, (c) => {
    c.fillStyle = '#201c2d'
    c.fillRect(0, 0, 1024, 1024)
    c.translate(512, 512)
    for (let i = 0; i < 4; i++) {
      c.rotate(Math.PI / 2)
      c.strokeStyle = '#ffa546'
      c.lineWidth = 4
      c.beginPath()
      c.arc(512, 512, 394, Math.PI, Math.PI * 1.5)
      c.stroke()
      c.fillStyle = '#dbd8df'
      for (let x = -108; x < 108; x += 18) c.fillRect(x, 428, 10, 46)
      c.fillRect(-112, 492, 224, 4)
      c.fillStyle = '#fff9'
      for (const x of [-55, 0, 55]) for (let y = 215; y < 420; y += 76) c.fillRect(x, y, 3, 31)
      c.fillStyle = '#ffbe4a'
      c.fillRect(-149, 147, 298, 3)
    }
    c.strokeStyle = '#e6913955'
    c.lineWidth = 2
    for (let i = 0; i < 292; i += 38) {
      c.beginPath()
      c.moveTo(-146 + i, -146)
      c.lineTo(-146, -146 + i)
      c.moveTo(146 - i, 146)
      c.lineTo(146, 146 - i)
      c.stroke()
    }
  })
  plane(group, new T.MeshBasicMaterial({ map: surface }), radius * 2, radius * 2, 0, 0, 0, true)
  const curb = flat(0x454052),
    stripe = flat(0xffb942),
    post = flat(0x231e32),
    signal = flat(0x5cf4ff)
  const tower = new T.MeshBasicMaterial({
    map: texture(256, 512, (c) => {
      c.fillStyle = '#201b37'
      c.fillRect(0, 0, 256, 512)
      for (let y = 0; y < 512; y += 24)
        for (let x = 0; x < 256; x += 16) {
          c.fillStyle = ['#393052', '#19142e', '#ac798a', '#504672', '#ffb388'][
            ((x / 16) * 7 + (y / 24) * 3) % 5
          ]
          c.fillRect(x, y, 12, 14)
        }
    }),
  })
  for (let i = 0; i < 4; i++) {
    const sx = i % 2 ? 1 : -1,
      sz = i < 2 ? 1 : -1
    for (let j = 0; j < 12; j++) {
      const a = ((j + 0.5) * Math.PI) / 24
      const x = sx * (radius - curbRadius * Math.sin(a)),
        z = sz * (radius - curbRadius * Math.cos(a))
      box(group, j % 2 ? curb : stripe, 3.7, 0.64, 0.38, x, 0.29, z).rotation.y = a * sx * sz
    }
    box(group, post, 0.25, 8, 0.25, sx * 19, 4, sz * 19)
    box(group, signal, 0.44, 2, 0.44, sx * 19, 7, sz * 19)
    box(group, tower, 14, 20, 14, sx * 29, 10, sz * 29)
    box(group, signal, 14.2, 0.22, 14.2, sx * 29, 6, sz * 29)
  }
  return batch(group)
}

export function marker(text: string, bg: string) {
  const map = texture(512, 192, (c) => {
    c.fillStyle = bg
    c.beginPath()
    c.moveTo(0, 0)
    c.lineTo(512, 0)
    c.lineTo(489, 130)
    c.lineTo(292, 130)
    c.lineTo(256, 184)
    c.lineTo(220, 130)
    c.lineTo(0, 130)
    c.fill()
    c.fillStyle = '#09091b'
    c.font = 'italic 900 90px sans-serif'
    c.textAlign = 'center'
    c.fillText(text, 256, 98, 440)
  })
  return new T.Sprite(new T.SpriteMaterial({ map, depthWrite: false, fog: false }))
}

// A bounded strip per rear tyre shows the actual line through a slide.
// Positions are in city space so a turning camera cannot move old marks.
function skidMarks() {
  const segments = 512
  const geo = new T.BufferGeometry()
  const vertices = new T.BufferAttribute(new Float32Array(segments * 12 * 3), 3)
  geo.setAttribute('position', vertices)
  const mesh = new T.Mesh(
    geo,
    new T.MeshBasicMaterial({
      color: 0x090711,
      side: T.DoubleSide,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    }),
  )
  mesh.frustumCulled = false
  const previous: (StreetRace['pos'] | undefined)[] = []
  let cursor = 0
  function reset() {
    geo.setDrawRange(0, 0)
    previous.length = 0
    cursor = 0
  }
  reset()
  function update(index: number, at?: StreetRace['pos']) {
    const last = previous[index]
    if (last && at) {
      const length = Math.hypot(at.x - last.x, at.z - last.z)
      if (length < 0.25) return
      if (length < 8) {
        let i = (cursor++ % segments) * 12
        for (const tyre of [-0.75, 0.75]) {
          for (const index of [0, 1, 2, 2, 1, 3]) {
            const p = index < 2 ? last : at
            const x = tyre + (index % 2 ? 0.1 : -0.1)
            const sin = Math.sin(p.angle),
              cos = Math.cos(p.angle)
            vertices.setXYZ(i++, p.x + x * cos - 1.33 * sin, 0.012, p.z + x * sin + 1.33 * cos)
          }
        }
        vertices.needsUpdate = true
        geo.setDrawRange(0, Math.min(segments, cursor) * 12)
      }
    }
    previous[index] = at
  }
  return { mesh, update, reset }
}

export class StreetScene {
  root = new T.Group()
  private city = new T.Group()
  private marks = skidMarks()
  private lights = finishLights()
  private featured?: T.Group
  private traffic = new Map<object, T.Group>()
  private returning = new Set<object>()
  private rivals: ReturnType<RivalCars['get']>[] = []
  private tags: T.Sprite[] = []
  private labels: { tag: T.Sprite; view: T.Vector3 }[] = []
  private gates = checkpoints.map((n, i) => {
    const final = i === checkpoints.length - 1
    const group = new T.Group()
    group.position.set(col(n) * span, 0, row(n) * span)
    const tag = marker(final ? 'CHEGADA' : 'CP ' + (i + 1), final ? '#ffe263' : '#5cf4ff')
    tag.position.y = 8
    tag.scale.set(20, 7.5, 1)
    group.add(tag)
    const mat = flat(final ? 0xffe263 : 0x5cf4ff)
    const ring = new T.Mesh(new T.RingGeometry(gateRadius - 1, gateRadius, 64), mat)
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.04
    group.add(ring)
    return group
  })
  private segments: { x: number; z: number; angle: number; index: number }[] = []
  private tiles: T.Group[][] = [[], [], [], []]
  private last = ''
  private asphalt = asphalt()
  constructor(
    race: StreetRace,
    private templates: T.Group[],
    private pieces: T.Group[],
    private models: RivalCars,
    private players: Players,
  ) {
    const crossroads = junction()
    const length = span - 2 * radius
    const geo = new T.PlaneGeometry(17, length)
    for (let i = 0; i < 4; i++)
      geo.attributes.uv.setXY(i, geo.attributes.position.getX(i), geo.attributes.position.getY(i))
    const road = new T.Mesh(geo, this.asphalt)
    road.rotation.x = -Math.PI / 2
    const barrier = new T.Group()
    const stripes = [flat(0xff165e), flat(0xf9e6cc)]
    for (let i = -8; i < 8; i++) box(barrier, stripes[Math.abs(i % 2)], 1, 1.25, 0.6, i + 0.5, 0.6, 0)
    batch(barrier)
    for (let i = 0; i < size; i++)
      for (let j = 0; j < size; j++) {
        const x = i * span,
          z = j * span
        const cross = crossroads.clone()
        cross.position.set(x, 0, z)
        this.city.add(cross)
        for (const horizontal of [false, true]) {
          const angle = horizontal ? -Math.PI / 2 : 0
          const dx = horizontal ? 1 : 0,
            dz = 1 - dx
          const k = horizontal ? i : j
          if (k === 0 || k === size - 1) {
            const wall = barrier.clone()
            const d = k === 0 ? -radius : radius
            wall.position.set(x + dx * d, 0, z + dz * d)
            wall.rotation.y = angle
            this.city.add(wall)
          }
          if (k === size - 1) continue
          const strip = road.clone()
          strip.position.set(x + (dx * span) / 2, 0, z + (dz * span) / 2)
          strip.rotation.order = 'YXZ'
          strip.rotation.y = angle
          this.city.add(strip)
          for (let d = radius + 12; d < span - radius; d += 24)
            this.segments.push({ x: x + dx * d, z: z + dz * d, angle, index: this.segments.length % 4 })
        }
      }
    const ground = flat(0x231e32)
    plane(this.root, ground, 4000, 4000, 1100, -0.14, 1100, true)
    this.root.add(this.city, ...this.gates, this.marks.mesh, this.lights)
    race.bots.forEach((bot) => {
      const tag = marker(bot.name.toUpperCase(), bot.marker)
      this.labels.push({ tag, view: new T.Vector3() })
      this.tags.push(tag)
      this.root.add(tag)
    })
  }
  reset() {
    if (this.featured) this.root.remove(this.featured)
    this.featured = undefined
    for (const c of this.traffic.values()) this.root.remove(c)
    this.traffic.clear()
    this.returning.clear()
    for (const car of this.rivals) this.root.remove(car.node)
    this.rivals.length = 0
    this.marks.reset()
  }
  update(
    r: StreetRace,
    fog: T.Color,
    angle: number,
    quality = 1,
    still = false,
    lineup?: ReturnType<typeof filmLineup>,
  ) {
    this.lights.visible = !!lineup
    if (lineup && r.turn) {
      const heading = Math.round(r.turn.heading / (Math.PI / 2)) * (Math.PI / 2)
      this.lights.position.set(
        finishX + radius * Math.sin(heading),
        0,
        finishZ - radius * Math.cos(heading),
      )
      this.lights.rotation.y = -heading
    }
    const time = still ? undefined : r.time + r.finishAge
    this.marks.mesh.visible = !lineup?.still
    this.marks.update(0, Math.abs(r.slideAngle) >= 0.16 || Math.abs(r.vx) >= 6 ? r.pos : undefined)
    const x = lineup ? finishX : r.pos.x
    const z = lineup ? finishZ : r.pos.z
    const sin = Math.sin(angle),
      cos = Math.cos(angle)
    this.root.rotation.y = angle
    this.root.position.set(r.x - x * cos - z * sin, 0, x * sin - z * cos)
    this.asphalt.uniforms.dark.value = 0.72
    this.asphalt.uniforms.fogTint.value.copy(fog)
    const key = Math.round(x / 32) + ',' + Math.round(z / 32)
    if (this.last !== key) {
      this.last = key
      const count = [0, 0, 0, 0]
      for (const o of this.city.children)
        o.visible = Math.hypot(o.position.x - x, o.position.z - z) < 510
      for (const s of this.segments) {
        if ((s.x - x) ** 2 + (s.z - z) ** 2 > 345 ** 2) continue
        const k = s.index,
          j = count[k]++
        if (!this.tiles[k][j]) {
          const tile = this.pieces[k].clone()
          this.tiles[k].push(tile)
          this.root.add(tile)
        }
        const tile = this.tiles[k][j]
        tile.visible = true
        tile.position.set(s.x, 0, s.z)
        tile.rotation.y = s.angle
      }
      this.tiles.forEach((list, k) => list.slice(count[k]).forEach((o) => (o.visible = false)))
    }
    this.gates.forEach((g, i) => (g.visible = i === r.gates))
    if (!this.rivals.length) {
      this.rivals = r.bots.map((b) => this.models.get(b.model))
      for (const car of this.rivals) this.root.add(car.node)
    }
    for (const car of r.cars) {
      const dx = car.pos.x - x,
        dz = car.pos.z - z
      // Let the camera frustum handle nearby traffic throughout the handbrake turn.
      const visible = dx * dx + dz * dz < 310 ** 2
      let obj = this.traffic.get(car)
      if (!obj && !visible) continue
      if (!obj) {
        obj = this.templates[car.color * 3 + car.model].clone()
        this.root.add(obj)
        this.traffic.set(car, obj)
      }
      obj.visible = visible
      if (!visible) this.returning.delete(car)
      else {
        obj.position.set(car.pos.x, 0, car.pos.z)
        obj.rotation.y = -car.pos.angle
        if (lineup) this.routeAroundLineup(car, obj, dx, dz)
      }
    }
    const detail = [10, 14, 20][quality]
    let featured: T.Group | undefined
    r.bots.forEach((b, i) => {
      const { node, update } = this.rivals[i]
      const tag = this.tags[i]
      const at = b.pos
      if (b.turn) this.marks.update(i + 1, b.speed > 2 && Math.abs(b.skew) > 0.16 ? at : undefined)
      const d = Math.hypot(at.x - x, at.z - z)
      tag.visible = !r.finished && !b.turn && d < 145
      tag.position.set(at.x, 2.05, at.z)
      node.visible = d < 310
      if (!node.visible) return
      // The close-up may upgrade the mesh, never the driver's pose.
      if (
        quality &&
        lineup &&
        typeof b.model !== 'number' &&
        (b === lineup.subject || b === lineup.next)
      ) {
        const full = this.players.get(b.model)
        if (full?.prepare() === 'ready' && b === lineup.subject) {
          featured = full.node
          full.flare.opacity = 0
          full.lamps.opacity = 0.85
          full.drive(b.wheelDistance / full.node.scale.x, 0, false, 0, 0, b.speed, time)
          featured.position.set(at.x, 0, at.z)
          featured.rotation.set(0, -at.angle, 0)
          node.visible = false
          return
        }
      }
      node.position.set(at.x, 0, at.z)
      node.rotation.y = -at.angle
      update(b, lineup && b.turn ? 0 : d, detail, time)
    })
    if (featured !== this.featured) {
      if (this.featured) this.root.remove(this.featured)
      if (featured) this.root.add(featured)
      this.featured = featured
    }
  }

  // Divert approaching traffic before the parked cars. Civilians already
  // in the junction at the cut continue on their original trajectories.
  private routeAroundLineup(car: StreetRace['cars'][number], node: T.Group, dx: number, dz: number) {
    const heading = (car.path.dir * Math.PI) / 2
    const sin = Math.sin(heading),
      cos = Math.cos(heading)
    const along = dx * sin - dz * cos
    if (along < -radius) {
      this.returning.add(car)
      return
    }
    if (!this.returning.has(car)) return
    const turn = Math.PI * clamp((along + radius) / (2 * radius), 0, 1)
    const back = Math.max(radius, along) - Math.abs(car.x) * Math.sin(turn)
    const across = car.x * Math.cos(turn)
    node.position.set(finishX + across * cos - back * sin, 0, finishZ + across * sin + back * cos)
    node.rotation.y += Math.sign(car.x) * turn
  }

  // Resolve nameplates in camera space. Prioritize the nearer car when
  // several rivals line up. Reserve at most three rows for the starting grid.
  layoutLabels(camera: T.Camera) {
    const halfWidth = 1 / camera.projectionMatrix.elements[0]
    const width = 0.09
    const height = width * 0.375
    this.root.updateMatrix()
    camera.updateMatrixWorld()
    for (const { tag, view } of this.labels) {
      if (!tag.visible) continue
      view.copy(tag.position).applyMatrix4(this.root.matrix).applyMatrix4(camera.matrixWorldInverse)
      if (view.z > -2) {
        tag.visible = false
        continue
      }
      view.x /= -view.z
      view.y /= -view.z
      tag.visible = Math.abs(view.x) + width / 2 < halfWidth
      tag.scale.set(-view.z * width, -view.z * height, 1)
    }
    this.labels.sort((a, b) => b.view.z - a.view.z)
    for (let i = 0; i < this.labels.length; i++) {
      const { tag, view } = this.labels[i]
      if (!tag.visible) continue
      tag.visible = false
      for (let row = 0; row < 3; row++) {
        const y = view.y + row * height * 1.1
        let overlap = false
        for (let j = 0; j < i; j++) {
          const other = this.labels[j]
          if (
            other.tag.visible &&
            Math.abs(other.view.x - view.x) < width &&
            Math.abs(other.view.y - y) < height
          ) {
            overlap = true
            break
          }
        }
        if (overlap) continue
        view.y = y
        tag.center.y = -row * 1.1
        tag.visible = true
        break
      }
    }
  }
}
