import * as T from 'three'
import { batch, box, matte, plane, texture } from './models'
import { clamp } from './simulation'
import { deck, jumpSpeed, quarterMile, spot, type TrackMap } from './maps'

// Pieces are placed by distance along the road and position across it. The whole course is built once.
export const waterLevel = -9
export const sunDirection = new T.Vector3(-0.3, 0.17, -1).normalize()
export const haze = new T.Color(0xf0c281)
const density = 0.00155
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647
const smooth = (t: number) => {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t

const lattice = (x: number, y: number) => {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return n - Math.floor(n)
}
function noise(x: number, y: number) {
  const i = Math.floor(x),
    j = Math.floor(y)
  const u = smooth(x - i),
    v = smooth(y - j)
  return mix(
    mix(lattice(i, j), lattice(i + 1, j), u),
    mix(lattice(i, j + 1), lattice(i + 1, j + 1), u),
    v,
  )
}

// Right verge and the far side of the opposite carriageway.
const rightEdge = 14,
  leftEdge = -36
const beyond = (u: number) => (u > 0 ? u - rightEdge : leftEdge - u)

// Far from the road the land shifts sideways instead of turning, so it never folds over inside a bend.
function wide(map: TrackMap, s: number, u: number) {
  const near = clamp(u, -60, 60)
  const p = spot(map, s, near)
  p.x += u - near
  return p
}
export function lakeAt(map: TrackMap, s: number) {
  return smooth((s - map.bridge + 45) / 60) * (1 - smooth((s - map.end + 330) / 90))
}
function ground(map: TrackMap, s: number, u: number) {
  const d = beyond(u)
  const flat = map.crossings.reduce((f, at) => f * (1 - Math.exp(-(((s - at) / 26) ** 2))), 1)
  let h = -0.12
  if (d > 0) {
    // Red banks where the road was cut through the hill, then rolling pasture.
    const bank = smooth((noise(s / 95, u > 0 ? 3 : 9) - 0.45) * 5)
    h += smooth(d / 11) * 6.5 * bank * flat
    h += smooth((d - 6) / 130) * (10 + 34 * noise(s / 210 + 7, u / 190)) * mix(0.15, 1, flat)
    h += smooth((d - 120) / 620) * (60 + 150 * noise(s / 520 + 3, u / 480))
  }
  const lake = lakeAt(map, s)
  if (!lake) return h
  const shore = u > 0 ? 230 + 110 * noise(s / 160, 5) : 300 + 120 * noise(s / 190, 8)
  const basin = mix(-17, h * 0.8 + 2, smooth((Math.abs(u) - shore) / 90))
  return mix(h, basin, lake)
}

const columns = [
  -1100, -800, -580, -420, -310, -230, -170, -125, -92, -70, -56, -47, -41, -36, -14, -9, 11, 14, 18, 23,
  30, 40, 55, 75, 105, 145, 200, 270, 360, 480, 640, 860, 1100,
]
function terrain(map: TrackMap) {
  const from = -260,
    to = map.end + 1300,
    step = 14
  const rows = Math.ceil((to - from) / step)
  const position: number[] = [],
    color: number[] = [],
    uv: number[] = [],
    index: number[] = []
  const pasture = new T.Color(0x99933f),
    dry = new T.Color(0xb59d52),
    forest = new T.Color(0x53672d),
    earth = new T.Color(0xa85f38),
    mud = new T.Color(0xb48a5c)
  const c = new T.Color()
  for (let i = 0; i <= rows; i++) {
    const s = from + i * step
    // The valley closes behind the reservoir.
    const close = smooth((s - map.end - 150) / 700) * 120
    columns.forEach((u, j) => {
      const h = ground(map, s, u) + close * (0.7 + 0.6 * noise(s / 260, u / 260))
      const p = wide(map, s, u)
      position.push(p.x, h, p.z)
      uv.push(u / 9, s / 9)
      const steep = Math.abs(ground(map, s, u + 3) - ground(map, s, u - 3)) / 6
      c.copy(pasture).lerp(dry, noise(s / 60, u / 45))
      c.lerp(forest, smooth((noise(s / 130 + 4, u / 110) - 0.42) * 4))
      if (beyond(u) < 26) c.lerp(earth, smooth((steep - 0.22) * 3.2))
      c.lerp(mud, lakeAt(map, s) * smooth((-1 - h) / 4))
      color.push(c.r, c.g, c.b)
      if (!i || !j) return
      const a = i * columns.length + j
      index.push(a, a - 1, a - columns.length, a - 1, a - columns.length - 1, a - columns.length)
    })
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geo.setIndex(index)
  geo.computeVertexNormals()
  const map2 = texture(256, 256, (c) => {
    const rand = seeded(91)
    c.fillStyle = '#d8d8d8'
    c.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 5200; i++) {
      const v = 150 + rand() * 105
      c.fillStyle = `rgba(${v},${v},${v * 0.9},.42)`
      c.fillRect(rand() * 256, rand() * 256, 1 + rand() * 2, 2 + rand() * 7)
    }
  })
  map2.wrapS = map2.wrapT = T.RepeatWrapping
  const land = new T.Mesh(
    geo,
    new T.MeshLambertMaterial({ vertexColors: true, map: map2, side: T.DoubleSide }),
  )
  land.frustumCulled = false
  return land
}

const grain = () => {
  const size = 256
  const data = new Uint8Array(size * size)
  const rand = seeded(17)
  for (let i = 0; i < data.length; i++) data[i] = rand() * 255
  const t = new T.DataTexture(data, size, size, T.RedFormat)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.magFilter = T.LinearFilter
  t.minFilter = T.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

function surfaces(map: TrackMap) {
  const shared = {
    grain: { value: grain() },
    haze: { value: haze },
    sun: { value: sunDirection },
    time: { value: 0 },
  }
  const common = `
  varying vec2 v; varying vec3 world;
  uniform sampler2D grain; uniform vec3 haze; uniform vec3 sun; uniform float time;
  vec3 veil(vec3 c){
    vec3 d=world-cameraPosition; float f=length(d)*${density};
    // Haze glows towards the sun.
    float toward=pow(max(0.,dot(normalize(d),sun)),6.);
    return mix(c,haze*(1.+toward*.35),1.-exp(-f*f));
  }`
  const vertexShader = `
  varying vec2 v; varying vec3 world;
  void main(){v=uv;vec4 p=modelMatrix*vec4(position,1.);world=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}`
  const asphalt = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { ...shared, lines: { value: new T.Vector3(3.2, quarterMile, map.length) } },
    vertexShader,
    fragmentShader:
      common +
      `
  uniform vec3 lines;
  float band(float x,float r){
    float aa=min(.2,fwidth(x)*.6);
    return 1.-smoothstep(r-aa,r+aa+.001,abs(x));
  }
  float checks(float at){
    vec2 cell=floor(vec2(v.x/.96,(v.y-at)/.96));
    return step(abs(v.y-at-1.),1.92*.5)*mod(cell.x+cell.y,2.);
  }
  void main(){
    float x=v.x,z=v.y;
    float grit=texture2D(grain,v*.31).r;
    float worn=texture2D(grain,v*vec2(.021,.0016)).r;
    float stain=texture2D(grain,v*vec2(.006,.0045)+.37).r;
    vec3 c=mix(vec3(.112,.103,.098),vec3(.19,.172,.152),worn*.7+grit*.3);
    c*=.78+.36*stain+(grit-.5)*.32;
    // Two darker wheel tracks per lane and square repairs in fresher tar.
    float across=abs(mod(x,3.85)-1.925);
    c*=1.-.2*band(across-.86,.34)*step(abs(x),7.7);
    vec2 patchCell=floor(vec2((x+7.7)/3.85,z/9.));
    float repair=step(.86,fract(sin(dot(patchCell,vec2(41.3,289.1)))*4373.))*step(abs(x),7.6);
    c*=1.-.34*repair;
    float paint=.62+.38*grit;
    float dashes=band(across-1.925,.075)*step(mod(z,12.),4.)*step(abs(x),6.);
    c=mix(c,vec3(.82,.78,.69),.85*paint*max(dashes,band(abs(x)-7.75,.085)));
    float line=max(checks(lines.x),checks(lines.z));
    float strip=max(step(abs(z-lines.x-1.),.96),step(abs(z-lines.z-1.),.96));
    c=mix(c,mix(vec3(.025),vec3(.85,.82,.74),line),strip*step(abs(x),7.7));
    c=mix(c,vec3(.95,.55,.06),step(abs(z-lines.y),.45)*step(abs(x),7.7)*paint);
    // A low sun ahead leaves a long sheen on the polished asphalt.
    vec3 view=normalize(cameraPosition-world);
    vec3 half_=normalize(view+sun);
    float sheen=pow(max(0.,half_.y),38.)*(.45+.55*worn)*(.7+.5*grit);
    c+=haze*sheen*.42*smoothstep(-.2,.9,dot(-view,sun));
    gl_FragColor=vec4(veil(c),1.);
    #include <colorspace_fragment>
  }`,
  })
  const water = new T.ShaderMaterial({
    uniforms: shared,
    vertexShader,
    fragmentShader:
      common +
      `
  void main(){
    vec2 p=world.xz;
    float a=texture2D(grain,p*.0061+time*vec2(.006,.011)).r;
    float b=texture2D(grain,p*.021-time*vec2(.013,.008)).r;
    float d=texture2D(grain,p*vec2(.11,.05)+time*.03).r;
    vec3 n=normalize(vec3((a-.5)*.2+(b-.5)*.17+(d-.5)*.12,1.,(b-.5)*.2+(a-.5)*.16));
    vec3 view=normalize(cameraPosition-world);
    float fresnel=pow(1.-max(0.,dot(view,n)),4.);
    vec3 r=reflect(-view,n);
    vec3 sky=mix(vec3(.93,.62,.27),vec3(.2,.33,.47),smoothstep(.0,.55,r.y));
    vec3 c=mix(vec3(.035,.085,.082),sky,.16+.78*fresnel);
    float glint=pow(max(0.,dot(r,sun)),90.)*2.6+pow(max(0.,dot(r,sun)),9.)*.34;
    c+=vec3(1.,.72,.36)*glint;
    gl_FragColor=vec4(veil(c),1.);
    #include <colorspace_fragment>
  }`,
  })
  const sky = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: shared,
    vertexShader: `
  varying vec2 v; varying vec3 world;
  void main(){v=uv;world=position;gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);}`,
    fragmentShader: `
  varying vec2 v; varying vec3 world;
  uniform sampler2D grain; uniform vec3 haze; uniform vec3 sun; uniform float time;
  float cloud(vec2 p){
    return texture2D(grain,p*.0045).r*.52+texture2D(grain,p*.011+.3).r*.27+texture2D(grain,p*.026).r*.14+texture2D(grain,p*.06).r*.07;
  }
  void main(){
    vec3 d=normalize(world);
    float up=max(0.,d.y);
    float toward=max(0.,dot(d,sun));
    vec3 c=mix(haze*(1.+pow(toward,6.)*.35),vec3(.62,.56,.42),smoothstep(0.,.2,up));
    c=mix(c,vec3(.17,.29,.4),smoothstep(.1,.72,up));
    c+=vec3(1.,.62,.24)*(pow(toward,7.)*.3+pow(toward,60.)*.5);
    vec2 p=d.xz/(up+.16)+time*.002;
    float body=smoothstep(.47,.72,cloud(p))*smoothstep(.02,.2,up);
    float lit=cloud(p+sun.xz*.35);
    vec3 shade=mix(vec3(1.,.74,.42),vec3(.42,.36,.36),smoothstep(.42,.72,lit));
    c=mix(c,shade*(1.+pow(toward,5.)*.7),body*.78);
    c+=vec3(1.,.9,.62)*smoothstep(.99915,.9997,toward)*1.6*(1.-body*.5);
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }`,
  })
  return { asphalt, water, sky, shared }
}

