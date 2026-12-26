import * as T from 'three'
import { batch, box, disk, matte, plane, texture } from './models'
import { clamp } from './simulation'
import { brink, cornerSpeed, deck, quarterMile, slope, spot, type Touge, type TrackMap } from './maps'
import {
  board,
  cables,
  checkered,
  chevron,
  crossed,
  mix,
  noise,
  paints,
  plant,
  seeded,
  smooth,
  soil,
  surface,
  surfaces,
  sweep,
  type Air,
  type Section,
  type Track,
} from './track-kit'

// The road from Nazaré Paulista down to the reservoir. Heights are above the water.
type Mountain = TrackMap & { touge: Touge }

// A clear morning, with the sun on the right for most of the way.
const morning: Air = {
  haze: new T.Color(0xd3e2ea),
  density: 0.0006,
  sun: new T.Vector3(0.8, 0.56, -0.42).normalize(),
  key: [0xfff0d2, 2.7],
  fill: [0xe4efff, 0.7],
  dome: [0xd3e6ff, 0x7c8455, 1.9],
  reflection: [
    [0, '#3a72b4'],
    [0.3, '#86b0d6'],
    [0.46, '#dfeaf0'],
    [0.5, '#f1f4ee'],
    [0.52, '#66733f'],
    [1, '#262c1c'],
  ],
  glare: '#fffbeaff',
  sky: {
    low: [0.42, 0.62, 0.8],
    high: [0.07, 0.2, 0.46],
    glow: [1, 0.86, 0.6],
    lit: [1, 1, 0.98],
    shade: [0.6, 0.67, 0.74],
    disc: [1, 0.97, 0.86],
  },
  water: {
    level: 0,
    deep: [0.02, 0.075, 0.085],
    near: [0.12, 0.3, 0.52],
    far: [0.56, 0.7, 0.78],
    glint: [1, 0.95, 0.8],
  },
}

const pavement = `
  uniform vec3 lines; uniform vec4 woods;
  float under(vec2 r,float z){return smoothstep(r.x-10.,r.x+30.,z)*(1.-smoothstep(r.y-30.,r.y+10.,z));}
  void main(){
    float x=v.x,z=v.y;
    float grit=texture2D(grain,v*.31).r;
    float worn=texture2D(grain,v*vec2(.021,.0016)).r;
    float stain=texture2D(grain,v*vec2(.006,.0045)+.37).r;
    // The shoulders are older and paler than the two lanes, and earth washes over their edges.
    float old=smoothstep(3.8,4.3,abs(x));
    vec3 c=mix(vec3(.118,.12,.125),vec3(.2,.198,.196),worn*.7+grit*.3);
    c=mix(c,vec3(.27,.256,.23)*(.72+.5*worn),old*.7);
    c*=.78+.4*stain+(grit-.5)*.32;
    c*=1.-.17*band(abs(abs(x)-1.925)-.86,.34);
    vec2 patchCell=floor(vec2((x+7.7)/3.85,z/9.));
    float repair=step(.88,fract(sin(dot(patchCell,vec2(41.3,289.1)))*4373.));
    c*=1.-.3*repair;
    float crack=texture2D(grain,v*vec2(.034,.02)+.11).r;
    c*=1.-.5*band(crack-.5,.01)*(.25+.75*old);
    c=mix(c,vec3(.3,.2,.115)*(.7+.6*grit),smoothstep(6.5,8.,abs(x)+(stain-.5)*2.)*.75);
    float paint=.66+.34*grit;
    c=mix(c,vec3(.9,.56,.05),.92*paint*band(abs(x)-.15,.06));
    c=mix(c,vec3(.86,.86,.82),.85*paint*band(abs(x)-3.85,.07));
    float line=max(checks(lines.x),checks(lines.z));
    float strip=max(step(abs(z-lines.x-1.),.96),step(abs(z-lines.z-1.),.96));
    c=mix(c,mix(vec3(.025),vec3(.88,.88,.84),line),strip*step(abs(x),7.7));
    c=mix(c,vec3(.95,.55,.06),step(abs(z-lines.y),.45)*step(abs(x),7.7)*paint);
    // Sun and leaves share the road under the trees.
    float leaves=texture2D(grain,v*vec2(.0125,.0095)+.2).r*.45+texture2D(grain,v*vec2(.034,.026)).r*.33+texture2D(grain,v*.09).r*.22;
    float shade=max(under(woods.xy,z),under(woods.zw,z));
    float light=mix(1.3,mix(.5,1.22,smoothstep(.4,.72,leaves)),shade);
    c*=light;
    vec3 view=normalize(cameraPosition-world);
    float sheen=pow(max(0.,normalize(view+sun).y),30.)*(.45+.55*worn);
    c+=haze*sheen*.1*(1.-shade*.7);
    gl_FragColor=vec4(veil(c),1.);
    #include <colorspace_fragment>
  }`

