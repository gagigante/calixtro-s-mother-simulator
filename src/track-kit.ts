import * as T from 'three'
import { matte, texture } from './models'
import { clamp } from './simulation'
import { deck, spot, type TrackMap } from './maps'

// Parts shared by the scenery of every map: light, sky, water, swept strips, signs and trees.
export const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647
export const smooth = (t: number) => {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}
export const mix = (a: number, b: number, t: number) => a + (b - a) * t

const lattice = (x: number, y: number) => {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return n - Math.floor(n)
}
export function noise(x: number, y: number) {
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

type Tone = [number, number, number]
// The hour of the day. The whole race takes its light from here, down to the paint of the cars.
export type Air = {
  haze: T.Color
  density: number
  // Direction towards the sun.
  sun: T.Vector3
  // Colour and strength of the sun, of the light bounced back at it, and of the sky and ground.
  key: [number, number]
  fill: [number, number]
  dome: [number, number, number]
  // Sky from the top of the reflection to the ground, then the glare of the sun.
  reflection: [number, string][]
  glare: string
  sky: { low: Tone; high: Tone; glow: Tone; lit: Tone; shade: Tone; disc: Tone }
  water: { level: number; deep: Tone; near: Tone; far: Tone; glint: Tone }
}
// What a map hands over to the race.
export type Track = {
  root: T.Group
  air: Air
  update: (time: number) => void
  // Fewer trees on the lighter settings.
  detail?: (quality: number) => void
  // Share of the sunlight that reaches the road, from 0 to 1.
  sunlight?: (s: number) => number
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

// Road, water and sky draw themselves. They share the grain, the haze and the sun.
export function surfaces(air: Air, road: string, uniforms: Record<string, T.IUniform>) {
  const shared = {
    grain: { value: grain() },
    haze: { value: air.haze },
    sun: { value: air.sun },
    time: { value: 0 },
  }
  const common = `
  varying vec2 v; varying vec3 world;
  uniform sampler2D grain; uniform vec3 haze; uniform vec3 sun; uniform float time;
  vec3 veil(vec3 c){
    vec3 d=world-cameraPosition; float f=length(d)*${air.density};
    // Haze glows towards the sun.
    float toward=pow(max(0.,dot(normalize(d),sun)),6.);
    return mix(c,haze*(1.+toward*.35),1.-exp(-f*f));
  }`
  const vertexShader = `
  varying vec2 v; varying vec3 world;
  void main(){v=uv;vec4 p=modelMatrix*vec4(position,1.);world=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}`
  const asphalt = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { ...shared, ...uniforms },
    vertexShader,
    fragmentShader:
      common +
      `
  float band(float x,float r){
    float aa=min(.2,fwidth(x)*.6);
    return 1.-smoothstep(r-aa,r+aa+.001,abs(x));
  }
  float checks(float at){
    vec2 cell=floor(vec2(v.x/.96,(v.y-at)/.96));
    return step(abs(v.y-at-1.),1.92*.5)*mod(cell.x+cell.y,2.);
  }` +
      road,
  })
  const tint = (tone: Tone) => ({ value: new T.Vector3(...tone) })
  const water = new T.ShaderMaterial({
    uniforms: {
      ...shared,
      deep: tint(air.water.deep),
      near: tint(air.water.near),
      far: tint(air.water.far),
      glint: tint(air.water.glint),
    },
    vertexShader,
    fragmentShader:
      common +
      `
  uniform vec3 deep; uniform vec3 near; uniform vec3 far; uniform vec3 glint;
  void main(){
    vec2 p=world.xz;
    float a=texture2D(grain,p*.0061+time*vec2(.006,.011)).r;
    float b=texture2D(grain,p*.021-time*vec2(.013,.008)).r;
    float d=texture2D(grain,p*vec2(.11,.05)+time*.03).r;
    vec3 n=normalize(vec3((a-.5)*.2+(b-.5)*.17+(d-.5)*.12,1.,(b-.5)*.2+(a-.5)*.16));
    vec3 view=normalize(cameraPosition-world);
    float fresnel=pow(1.-max(0.,dot(view,n)),4.);
    vec3 r=reflect(-view,n);
    vec3 sky=mix(far,near,smoothstep(.0,.55,r.y));
    vec3 c=mix(deep,sky,.16+.78*fresnel);
    float shine=pow(max(0.,dot(r,sun)),90.)*2.6+pow(max(0.,dot(r,sun)),9.)*.34;
    c+=glint*shine;
    gl_FragColor=vec4(veil(c),1.);
    #include <colorspace_fragment>
  }`,
  })
  const sky = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: {
      ...shared,
      low: tint(air.sky.low),
      high: tint(air.sky.high),
      glow: tint(air.sky.glow),
      lit: tint(air.sky.lit),
      shade: tint(air.sky.shade),
      disc: tint(air.sky.disc),
    },
    vertexShader: `
  varying vec2 v; varying vec3 world;
  void main(){v=uv;world=position;gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);}`,
    fragmentShader: `
  varying vec2 v; varying vec3 world;
  uniform sampler2D grain; uniform vec3 haze; uniform vec3 sun; uniform float time;
  uniform vec3 low; uniform vec3 high; uniform vec3 glow; uniform vec3 lit; uniform vec3 shade; uniform vec3 disc;
  float cloud(vec2 p){
    return texture2D(grain,p*.0045).r*.52+texture2D(grain,p*.011+.3).r*.27+texture2D(grain,p*.026).r*.14+texture2D(grain,p*.06).r*.07;
  }
  void main(){
    vec3 d=normalize(world);
    float up=max(0.,d.y);
    float toward=max(0.,dot(d,sun));
    vec3 c=mix(haze*(1.+pow(toward,6.)*.35),low,smoothstep(0.,.2,up));
    c=mix(c,high,smoothstep(.1,.72,up));
    c+=glow*(pow(toward,7.)*.3+pow(toward,60.)*.5);
    vec2 p=d.xz/(up+.16)+time*.002;
    float body=smoothstep(.47,.72,cloud(p))*smoothstep(.02,.2,up);
    float thick=cloud(p+sun.xz*.35);
    vec3 puff=mix(lit,shade,smoothstep(.42,.72,thick));
    c=mix(c,puff*(1.+pow(toward,5.)*.7),body*.78);
    c+=disc*smoothstep(.99915,.9997,toward)*1.6*(1.-body*.5);
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }`,
  })
  const dome = new T.Mesh(new T.SphereGeometry(900, 48, 24), sky)
  dome.frustumCulled = false
  dome.renderOrder = -1
  return { asphalt, water, dome, shared }
}