// Sweep a cross-section along the road. Each point is [x, y above the deck, texture x].
type Section = [number, number, number][]
function sweep(
  map: TrackMap,
  from: number,
  to: number,
  section: Section,
  mat: T.Material,
  height: (s: number, y: number) => number = (s, y) => (deck(map, s) ?? 0) + y,
) {
  const group = new T.Group()
  const land = map.lip + map.gap
  for (let start = from; start < to; start += 180) {
    const end = Math.min(to, start + 180)
    const stops: number[] = []
    for (let s = start; s < end;) {
      stops.push(s)
      const near = s > map.lip - 40 && s < land + 60
      s += near ? 2 : 8
      if (stops.at(-1)! < map.lip - 40 && s > map.lip - 40) s = map.lip - 40
    }
    stops.push(end)
    const position: number[] = [],
      uv: number[] = [],
      index: number[] = []
    const n = section.length
    stops.forEach((s, i) => {
      for (const [x, y, u] of section) {
        const p = spot(map, s, x)
        position.push(p.x, height(s, y), p.z)
        uv.push(u, s)
      }
      if (!i) return
      for (let j = 1; j < n; j++) {
        const a = i * n + j
        index.push(a, a - 1, a - n, a - 1, a - n - 1, a - n)
      }
    })
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(position, 3))
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geo.setIndex(index)
    geo.computeVertexNormals()
    group.add(new T.Mesh(geo, mat))
  }
  return group
}