// From 0 to 1 between two distances, with soft ends.
const within = (s: number, from: number, to: number, ease: number) =>
  smooth((s - from) / ease) * (1 - smooth((s - to) / ease))
const wooded = (map: Mountain, s: number) =>
  Math.max(...map.touge.woods.map(([from, to]) => within(s, from - 20, to - 20, 40)))
// How far the land falls away on one side of the road, from hillside to ravine. Outside every bend it
// always does. The left looks over the reservoir, except inside a bend.
function drop(map: Mountain, s: number, side: number) {
  const left = map.bends.filter(([, , turn]) => turn < 0)
  if (side > 0)
    return Math.max(...left.map(([from, length]) => within(s, from - 25, from + length + 45, 40)))
  const hill = left.map(([from, length]) => within(s, from + 25, from + length - 40, 40))
  return smooth((s - 60) / 80) * (1 - Math.max(...hill))
}
// Where nothing tall may stand: a car leaves the road here, or the reservoir is in view.
const lookouts = [
  [850, 1330],
  [2590, 3900],
]
function clearing(map: Mountain, s: number, side: number) {
  if (side < 0 && lookouts.some(([from, to]) => s > from && s < to)) return true
  return map.bends.some(
    ([from, length, turn]) => side === -Math.sign(turn) && s > from + 10 && s < from + length + 40,
  )
}

type Place = { d: number; level: number; open: number; right: number; wood: number }
// Wooded land reaching into the reservoir: centre, reach and height.
const peninsulas = [
  [-330, -930, 190, 62, 30],
  [-190, -1350, 90, 120, 19],
  [205, -2790, 150, 60, 24],
  [60, -2420, 120, 90, 28],
  [420, -3120, 60, 85, 13],
]
const bed = -13
function relief({ d, level, open, right }: Place, x: number, z: number) {
  const e = d - brink
  const fine = noise(x / 75, z / 75),
    broad = noise(x / 210 + 7, z / 210),
    vast = noise(x / 520 + 3, z / 520)
  // A red bank where the road was cut into the hill, then pasture and mountains.
  const hill =
    level -
    0.2 +
    smooth((e - 0.6) / 9) * (1.6 + 4.6 * fine) +
    smooth((e - 7) / 130) * (12 + 34 * broad) +
    smooth((e - 110) / 600) * (50 + 150 * vast)
  // Within reach of a falling car the slope is exactly the one it slides down.
  const down = level - 0.12 - slope(Math.max(0, e)) * (1 + (fine - 0.5) * 0.4 * smooth((e - 30) / 60))
  // On the right the ravine climbs again. On the left it ends in the reservoir.
  const climb =
    smooth((e - 38) / 120) * (slope(Math.max(0, e)) + 8 + 30 * broad) +
    smooth((e - 150) / 600) * (50 + 150 * vast)
  const far = smooth((e - 640 - 300 * noise(x / 330, z / 330)) / 480) * (90 + 190 * vast)
  let lake = Math.max(bed, down) + far
  for (const [px, pz, rx, rz, top] of peninsulas) {
    const k = ((x - px) / rx) ** 2 + ((z - pz) / rz) ** 2
    if (k < 5) lake = Math.max(lake, bed + (top - bed) * Math.exp(-k) * (0.86 + 0.28 * fine))
  }
  // Away from the road the left always reaches the water.
  const falling = mix(mix(open, 1, smooth((e - 25) / 70)), open, right)
  return mix(hill, mix(lake, down + climb, right), falling)
}

// The house by the finish stands on level ground.
const house = { s: 3215, u: 33 }
function survey(map: Mountain) {
  const step = 8
  const stops = Array.from({ length: Math.ceil((map.end + 1300) / step) }, (_, i) => {
    const s = i * step - 400
    const { x, z, yaw } = spot(map, s)
    const [level, left, right] = [deck(map, s)!, drop(map, s, -1), drop(map, s, 1)]
    return { x, z, cos: Math.cos(yaw), sin: -Math.sin(yaw), level, left, right, wood: wooded(map, s) }
  })
  const home = spot(map, house.s, house.u)
  const floor = deck(map, house.s)! + 1.1
  // The nearest stretch of road decides, without a seam where two of them are equally close.
  function near(x: number, z: number): Place {
    let sum = 0,
      closest = Infinity,
      level = 0,
      open = 0,
      right = 0,
      wood = 0
    for (const o of stops) {
      const dx = x - o.x,
        dz = z - o.z
      const q = dx * dx + dz * dz + 1
      if (q < closest) closest = q
      const w = 1 / (q * q * q)
      const side = smooth(0.5 + (0.5 * (dx * o.cos + dz * o.sin)) / Math.sqrt(q))
      sum += w
      level += w * o.level
      open += w * mix(o.left, o.right, side)
      right += w * side
      wood += w * o.wood
    }
    const d = Math.sqrt(closest)
    return { d, level: level / sum, open: open / sum, right: right / sum, wood: wood / sum }
  }
  function height(place: Place, x: number, z: number) {
    const yard = 1 - smooth((Math.hypot(x - home.x, z - home.z) - 15) / 14)
    return mix(relief(place, x, z), floor, yard)
  }
  // The same land seen from the road, exact up to the verge.
  function beside(s: number, u: number) {
    const p = spot(map, s, u)
    const side = Math.sign(u)
    const exact = {
      d: Math.abs(u),
      level: deck(map, s)!,
      open: drop(map, s, side),
      right: side > 0 ? 1 : 0,
      wood: wooded(map, s),
    }
    const h = height(exact, p.x, p.z)
    const t = smooth((Math.abs(u) - 14) / 11)
    return { ...p, wood: exact.wood, h: t ? mix(h, height(near(p.x, p.z), p.x, p.z), t) : h }
  }
  return { near, height, beside, home, floor }
}
type Survey = ReturnType<typeof survey>