// Blades and pebbles, tinted by the colours of the terrain.
export function soil() {
  const map = texture(256, 256, (c) => {
    const rand = seeded(91)
    c.fillStyle = '#d8d8d8'
    c.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 5200; i++) {
      const v = 150 + rand() * 105
      c.fillStyle = `rgba(${v},${v},${v * 0.9},.42)`
      c.fillRect(rand() * 256, rand() * 256, 1 + rand() * 2, 2 + rand() * 7)
    }
  })
  map.wrapS = map.wrapT = T.RepeatWrapping
  return new T.MeshLambertMaterial({ vertexColors: true, map, side: T.DoubleSide })
}

// Sweep a cross-section along the road. Each point is [x, y above the deck, texture x].
export type Section = [number, number, number][]
export function sweep(
  map: TrackMap,
  from: number,
  to: number,
  section: Section,
  mat: T.Material,
  height: (s: number, y: number) => number = (s, y) => (deck(map, s) ?? 0) + y,
) {
  const group = new T.Group()
  // The ramp needs short steps, and so do tight bends.
  const near = map.jump ? map.jump.lip - 40 : Infinity
  const beyond = map.jump ? map.jump.lip + map.jump.gap + 60 : Infinity
  const stride = map.touge ? 4 : 8
  for (let start = from; start < to; start += 180) {
    const end = Math.min(to, start + 180)
    const stops: number[] = []
    for (let s = start; s < end;) {
      stops.push(s)
      s += s > near && s < beyond ? 2 : stride
      if (stops.at(-1)! < near && s > near) s = near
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
    group.add(new T.Mesh(surface(position, uv, index), mat))
  }
  return group
}
export function surface(position: number[], uv: number[], index: number[], color?: number[]) {
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  if (color) geo.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  geo.setIndex(index)
  geo.computeVertexNormals()
  return geo
}

export function board(lines: string[], w: number, h: number, bg: string, ink = '#fff') {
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
export const chevron = (way: number) =>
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
export const checkered = () =>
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

export const eucalyptus = () =>
  texture(256, 512, (c) => {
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
// Two crossed cards, one metre wide and as tall as the ratio says, standing on the ground.
export function crossed(ratio: number) {
  const geo = new T.PlaneGeometry(1, ratio)
  geo.translate(0, ratio / 2 - 0.02, 0)
  const cards = [geo, geo.clone().rotateY(Math.PI / 2)]
  const merged = new T.BufferGeometry()
  for (const name of ['position', 'uv'] as const) {
    const size = name === 'uv' ? 2 : 3
    merged.setAttribute(
      name,
      new T.Float32BufferAttribute(
        cards.flatMap((g) => [...g.attributes[name].array]),
        size,
      ),
    )
  }
  merged.setIndex([...geo.index!.array, ...[...geo.index!.array].map((i) => i + 4)])
  return merged
}
// Many copies of a cut-out picture. Unlit, because crossed cards would otherwise show two different shades.
export function plant(geo: T.BufferGeometry, art: T.Texture, poses: T.Matrix4[], tint: T.Color[]) {
  const stand = new T.InstancedMesh(
    geo,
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

// Cables sag between the tips of the poles, given in order.
export function cables(tips: T.Vector3[], spread: number[]) {
  const wire: number[] = []
  for (let k = 1; k < tips.length; k++)
    for (const dx of spread)
      for (let i = 0; i < 5; i++)
        for (const t of [i / 5, (i + 1) / 5])
          wire.push(
            mix(tips[k - 1].x, tips[k].x, t) + dx,
            mix(tips[k - 1].y, tips[k].y, t) - 2.6 * t * (1 - t),
            mix(tips[k - 1].z, tips[k].z, t),
          )
  const lines = new T.BufferGeometry()
  lines.setAttribute('position', new T.Float32BufferAttribute(wire, 3))
  return new T.LineSegments(lines, new T.LineBasicMaterial({ color: 0x4a3f34 }))
}

export const paints = () => ({
  metal: matte(0xb9b2a4),
  concrete: matte(0xb5a793),
  worn: matte(0x8d8172),
  orange: matte(0xff6a1a),
  cream: matte(0xf6ecd6),
})