function board(lines: string[], w: number, h: number, bg: string, ink = '#fff') {
  const scale = 1024 / w
  return new T.MeshLambertMaterial({
    emissive: 0xffffff,
    emissiveIntensity: 0.34,
    ...((map) => ({ map, emissiveMap: map }))(
      texture(1024, Math.round(h * scale), (c) => {
        const H = c.canvas.height
        c.fillStyle = bg
        c.fillRect(0, 0, 1024, H)
        c.strokeStyle = ink
        c.lineWidth = 9
        c.beginPath()
        c.roundRect(14, 14, 996, H - 28, 26)
        c.stroke()
        c.fillStyle = ink
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        const size = Math.min(150, (H - 70) / lines.length / 1.06)
        c.font = `800 ${size}px Barlow, sans-serif`
        lines.forEach((text, i) =>
          c.fillText(text, 512, H / 2 + (i - (lines.length - 1) / 2) * size * 1.08, 920),
        )
      }),
    ),
    side: T.DoubleSide,
  })
}
const chevron = (way: number) =>
  new T.MeshBasicMaterial({
    side: T.DoubleSide,
    map: texture(208, 240, (c) => {
      c.fillStyle = '#ffc21a'
      c.fillRect(0, 0, 208, 240)
      c.strokeStyle = '#16110a'
      c.lineWidth = 46
      c.beginPath()
      c.moveTo(104 - way * 42, 26)
      c.lineTo(104 + way * 46, 120)
      c.lineTo(104 - way * 42, 214)
      c.stroke()
    }),
  })