// Share of the land under trees, away from the forest by the road.
const patch = (x: number, z: number) => smooth((noise(x / 150 + 4, z / 150) - 0.44) * 5)

const tones = {
  pasture: new T.Color(0x8d9a3e),
  dry: new T.Color(0xc9ab5a),
  forest: new T.Color(0x39531f),
  earth: new T.Color(0xa35c36),
  sand: new T.Color(0xb98f62),
}
function shade(c: T.Color, x: number, z: number, h: number, wood: number, steep: number, bank: number) {
  c.copy(tones.pasture).lerp(tones.dry, smooth(noise(x / 48, z / 60) * 1.5 - 0.15))
  c.lerp(tones.forest, Math.max(wood, patch(x, z) * 0.85))
  c.lerp(tones.earth, bank * smooth((steep - 0.3) * 2.6) * (0.9 - 0.45 * wood))
  c.lerp(tones.sand, smooth((2.2 - h) / 2.4))
}

// Lines of a grid that is fine by the road and coarse near the horizon.
function rule(from: number, to: number, low: number, high: number, step: number) {
  const list: number[] = []
  for (let v = from; v <= to; v += step) list.push(v)
  for (let v = from, gap = step; v > low;) list.unshift((v -= gap = Math.min(130, gap * 1.28)))
  for (let v = list.at(-1)!, gap = step; v < high;) list.push((v += gap = Math.min(130, gap * 1.28)))
  return list
}
function terrain(map: Mountain, { near, height, beside }: Survey) {
  const root = new T.Group()
  const skin = soil()
  const c = new T.Color()
  const add = (
    rows: number,
    columns: number,
    at: (i: number, j: number) => { x: number; y: number; z: number; wood: number; bank: number },
    // Vertices tucked under a neighbouring piece once the light has been worked out.
    tuck: (i: number, j: number) => number,
    mirrored = false,
  ) => {
    const position: number[] = [],
      uv: number[] = [],
      index: number[] = []
    const kinds: [number, number][] = []
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < columns; j++) {
        const { x, y, z, wood, bank } = at(i, j)
        position.push(x, y, z)
        uv.push(x / 9, z / 9)
        kinds.push([wood, bank])
        if (!i || !j) continue
        const a = i * columns + j
        const quad = [a, a - columns, a - 1, a - 1, a - columns, a - columns - 1]
        // Every triangle faces up, whichever way its piece was laid out.
        index.push(...(mirrored ? quad.reverse() : quad))
      }
    const geo = surface(position, uv, index)
    const { normal } = geo.attributes
    const color: number[] = []
    kinds.forEach(([wood, bank], k) => {
      const [x, y, z] = position.slice(k * 3, k * 3 + 3)
      shade(c, x, z, y, wood, Math.sqrt(1 / Math.max(0.05, normal.getY(k)) ** 2 - 1), bank)
      color.push(c.r, c.g, c.b)
      geo.attributes.position.setY(k, y - tuck(Math.floor(k / columns), k % columns))
    })
    geo.setAttribute('color', new T.Float32BufferAttribute(color, 3))
    geo.computeBoundingSphere()
    root.add(new T.Mesh(geo, skin))
  }

  const across = rule(-170, 920, -1700, 2400, 13)
  const along = rule(-3560, 190, -4800, 900, 13)
  // Pieces of a few rows each, so what lies behind the camera is skipped.
  const chunk = 40
  for (let start = 0; start < along.length - 1; start += chunk) {
    const rows = along.slice(start, start + chunk + 1)
    const depth = new Float32Array(rows.length * across.length)
    add(
      rows.length,
      across.length,
      (i, j) => {
        const [x, z] = [across[j], rows[i]]
        const place = near(x, z)
        depth[i * across.length + j] = 3.4 * (1 - smooth((place.d - 15) / 11))
        const wood = place.wood * (1 - smooth((place.d - 130) / 120))
        return { x, y: height(place, x, z), z, wood, bank: 1 - smooth((place.d - 20) / 20) }
      },
      (i, j) => depth[i * across.length + j],
    )
  }
  const strip = [7.8, 8.4, 9.1, 10.2, 12, 14.5, 17.5, 21, 25, 29, 33]
  for (const side of [-1, 1])
    for (let from = -240; from < map.end + 560; from += 240)
      add(
        41,
        strip.length,
        (i, j) => {
          const { x, z, h, wood } = beside(from + i * 6, side * strip[j])
          // The verge meets the edge of the asphalt.
          const y = j ? h : deck(map, from + i * 6)! - 0.05
          return { x, y, z, wood, bank: j > 1 ? 1 : 0.2 }
        },
        (_, j) => (j === strip.length - 1 ? 5 : 0),
        side > 0,
      )
  return root
}