const checkered = () =>
  new T.MeshBasicMaterial({
    side: T.DoubleSide,
    map: texture(1024, 128, (c) => {
      for (let i = 0; i < 32; i++)
        for (let j = 0; j < 4; j++) {
          c.fillStyle = (i + j) % 2 ? '#1a1510' : '#f3ead2'
          c.fillRect(i * 32, j * 32, 32, 32)
        }
      c.fillStyle = '#1a1510'
      c.fillRect(280, 0, 464, 128)
      c.fillStyle = '#ffd257'
      c.font = '800 104px Barlow, sans-serif'
      c.textAlign = 'center'
      c.fillText('CHEGADA', 512, 101)
    }),
  })

function trees(map: TrackMap) {
  const art = texture(256, 512, (c) => {
    const rand = seeded(44)
    c.lineCap = 'round'
    c.strokeStyle = '#a58f70'
    c.lineWidth = 9
    c.beginPath()
    c.moveTo(130, 512)
    c.quadraticCurveTo(120, 300, 134, 90)
    c.stroke()
    c.lineWidth = 4
    for (let i = 0; i < 15; i++) {
      const y = 330 - i * 18
      c.beginPath()
      c.moveTo(128, y)
      c.lineTo(128 + (i % 2 ? 1 : -1) * (26 + rand() * 46), y - 34 - rand() * 22)
      c.stroke()
    }
    // Feathery crown, lighter where the sun comes through.
    for (let i = 0; i < 1500; i++) {
      const a = rand() * Math.PI * 2,
        k = Math.sqrt(rand())
      const y = 178 + Math.sin(a) * k * 165
      const x = 128 + Math.cos(a) * k * (54 + 46 * Math.sin((y / 360) * Math.PI))
      if (noise(x / 26, y / 26) < 0.3) continue
      const g = 84 + rand() * 70
      c.fillStyle = `rgb(${g * 0.82},${g},${g * 0.36})`
      c.beginPath()
      c.ellipse(x, y, 2.5 + rand() * 4, 5 + rand() * 9, rand() * 3, 0, 7)
      c.fill()
    }
  })
  const geo = new T.PlaneGeometry(1, 2)
  geo.translate(0, 0.98, 0)
  const crossed = [geo, geo.clone().rotateY(Math.PI / 2)]
  const merged = new T.BufferGeometry()
  for (const name of ['position', 'uv'] as const) {
    const size = name === 'uv' ? 2 : 3
    merged.setAttribute(
      name,
      new T.Float32BufferAttribute(
        crossed.flatMap((g) => [...g.attributes[name].array]),
        size,
      ),
    )
  }
  merged.setIndex([...geo.index!.array, ...[...geo.index!.array].map((i) => i + 4)])
  const rand = seeded(2024)
  const poses: T.Matrix4[] = []
  const tint: T.Color[] = []
  const add = (s: number, u: number, size: number) => {
    const h = ground(map, s, u)
    if (h < waterLevel + 1.5) return
    const spread = size * (0.78 + rand() * 0.4)
    const p = wide(map, s, u)
    poses.push(
      new T.Matrix4().compose(
        new T.Vector3(p.x, h - 0.3, p.z),
        new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), rand() * 3),
        new T.Vector3(spread, size, spread),
      ),
    )
    tint.push(new T.Color().setHSL(0.1 + rand() * 0.06, 0.34, 0.5 + rand() * 0.24))
  }
  for (let i = 0; i < 5200 && poses.length < 1900; i++) {
    const s = -80 + rand() * (map.end + 900)
    const side = rand() < 0.56 ? 1 : -1
    const d = 7 + rand() ** 1.8 * 230
    if (map.crossings.some((at) => Math.abs(at - s) < 24) && d < 60) continue
    // Planted eucalyptus stands in clumps, with open pasture between them.
    if (noise(s / 85 + side * 11, d / 90) < 0.47) continue
    add(s, side > 0 ? rightEdge + d : leftEdge - d, 6 + rand() * 5.5)
  }
  const stand = new T.InstancedMesh(
    merged,
    // Unlit, because the crossed planes would otherwise show two different shades.
    new T.MeshBasicMaterial({ map: art, alphaTest: 0.42, side: T.DoubleSide }),
    poses.length,
  )
  poses.forEach((m, i) => {
    stand.setMatrixAt(i, m)
    stand.setColorAt(i, tint[i])
  })
  stand.frustumCulled = false
  return stand
}