const leafy = (
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  light: number,
  hue: number,
) => {
  c.fillStyle = `hsl(${hue},${46 - light * 8}%,${10 + light * 27}%)`
  c.beginPath()
  c.ellipse(x, y, r, r * 0.55, x * y, 0, 7)
  c.fill()
}
export const art = {
  // A round crown of clumps, lit from above, over a pale trunk.
  tree: () =>
    texture(320, 416, (c) => {
      const rand = seeded(61)
      c.strokeStyle = '#75654e'
      c.lineCap = 'round'
      c.lineWidth = 13
      c.beginPath()
      c.moveTo(160, 416)
      c.quadraticCurveTo(150, 330, 164, 210)
      c.stroke()
      c.lineWidth = 6
      for (const [x, y] of [
        [70, 190],
        [250, 170],
        [110, 110],
        [215, 95],
      ]) {
        c.beginPath()
        c.moveTo(158, 300)
        c.quadraticCurveTo(158, 235, x, y)
        c.stroke()
      }
      const clumps = Array.from({ length: 34 }, () => {
        const a = rand() * 7,
          k = Math.sqrt(rand())
        return [160 + Math.cos(a) * k * 118, 140 + Math.sin(a) * k * 98, 26 + rand() * 24]
      }).sort((a, b) => b[1] - a[1])
      for (const [x, y, r] of clumps)
        for (let i = 0; i < 95; i++) {
          const a = rand() * 7,
            k = Math.sqrt(rand())
          const up = 0.5 - (Math.sin(a) * k) / 2
          const light = clamp(up * 0.75 + (1 - y / 270) * 0.35 + rand() * 0.2 - 0.12, 0, 1)
          leafy(
            c,
            x + Math.cos(a) * k * r * 1.2,
            y + Math.sin(a) * k * r,
            3 + rand() * 5,
            light,
            78 + rand() * 26,
          )
        }
    }),
  // Round clumps side by side, down to the ground.
  bush: () =>
    texture(256, 160, (c) => {
      const rand = seeded(23)
      for (const [x, y, r] of [
        [52, 118, 44],
        [204, 120, 42],
        [96, 84, 50],
        [160, 78, 54],
        [128, 122, 58],
      ])
        for (let i = 0; i < 420; i++) {
          const a = rand() * 7,
            k = Math.sqrt(rand())
          const light = clamp(0.62 - Math.sin(a) * k * 0.42 - rand() * 0.25, 0, 1)
          leafy(
            c,
            x + Math.cos(a) * k * r,
            y + Math.sin(a) * k * r,
            3 + rand() * 5,
            light,
            74 + rand() * 30,
          )
        }
    }),
  // Long blades, dry at the tips.
  tuft: () =>
    texture(256, 128, (c) => {
      const rand = seeded(71)
      c.lineCap = 'round'
      for (let i = 0; i < 210; i++) {
        const x = 24 + rand() * 208,
          lean = (rand() - 0.5) * 74,
          tall = 44 + rand() * 78
        c.strokeStyle = `hsl(${42 + rand() * 26},${30 + rand() * 16}%,${32 + rand() * 26}%)`
        c.lineWidth = 2 + rand() * 2.4
        c.beginPath()
        c.moveTo(x, 130)
        c.quadraticCurveTo(x + lean * 0.2, 128 - tall * 0.7, x + lean, 128 - tall)
        c.stroke()
      }
    }),
  // Seen from below, with the sky in the gaps.
  canopy: () =>
    texture(256, 256, (c) => {
      const rand = seeded(37)
      for (let i = 0; i < 2300; i++) {
        const a = rand() * 7,
          k = Math.sqrt(rand()) * 124
        const x = 128 + Math.cos(a) * k,
          y = 128 + Math.sin(a) * k
        if (noise(x / 30, y / 30) < 0.36 + (k / 124) ** 3 * 0.3) continue
        leafy(c, x, y, 3 + rand() * 6, rand() * 0.75, 74 + rand() * 24)
      }
    }),
  banana: () =>
    texture(256, 256, (c) => {
      const rand = seeded(12)
      c.fillStyle = '#7f8a45'
      c.fillRect(119, 120, 18, 136)
      for (let i = 0; i < 13; i++) {
        const lean = -1 + (i / 12) * 2 + (rand() - 0.5) * 0.2
        c.save()
        c.translate(128, 128)
        c.rotate(lean * 1.9)
        c.fillStyle = `hsl(${76 + rand() * 16},58%,${26 + rand() * 18}%)`
        c.beginPath()
        c.moveTo(0, 0)
        c.bezierCurveTo(-26, -36, -20, -92, 0, -122)
        c.bezierCurveTo(20, -92, 26, -36, 0, 0)
        c.fill()
        c.fillStyle = '#c3cf73'
        c.fillRect(-1.5, -116, 3, 116)
        c.restore()
      }
    }),
}

const upright = new T.Vector3(0, 1, 0)
function garden(map: Mountain, { near, height, beside, home, floor }: Survey) {
  const rand = seeded(2036)
  const kinds = {
    tree: { art: art.tree, geo: crossed(1.3) },
    bush: { art: art.bush, geo: crossed(0.62) },
    tuft: { art: art.tuft, geo: crossed(0.5) },
    canopy: { art: art.canopy, geo: crossed(0.8) },
    banana: { art: art.banana, geo: crossed(1) },
  }
  type Kind = keyof typeof kinds
  const list = new Map<Kind, { pose: T.Matrix4; tint: T.Color }[]>()
  const put = (
    kind: Kind,
    x: number,
    y: number,
    z: number,
    size: number,
    tint: T.Color,
    tilt?: T.Euler,
  ) => {
    const turn = tilt
      ? new T.Quaternion().setFromEuler(tilt)
      : new T.Quaternion().setFromAxisAngle(upright, rand() * 3)
    const pose = new T.Matrix4().compose(new T.Vector3(x, y, z), turn, new T.Vector3(size, size, size))
    if (!list.has(kind)) list.set(kind, [])
    list.get(kind)!.push({ pose, tint })
  }
  const green = (light = 0.5) =>
    new T.Color().setHSL(0.13 + rand() * 0.12, 0.2 + rand() * 0.2, light + rand() * 0.22)
  // Height is what the slope hides plus a little, where the view must stay open.
  const tree = (s: number, side: number, e: number, size: number, light?: number) => {
    const { x, z, h } = beside(s, side * (brink + e))
    if (h < 1) return
    const tall = clearing(map, s, side) ? Math.min(size, (deck(map, s)! - h + 1) / 1.25) : size
    if (tall < 2.2) return
    put('tree', x, h - 0.4, z, tall, green(light))
  }
  for (const [from, to] of map.touge.woods)
    for (const side of [-1, 1]) {
      for (let s = from; s < to; s += 3.6) tree(s, side, 3.2 + rand() * 3.4, 9 + rand() * 5, 0.46)
      for (let s = from; s < to; s += 1.7) tree(s, side, 7 + rand() ** 1.5 * 95, 8 + rand() * 6, 0.4)
      // Branches that meet over the road.
      for (let s = from; s < to; s += 5.5) {
        if (clearing(map, s, side)) continue
        const u = 3.2 + rand() * 5.5
        const p = spot(map, s + rand() * 4, side * u)
        const tilt = new T.Euler((rand() - 0.5) * 0.4, rand() * 3, side * (rand() - 0.2) * 0.5, 'YXZ')
        const y = deck(map, s)! + 9.4 - u * 0.42 + rand() * 1.6
        put('canopy', p.x, y, p.z, 7 + rand() * 3, green(0.42), tilt)
      }
    }
  for (let s = -160; s < map.end + 400; s += 2.3)
    for (const side of [-1, 1]) {
      const wild = wooded(map, s) > 0.5
      const falling = drop(map, s, side) > 0.4
      const size = (wild && !falling ? 2 : 1.1) + rand() * 1.3
      const e = 0.2 + size * 0.5 + rand() ** 1.6 * (falling ? 4 : 8)
      // The wall of the lookout stands here.
      if (side < 0 && s > 845 && s < 950) continue
      const { x, z, h } = beside(s, side * (brink + e))
      if (Math.hypot(x - home.x, z - home.z) < 13) continue
      put(wild || rand() < 0.12 ? 'bush' : 'tuft', x, h - 0.12, z, size, green(0.66))
    }
  // Lone trees in the pasture, clumps on the slopes and forest on the hills.
  for (let i = 0; i < 900; i++) {
    const s = 660 + rand() * 3300
    const side = rand() < 0.5 ? -1 : 1
    const e = 9 + rand() ** 1.6 * 190
    const p = spot(map, s, side * (brink + e))
    if (wooded(map, s) > 0.3 || Math.hypot(p.x - home.x, p.z - home.z) < 21) continue
    if (near(p.x, p.z).d < brink + 7) continue
    if (patch(p.x, p.z) > 0.35 || rand() < 0.13) tree(s, side, e, 4.5 + rand() * 5, 0.56)
  }
  for (let i = 0; i < 9000 && (list.get('tree')?.length ?? 0) < 3600; i++) {
    const x = -1250 + rand() * 3100,
      z = 350 - rand() * 4700
    const place = near(x, z)
    if (place.d < 120) continue
    const h = height(place, x, z)
    const shore = place.right < 0.5 && h < 34
    if (h < 1.6 || (!shore && patch(x, z) < 0.4)) continue
    put('tree', x, h - 0.8, z, 11 + rand() * 10, green(0.46))
  }
  for (let i = 0; i < 16; i++) {
    const a = 0.4 + rand() * 2.6,
      r = 11 + rand() * 6
    put(
      'banana',
      home.x + Math.cos(a) * r,
      floor - 0.2,
      home.z - Math.sin(a) * r,
      4 + rand() * 2,
      green(0.72),
    )
  }
  const stands = [...list].map(([kind, items]) => {
    // In random order, so drawing only the first part thins all of it evenly.
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1))
      ;[items[i], items[j]] = [items[j], items[i]]
    }
    const { art, geo } = kinds[kind]
    const poses = items.map((o) => o.pose)
    return plant(
      geo,
      art(),
      poses,
      items.map((o) => o.tint),
    )
  })
  return stands
}