export function buildHighway(map: TrackMap) {
  const root = new T.Group()
  const { asphalt, water, sky, shared } = surfaces(map)
  const land = map.lip + map.gap
  const dome = new T.Mesh(new T.SphereGeometry(900, 48, 24), sky)
  dome.frustumCulled = false
  dome.renderOrder = -1
  root.add(dome, terrain(map), trees(map))

  const lake = new T.Mesh(new T.PlaneGeometry(2600, 1500), water)
  lake.rotation.x = -Math.PI / 2
  const basin = spot(map, (map.bridge + map.end) / 2)
  lake.position.set(basin.x, waterLevel, basin.z)
  root.add(lake)

  // Both carriageways, open only where the deck fell into the reservoir.
  const from = -220
  for (const [a, b] of [
    [from, map.lip],
    [land, map.end + 260],
  ]) {
    root.add(
      sweep(
        map,
        a,
        b,
        [
          [-9.7, 0, -9.7],
          [11.3, 0, 11.3],
        ],
        asphalt,
      ),
      sweep(
        map,
        a,
        b,
        [
          [-33.4, 0, -8.4],
          [-16.6, 0, 8.4],
        ],
        asphalt,
        (_, y) => y,
      ),
    )
  }

  const metal = matte(0xb9b2a4),
    concrete = matte(0xb5a793),
    worn = matte(0x8d8172),
    rust = matte(0x7a4128),
    rubble = matte(0x7d7265),
    orange = matte(0xff6a1a),
    cream = matte(0xf6ecd6)
  // Guard rails stop at the side roads and hand over to concrete on the bridge.
  const bridgeEnd = map.end - 290
  const rail = (x: number, face: number) => {
    const section: Section = [
      [x, 0.84, 0],
      [x + face * 0.09, 0.76, 0],
      [x, 0.68, 0],
      [x + face * 0.09, 0.59, 0],
      [x, 0.5, 0],
    ]
    let at = from
    for (const stop of [...map.crossings, map.bridge + 14]) {
      const end = stop === map.bridge + 14 ? stop - 14 : stop - 14
      root.add(sweep(map, at, end, section, metal))
      at = stop + 14
    }
    root.add(sweep(map, bridgeEnd, map.end + 260, section, metal))
  }
  rail(12, -1)
  rail(-10.6, 1)
  rail(-15.4, -1)
  rail(-34.6, 1)

  const posts: T.Vector3[] = []
  for (let s = from; s < map.end + 200; s += 5) {
    if (map.crossings.some((at) => Math.abs(at - s) < 14)) continue
    if (s > map.bridge && s < bridgeEnd) continue
    for (const x of [12.12, -10.72, -15.28, -34.72]) {
      const p = spot(map, s, x)
      posts.push(new T.Vector3(p.x, 0.35, p.z))
    }
  }
  const stakes = new T.InstancedMesh(new T.BoxGeometry(0.12, 0.9, 0.12), worn, posts.length)
  posts.forEach((p, i) => stakes.setMatrixAt(i, new T.Matrix4().setPosition(p)))
  stakes.frustumCulled = false
  root.add(stakes)

  const barrier = (x: number, face: number): Section => [
    [x + face * 0.42, 0, 0],
    [x + face * 0.34, 0.12, 0],
    [x + face * 0.12, 0.42, 0],
    [x + face * 0.07, 0.95, 0],
    [x - face * 0.16, 0.95, 0],
    [x - face * 0.16, -1.5, 0],
  ]
  for (const [a, b] of [
    [map.bridge, map.lip],
    [land, bridgeEnd],
  ]) {
    root.add(
      sweep(map, a, b, barrier(11.5, -1), concrete),
      sweep(map, a, b, barrier(-10, 1), concrete),
      sweep(
        map,
        a,
        b,
        [
          [11.66, -1.5, 0],
          [-10.16, -1.5, 0],
        ],
        worn,
        (_, y) => y,
      ),
      sweep(map, a, b, barrier(-16.2, -1), concrete, (_, y) => y),
      sweep(map, a, b, barrier(-33.8, 1), concrete, (_, y) => y),
      sweep(
        map,
        a,
        b,
        [
          [-16, -1.5, 0],
          [-34, -1.5, 0],
        ],
        worn,
        (_, y) => y,
      ),
    )
  }
  // Pieces placed by distance and lateral position, merged at the end.
  const pieces = new T.Group()
  const set = (o: T.Mesh, s: number, x: number, y: number) => {
    const p = spot(map, s, x)
    o.position.set(p.x, y, p.z)
    o.rotation.y = p.yaw
    return o
  }
  const block = (mat: T.Material, s: number, x: number, y: number, w: number, h: number, d: number) =>
    set(box(pieces, mat, w, h, d, 0, 0, 0), s, x, y)
  const top = deck(map, map.lip)!
  const rand = seeded(7)
  for (let s = map.bridge + 26; s < bridgeEnd; s += 38) {
    if (s > map.lip - 8 && s < land + 8) continue
    for (const x of [-6.5, 7.5, -29, -21]) block(concrete, s, x, -9, 1.7, 15, 1.7)
    block(concrete, s, 0.6, -1.9, 19, 0.9, 2.3)
    block(concrete, s, -25, -1.9, 16, 0.9, 2.3)
  }
  // Torn slabs and bent bars on both faces of the break.
  for (const [s, dir] of [
    [map.lip, 1],
    [land, -1],
  ])
    for (const [left, right, level] of [
      [-10, 11.4, top],
      [-34, -16.2, 0],
    ]) {
      const width = right - left
      block(worn, s - dir * 0.5, (left + right) / 2, level - 0.95 - top / 2, width, 1.4 + top, 0.9)
      for (let i = 0; i < 13; i++) {
        const x = left + ((i + 0.3 + rand() * 0.4) / 13) * width
        const size = 0.35 + rand() * 0.6
        const chunk = block(
          rubble,
          s + dir * 0.2,
          x,
          level - 0.8 - rand() * 0.5,
          size * 1.4,
          size * 0.7,
          size,
        )
        chunk.rotation.set(rand() * 0.7, rand() * 2, rand() * 0.7)
        const bar = block(rust, s + dir * (0.8 + rand() * 0.5), x + 0.3, level - 0.7, 0.05, 0.05, 1.9)
        bar.rotation.set((rand() - 0.3) * 0.7, (rand() - 0.5) * 0.5, 0)
      }
    }
  // Side roads for the lorries, in packed red earth.
  const track = matte(0xa9683f)
  for (const s of map.crossings) {
    block(track, s, 34, -0.075, 46, 0.1, 11)
    block(track, s, -13, -0.07, 7.4, 0.12, 13)
    block(track, s, -56, -0.075, 44, 0.1, 11)
  }

  const green = '#0d6b46'
  const gantry = (s: number, mat: T.Material, w: number, h: number, frame = metal) => {
    const level = deck(map, s) ?? 0
    for (const x of [-10.9, 12.5]) block(frame, s, x, level + 3.8, 0.34, 7.6, 0.34)
    block(frame, s, 0.8, level + 7.5, 23.7, 0.24, 0.3)
    block(frame, s, 0.8, level + 6.6, 23.7, 0.18, 0.24)
    set(plane(pieces, mat, w, h, 0, 0, 0), s - 0.24, 0, level + 7.1)
  }
  const side = (s: number, x: number, mat: T.Material, w: number, h: number, y = 2.6) => {
    for (const dx of [-w * 0.32, w * 0.32])
      block(worn, s, x + dx, (y + h / 2) / 2, 0.12, y + h / 2, 0.12)
    set(plane(pieces, mat, w, h, 0, 0, 0), s - 0.1, x, y)
  }
  gantry(34, board(['RACHA  DO  CALIXTRÃO'], 13, 1.7, '#17130f', '#ffc83d'), 13, 1.7)
  gantry(210, board(['SP-065   D. PEDRO I', 'CAMPINAS  99 km'], 9, 2.6, green), 9, 2.6)
  gantry(quarterMile, board(['402 m  ·  ¼ DE MILHA'], 11, 1.7, '#17130f', '#ffc83d'), 11, 1.7)
  gantry(1010, board(['NAZARÉ PAULISTA', 'SAÍDA 46   1 km'], 9, 2.6, green), 9, 2.6)
  gantry(1560, board(['REPRESA ATIBAINHA', 'PONTE DAS TILÁPIAS'], 9.4, 2.6, green), 9.4, 2.6)
  gantry(
    1985,
    board(
      ['PONTE INTERDITADA', `SÓ PASSA ACIMA DE ${Math.round(jumpSpeed(map))} km/h`],
      11.5,
      2.6,
      '#ff8a14',
      '#1a120a',
    ),
    11.5,
    2.6,
    orange,
  )
  gantry(map.length + 1, checkered(), 15, 1.9, cream)
  // The course starts near km 44.7 and meets the bridge at km 46.9.
  for (const [s, km] of [
    [300, 45],
    [1300, 46],
    [2190, 47],
  ])
    side(s, 13.4, board(['km', String(km)], 1.1, 1.5, green), 1.1, 1.5, 1.9)
  for (const s of map.crossings)
    side(s - 150, 13.9, board(['CAMINHÕES', 'NA PISTA'], 2.5, 1.7, '#ffc21a', '#16110a'), 2.5, 1.7)
  side(1880, 14.1, board(['OBRAS', '300 m'], 2.5, 1.9, '#ff8a14', '#1a120a'), 2.5, 1.9)
  // Striped drums narrow the eye towards the ramp.
  for (let s = map.lip - 104; s < map.lip - 2; s += 8.5)
    for (const x of [-9, 10.2]) {
      const y = deck(map, s)!
      for (let i = 0; i < 4; i++) {
        const ring = new T.Mesh(new T.CylinderGeometry(0.3, 0.31, 0.26, 12), i % 2 ? cream : orange)
        pieces.add(set(ring, s, x, y + 0.13 + i * 0.26))
      }
    }
  const arrows = board(['▲ ▲ ▲'], 1.7, 1.2, '#ff8a14', '#1a120a')
  for (const x of [-9.4, 10.8]) set(plane(pieces, arrows, 1.7, 1.2, 0, 0, 0), map.lip - 34, x, 2)
  // Chevrons on the outside of each bend point the way round.
  const chevrons = [1, -1].map(chevron)
  for (const [from, length, turn] of map.bends)
    for (let s = from + 40; s < from + length - 20; s += 34)
      side(s, turn > 0 ? -12.9 : 13.6, chevrons[turn > 0 ? 0 : 1], 1.3, 1.5, 1.7)
  // Roadside poles give the speed something to run past.
  const wire: number[] = []
  let last: T.Vector3 | undefined
  for (let s = -100; s < map.bridge - 20; s += 46) {
    if (map.crossings.some((c) => Math.abs(c - s) < 9)) s += 14
    const h = ground(map, s, 21)
    block(worn, s, 21, h + 4.5, 0.26, 9.4, 0.26)
    const { x, z } = block(worn, s, 21, h + 8.6, 2.1, 0.14, 0.14).position
    const tip = new T.Vector3(x, h + 8.75, z)
    if (last)
      for (const dx of [-0.95, 0, 0.95])
        for (let i = 0; i < 5; i++)
          for (const t of [i / 5, (i + 1) / 5])
            wire.push(
              mix(last.x, tip.x, t) + dx,
              mix(last.y, tip.y, t) - 2.6 * t * (1 - t),
              mix(last.z, tip.z, t),
            )
    last = tip
  }
  const lines = new T.BufferGeometry()
  lines.setAttribute('position', new T.Float32BufferAttribute(wire, 3))
  root.add(new T.LineSegments(lines, new T.LineBasicMaterial({ color: 0x4a3f34 })))
  root.add(batch(pieces))
  root.traverse((o) => {
    o.updateMatrix()
    o.matrixAutoUpdate = false
  })

  function update(time: number) {
    shared.time.value = time
  }
  return { root, update }
}

export const fog = () => new T.FogExp2(haze, density)