function cottage(yard: T.Vector3, yaw: number) {
  const g = new T.Group()
  const wall = matte(0xf2ead9),
    base = matte(0x7c8f9c),
    wood = matte(0x5b3a24),
    blue = matte(0x2f6a94)
  const tiles = new T.MeshLambertMaterial({
    side: T.DoubleSide,
    map: texture(256, 256, (c) => {
      const rand = seeded(5)
      for (let y = 0; y < 16; y++)
        for (let x = 0; x < 16; x++) {
          c.fillStyle = `hsl(${13 + rand() * 9},${50 + rand() * 14}%,${36 + rand() * 14}%)`
          c.fillRect(x * 16, y * 16, 16, 16)
          c.fillStyle = '#3a150a66'
          c.fillRect(x * 16, y * 16 + 12, 16, 4)
          c.fillRect(x * 16 + 13, y * 16, 3, 16)
        }
    }),
  })
  box(g, wall, 11, 2.9, 7.4, 0, 1.45, 0)
  box(g, base, 11.06, 0.7, 7.46, 0, 0.35, 0)
  for (const side of [-1, 1]) {
    const roof = plane(g, tiles, 12.4, 5.1, 0, 3.75, side * 2.28)
    roof.rotation.x = -side * (Math.PI / 2 - 0.42)
    const gable = new T.Shape([new T.Vector2(-3.7, 0), new T.Vector2(3.7, 0), new T.Vector2(0, 1.75)])
    const end = new T.Mesh(new T.ShapeGeometry(gable), wall)
    end.position.set(side * 5.5, 2.9, 0)
    end.rotation.y = Math.PI / 2
    g.add(end)
  }
  // The veranda looks at the reservoir, across the road.
  const porch = plane(g, tiles, 9, 2.9, 0, 2.62, 5)
  porch.rotation.x = -(Math.PI / 2 - 0.2)
  for (const x of [-4.2, -1.4, 1.4, 4.2]) box(g, wood, 0.18, 2.4, 0.18, x, 1.2, 6.2)
  box(g, wood, 1, 2.1, 0.08, 0, 1.05, 3.74)
  for (const x of [-3.4, 3.2]) {
    box(g, blue, 1.5, 1.15, 0.1, x, 1.65, 3.73)
    box(g, blue, 0.1, 1.15, 1.4, Math.sign(x) * 5.53, 1.65, 0)
  }
  batch(g)
  g.position.copy(yard)
  g.rotation.y = yaw
  return g
}

export const isTouge = (map: TrackMap): map is Mountain => !!map.touge
export function buildTouge(map: Mountain): Track {
  const root = new T.Group()
  const land = survey(map)
  const { asphalt, water, dome, shared } = surfaces(morning, pavement, {
    lines: { value: new T.Vector3(3.2, quarterMile, map.length) },
    woods: { value: new T.Vector4(...map.touge.woods.flat()) },
  })
  const lake = new T.Mesh(new T.PlaneGeometry(4600, 6200), water)
  lake.rotation.x = -Math.PI / 2
  lake.position.set(100, 0, -1900)
  const plants = garden(map, land)
  const from = -220,
    end = map.end + 520
  root.add(
    dome,
    lake,
    terrain(map, land),
    ...plants,
    sweep(
      map,
      from,
      end,
      [
        [-8.1, 0, -8.1],
        [8.1, 0, 8.1],
      ],
      asphalt,
    ),
  )

  const { metal, concrete, worn, cream } = paints()
  const timber = matte(0x6d5a47),
    rail = matte(0xeeece4),
    red = matte(0xc4231c)
  // A low wall on the straight of the first lookout, and nowhere else.
  const wall: Section = [
    [-8.5, -0.1, 0],
    [-8.56, 0.8, 0],
    [-8.86, 0.8, 0],
    [-9, -0.7, 0],
  ]
  root.add(sweep(map, 852, 944, wall, concrete))

  const pieces = new T.Group()
  const set = <O extends T.Object3D>(o: O, s: number, x: number, y: number, facing = s) => {
    const p = spot(map, s, x)
    o.position.set(p.x, y, p.z)
    o.rotation.y = spot(map, facing).yaw
    return o
  }
  const block = (mat: T.Material, s: number, x: number, y: number, w: number, h: number, d: number) =>
    set(box(pieces, mat, w, h, d, 0, 0, 0), s, x, y)
  const ground = (s: number, x: number) => land.beside(s, x).h
  for (let s = 854; s < 944; s += 7.5) block(worn, s, -8.74, deck(map, s)! + 0.36, 0.5, 0.96, 0.16)

  // Signs stand on the verge, turned to the driver who is still some way back.
  const sign = (s: number, x: number, mat: T.Material, w: number, h: number, y = 2.3, back = 0) => {
    const low = ground(s, x),
      level = deck(map, s)!
    const post = level + y + h / 2 - low
    for (const dx of w > 1.6 ? [-w * 0.3, w * 0.3] : [0])
      block(timber, s, x + dx, low + post / 2, 0.11, post, 0.11)
    const p = plane(pieces, mat, w, h, 0, 0, 0)
    set(p, s, x, level + y, s - back)
    p.position.add(new T.Vector3(Math.sin(p.rotation.y), 0, Math.cos(p.rotation.y)).multiplyScalar(0.09))
  }
  const banner = (s: number, mat: T.Material, w: number, h: number) => {
    const level = deck(map, s)!
    for (const x of [-9.1, 9.1]) {
      const low = ground(s, x) - 0.5
      disk(pieces, timber, 0.16, level + 7 - low, 0, 0, 0).rotation.set(0, 0, 0)
      const p = spot(map, s, x)
      pieces.children.at(-1)!.position.set(p.x, (level + 7 + low) / 2, p.z)
    }
    block(metal, s, 0, level + 6.8, 18.2, 0.07, 0.07)
    block(metal, s, 0, level + 5.1, 18.2, 0.05, 0.05)
    set(plane(pieces, mat, w, h, 0, 0, 0), s - 0.08, 0, level + 5.95)
  }
  const green = '#0d6b46',
    yellow = '#ffc21a',
    ink = '#16110a'
  banner(30, board(['RACHA  DO  CALIXTRÃO'], 13, 1.6, '#17130f', '#ffc83d'), 13, 1.6)
  banner(quarterMile, board(['402 m  ·  ¼ DE MILHA'], 11, 1.6, '#17130f', '#ffc83d'), 11, 1.6)
  banner(map.length + 1, checkered(), 14, 1.65)
  const shield = board(['SP', '036'], 1.05, 1.2, '#f6f4ec', '#17130f')
  for (const s of [72, 1262, 2415, 3105]) sign(s, 9.3, shield, 1.05, 1.2, 2.2)
  sign(100, -9.5, board(['PISTA SINUOSA', 'PRÓXIMOS 3 km'], 3, 1.5, yellow, ink), 3, 1.5, 2.4)
  sign(826, 9.6, board(['MIRANTE', 'DA REPRESA'], 2.7, 1.4, '#2458a6'), 2.7, 1.4, 2.3)
  sign(2540, 9.6, board(['REPRESA', 'ATIBAINHA'], 2.7, 1.4, '#2458a6'), 2.7, 1.4, 2.3)
  sign(3120, -9.6, board(['PONTE DAS TILÁPIAS', '1 km'], 3.2, 1.4, green), 3.2, 1.4, 2.3)
  for (const [s, km] of [
    [250, 72],
    [1245, 73],
    [2235, 74],
    [3230, 75],
  ])
    sign(s, 9.1, board(['km', String(km)], 0.8, 1.05, green), 0.8, 1.05, 1.5)
  const chevrons = [1, -1].map(chevron)
  for (const bend of map.bends) {
    const [start, length, turn] = bend
    const outside = -Math.sign(turn)
    const top = cornerSpeed(map, bend)
    const advice = board(['CURVA', `${Math.floor(top)} km/h`], 1.9, 1.25, yellow, ink)
    if (top < 185) sign(start - 46, 9.5, advice, 1.9, 1.25, 2.2)
    // Arrows on the outside point the way round.
    const gap = top < 160 ? 15 : 20
    for (let s = start + 26; s < start + length - 4; s += gap)
      sign(s, outside * 9, chevrons[turn > 0 ? 0 : 1], 0.95, 1.1, 1.25, 20)
  }

  // White markers count the metres along both edges.
  const marks: T.Matrix4[] = []
  for (let s = from; s < end; s += 13)
    for (const x of [-8.42, 8.42]) {
      if (x < 0 && s > 848 && s < 948) continue
      const p = spot(map, s, x)
      marks.push(new T.Matrix4().makeRotationY(p.yaw).setPosition(p.x, deck(map, s)! + 0.3, p.z))
    }
  const instances = (geo: T.BufferGeometry, mat: T.Material) => {
    const stand = new T.InstancedMesh(geo, mat, marks.length)
    marks.forEach((m, i) => stand.setMatrixAt(i, m))
    stand.frustumCulled = false
    return stand
  }
  root.add(
    instances(new T.BoxGeometry(0.13, 0.85, 0.09), rail),
    instances(new T.BoxGeometry(0.14, 0.13, 0.1).translate(0, 0.26, 0), red),
  )

  // Wooden poles follow the hillside.
  const lines: T.Vector3[][] = [[]]
  for (let s = -140; s < end; s += 41) {
    // No poles where the right side falls away. The wires stop there too, clear of the road.
    if (drop(map, s, 1) > 0.5) {
      if (lines.at(-1)!.length) lines.push([])
      continue
    }
    const x = 12.4
    const h = ground(s, x)
    block(timber, s, x, h + 4.4, 0.24, 9.4, 0.24)
    const { position } = block(timber, s, x, h + 8.4, 2, 0.13, 0.13)
    lines.at(-1)!.push(position.clone().setY(h + 8.55))
  }
  for (const tips of lines) if (tips.length > 1) root.add(cables(tips, [-0.8, 0, 0.8]))
  // Fences around the pasture.
  for (const [a, b] of [
    [960, 1240],
    [1490, 1660],
    [2460, 2560],
    [2640, 2760],
    [2980, 3180],
  ])
    for (let s = a; s < b; s += 4.5) {
      const at = [s, s + 4.5].map((d) => land.beside(d, 13.2))
      block(timber, s, 13.2, at[0].h + 0.5, 0.12, 1.4, 0.12)
      const middle = new T.Vector3((at[0].x + at[1].x) / 2, 0, (at[0].z + at[1].z) / 2)
      const run = Math.hypot(at[1].x - at[0].x, at[1].z - at[0].z)
      for (const y of [0.45, 0.8, 1.1]) {
        const wire = box(
          pieces,
          metal,
          0.025,
          0.025,
          run,
          middle.x,
          (at[0].h + at[1].h) / 2 + y,
          middle.z,
        )
        wire.rotation.set(Math.atan2(at[1].h - at[0].h, run), spot(map, s + 2.2).yaw, 0, 'YXZ')
      }
    }

  // The long bridge at the far end of the view.
  const [west, east, north] = [-260, 965, -3420]
  box(pieces, cream, east - west, 0.9, 9, (east + west) / 2, 10, north)
  for (const z of [-4.4, 4.4])
    box(pieces, concrete, east - west, 0.8, 0.2, (east + west) / 2, 10.8, north + z)
  for (let x = west + 14; x < east; x += 30)
    for (const z of [-2.7, 2.7]) box(pieces, concrete, 1.3, 13, 1.3, x, 3.2, north + z)
  root.add(batch(pieces))
  const facing = spot(map, house.s).yaw - Math.PI / 2
  root.add(cottage(new T.Vector3(land.home.x, land.floor, land.home.z), facing))

  // Banks of mist still lie on the water.
  const veil = texture(256, 64, (c) => {
    c.scale(1, 0.25)
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 126)
    g.addColorStop(0, '#ffffffff')
    g.addColorStop(0.5, '#ffffff80')
    g.addColorStop(1, '#ffffff00')
    c.fillStyle = g
    c.fillRect(0, 0, 256, 256)
  })
  const mist = new T.SpriteMaterial({
    map: veil,
    color: 0xeaf2f5,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    fog: false,
  })
  for (const [x, z, w] of [
    [-420, -760, 520],
    [-560, -1050, 620],
    [-360, -1240, 420],
    [-260, -1750, 520],
    [-20, -2180, 420],
    [120, -2620, 380],
    [30, -2960, 560],
    [330, -3270, 520],
    [700, -3560, 620],
  ]) {
    const cloud = new T.Sprite(mist)
    cloud.position.set(x, 9, z)
    cloud.scale.set(w, w * 0.075, 1)
    root.add(cloud)
  }
  root.traverse((o) => {
    o.updateMatrix()
    o.matrixAutoUpdate = false
  })

  return {
    root,
    air: morning,
    update: (time) => (shared.time.value = time),
    detail(quality) {
      const share = [0.45, 0.8, 1][quality]
      for (const stand of plants) stand.count = Math.ceil(stand.instanceMatrix.count * share)
    },
    // Light and shade flicker over the cars under the trees.
    sunlight: (s) => 1 - wooded(map, s) * (0.75 - 0.6 * smooth((noise(s / 20, 1) - 0.35) * 3)),
  }
}
