import * as T from 'three'
import { batch, box, flat, glow, plane, texture } from './models'
import { center } from './simulation'

export function asphalt() {
  // The shader samples only red. getRandomValues accepts up to 64 KiB per call.
  const size = 512
  const noise = new Uint8Array(size * size)
  const chunk = 64 * 1024
  for (let i = 0; i < noise.length; i += chunk) crypto.getRandomValues(noise.subarray(i, i + chunk))
  const grain = new T.DataTexture(noise, size, size, T.RedFormat)
  grain.wrapS = grain.wrapT = T.RepeatWrapping
  grain.magFilter = T.LinearFilter
  grain.minFilter = T.LinearMipmapLinearFilter
  grain.anisotropy = 4
  grain.generateMipmaps = true
  grain.needsUpdate = true
  return new T.ShaderMaterial({
    uniforms: { grain: { value: grain }, dark: { value: 0 }, fogTint: { value: new T.Color() } },
    vertexShader: `
  varying vec2 v; varying float depth;
  void main(){
   v=uv;vec4 p=modelViewMatrix*vec4(position,1.);depth=-p.z;gl_Position=projectionMatrix*p;
  }`,
    fragmentShader: `
  varying vec2 v; varying float depth;
  uniform sampler2D grain; uniform float dark;uniform vec3 fogTint;
  float band(float x,float r){
    float aa=min(.16,fwidth(x)*.55);
    return 1.-smoothstep(r-aa,r+aa+.001,abs(x));
  }
  void main(){
   float x=v.x,z=v.y;
   float grit=texture2D(grain,v*.116).r;
   float puddle=texture2D(grain,v*vec2(.003,.001)).r;
   float wet=texture2D(grain,v*vec2(.003,.044)).r;
   float f=clamp(wet*.49+grit*.4+puddle*.4-.24,0.,1.);
   float light=pow(max(0.,cos(z*.261799)),6.);
   vec3 c=vec3(.026,.023,.046)*(.42+grit*1.3+puddle*.32);
   float marks=abs(mod(x,3.85)-1.925);
   c*=1.-.24*band(marks-.86,.21);
   float shine=pow(f,3.)*(1.+light*2.);
   float pool=pow(max(0.,cos(z*.261799+.67)),7.);
   float lamps=exp(-abs(abs(x)-5.5+grit*.22)*1.42)*pool;
   c+=mix(vec3(.97,.4,.2),vec3(.12,.63,1.),dark)*lamps*f*f*1.44;
   c+=mix(vec3(.42,.095,.047),vec3(.06,.08,.21),dark)*shine*(.31+.55*band(x,1.5));
   c+=vec3(.1,.05,.16)*shine;
   c+=mix(vec3(1.,.22,.1),vec3(.36,.08,1.),dark)*pow(f,2.)*smoothstep(4.,8.,abs(x))*(.3+light);
   float stripe=band(marks-1.925,.08)*step(mod(z,11.),4.)*step(abs(x),6.);
   c+=vec3(.44,.39,.47)*(.58+grit)*max(stripe,band(abs(x)-7.61,.106));
   c+=vec3(1.,.36,.021)*band(abs(x)-7.93,.043);
   c=mix(c,fogTint,smoothstep(40.,356.,depth)*.94);
   gl_FragColor=vec4(c,1.);
   #include <colorspace_fragment>
  }`,
  })
}

export function road() {
  const mat = asphalt()
  const geo = new T.PlaneGeometry(17, 480, 1, 120)
  const pos = geo.attributes.position,
    uv = geo.attributes.uv
  const strip = new T.Mesh(geo, mat)
  strip.frustumCulled = false
  let lastBase: number | undefined
  function update(s: number, dark: number, fog: T.Color, slope: number) {
    mat.uniforms.dark.value = dark
    mat.uniforms.fogTint.value.copy(fog)
    const base = Math.floor(s / 4) * 4
    const origin = center(s)
    // Texture coordinates only move with the 4 m grid, including the 10 km wrap.
    const updateUV = base !== lastBase
    const wrap = Math.floor(s / 10000) * 10032
    for (let i = 0; i <= 120; i++) {
      const d = base + 436 - i * 4
      const offset = center(d) - origin - slope * (d - s)
      for (let j = 0; j < 2; j++) {
        const x = j === 0 ? -8.5 : 8.5
        pos.setXYZ(i * 2 + j, offset + x, 0, s - d)
        if (updateUV) uv.setXY(i * 2 + j, x, d - wrap)
      }
    }
    pos.needsUpdate = true
    if (updateUV) uv.needsUpdate = true
    lastBase = base
  }
  return { strip, update }
}

function palmTexture() {
  return texture(512, 768, (c) => {
    c.fillStyle = '#100c20'
    c.strokeStyle = '#100c20'
    c.beginPath()
    c.moveTo(270, 768)
    c.quadraticCurveTo(305, 490, 250, 211)
    c.lineTo(260, 210)
    c.quadraticCurveTo(325, 495, 300, 768)
    c.fill()
    for (let k = 0; k < 17; k++) {
      const a = k * 2.4,
        x = Math.cos(a) * 205,
        y = Math.sin(a) * 150 + 30
      const h = 70 + Math.random() * 153
      const point = (t: number) => [255 + x * t, 213 + y * t - h * t * (1 - t) * 2]
      c.lineWidth = 3
      c.beginPath()
      c.moveTo(255, 213)
      for (let i = 0; i <= 64; i++) {
        const [px, py] = point(i / 64)
        c.lineTo(px, py)
      }
      c.stroke()
      for (let i = 6; i < 63; i += 1.5) {
        const t = i / 64,
          [px, py] = point(t)
        for (const s of [-1, 1]) {
          const len = Math.sin(t * Math.PI) * (0.18 + 0.89 * Math.random())
          const ex = px + (x * 0.13 + s * 22) * len,
            ey = py + (43 + s * 14) * len
          c.beginPath()
          c.moveTo(px, py)
          c.quadraticCurveTo(ex, py + 8, ex + x * 0.06, ey)
          c.lineTo(px + x * 0.027, py + 3)
          c.fill()
        }
      }
    }
  })
}
const palm = new T.MeshBasicMaterial({ map: palmTexture(), alphaTest: 0.4, side: T.DoubleSide })
const steel = flat(0x252137),
  trim = new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true }),
  steel2 = flat(0x443654),
  edge = flat(0x9f7495),
  stripe = flat(0xffae52)
const violet = flat(0x956fff),
  pink = flat(0xff1c77),
  ice = flat(0x8eeaff),
  bulb = flat(0xffedcc)
const trimColors = new Set([steel2, edge, stripe, violet, pink])
const light = glow(0xff9752),
  magenta = glow(0xff1485),
  blue = glow(0x55aaff)
function windows(k: number) {
  const t = texture(256, 768, (c) => {
    c.fillStyle = ['#18162c', '#171529', '#25162e'][k]
    c.fillRect(0, 0, 256, 768)
    for (let y = 0; y < 768; y += 16) {
      for (let x = 0; x < 256; x += 13) {
        c.fillStyle =
          Math.random() < 0.39
            ? ['#ffb371', '#ffdbab', '#a8bbff', '#73cbea', '#ac86e8'][Math.floor(Math.random() * 5)]
            : '#342947'
        c.globalAlpha = 0.18 + Math.random() * 0.82
        c.fillRect(x, y, 10, 7)
      }
    }
  })
  return new T.MeshBasicMaterial({ map: t })
}
const city = [0, 1, 2].map(windows)
// Only deterministic maps can wait. Keep palm and window randomness in its original order.
const paints: (() => void)[] = []
function raceTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  return texture(w, h, draw, paints)
}
function prepareArt() {
  for (const paint of paints) paint()
  paints.length = 0
}
const boardwalk = new T.MeshBasicMaterial({
  map: raceTexture(256, 256, (c) => {
    c.fillStyle = '#393144'
    c.fillRect(0, 0, 256, 256)
    for (let i = -2; i < 10; i++) {
      c.beginPath()
      for (let j = 0; j <= 256; j += 2) c.lineTo(j, i * 32 + 12 * Math.sin((j * Math.PI) / 64))
      c.strokeStyle = '#796270'
      c.lineWidth = 12
      c.stroke()
    }
  }),
})
const wall = new T.MeshBasicMaterial({
  map: raceTexture(512, 256, (c) => {
    c.fillStyle = '#191528'
    c.fillRect(0, 0, 512, 256)
    for (let j = 0; j < 4; j++) {
      for (let i = 0; i < 4; i++) {
        c.fillStyle = '#322941'
        c.fillRect(i * 128 + 2, j * 64 + 2, 124, 60)
        c.fillStyle = '#41354d'
        c.fillRect(i * 128 + 2, j * 64 + 2, 124, 2)
      }
    }
  }),
})
const messages = ['CALIX, ATENDE!', 'É A SUA MÃE', 'SEM FREIO', 'DUB  //  REMIX'].map(
  (label, i) =>
    new T.MeshBasicMaterial({
      map: raceTexture(512, 170, (c) => {
        c.fillStyle = i % 2 ? '#161229' : '#f51264'
        c.fillRect(0, 0, 512, 170)
        c.strokeStyle = i % 2 ? '#14d7ff' : '#ffcbd9'
        c.lineWidth = 5
        c.strokeRect(9, 9, 494, 152)
        c.fillStyle = '#fff'
        c.font = 'italic 900 67px sans-serif'
        c.textAlign = 'center'
        c.fillText(label, 256, 109, 443)
      }),
    }),
)
function board(label: string, bg: string) {
  return new T.MeshBasicMaterial({
    map: raceTexture(1024, 180, (c) => {
      c.fillStyle = '#100b21'
      c.fillRect(0, 0, 1024, 180)
      c.fillStyle = bg
      c.fillRect(0, 0, 1024, 8)
      c.fillRect(0, 172, 1024, 8)
      c.font = 'italic 900 100px sans-serif'
      c.textAlign = 'center'
      c.fillStyle = 'white'
      c.fillText(label, 512, 125, 840)
      // Match the slanted label without requiring a fallback font for the arrows.
      c.fillStyle = bg
      c.beginPath()
      for (const x of [32, 945]) {
        c.moveTo(x + 33, 43.5)
        c.lineTo(x + 42, 43.5)
        c.lineTo(x + 28, 99.5)
        c.lineTo(x + 47, 99.5)
        c.lineTo(x + 18, 123)
        c.lineTo(x, 99.5)
        c.lineTo(x + 19, 99.5)
        c.closePath()
      }
      c.fill()
    }),
  })
}
const signs = [
  board('IPANEMA', '#ff4186'),
  board('CENTRO', '#00e6ff'),
  board('TÚNEL REMIX', '#ff4186'),
  board('PONTE DA BAÍA', '#00e6ff'),
]
export function gantry(d: number) {
  prepareArt()
  const g = new T.Group()
  for (const s of [-1, 1]) {
    box(g, steel, 0.26, 8, 0.36, 8 * s, 4, 0)
    box(g, steel2, 0.32, 0.18, 1.3, 8 * s, 7, 0)
  }
  box(g, steel, 16.45, 0.29, 0.48, 0, 6.4, 0)
  plane(g, signs[d], 10, 1.76, 0, 6.9, 0.26)
  return batch(g)
}

export function tile(section: number, id: number) {
  prepareArt()
  const g = new T.Group()
  for (const s of [-1, 1]) {
    const x = s * 8.36
    box(g, steel, 0.38, 0.64, 24.26, x, 0.28, 0)
    box(g, edge, 0.4, 0.052, 24.3, x, 0.63, 0)
    box(g, steel2, 0.39, 0.15, 24.26, x, 0.36, 0)
    for (let i = -10; i < 12; i += 4) {
      box(g, section === 2 ? ice : stripe, 0.03, 0.113, 0.44, x - s * 0.205, 0.45, i)
    }
    if (section === 2) {
      const lamp = id % 2 ? ice : pink
      box(g, wall, 0.45, 9, 24.1, s * 8.74, 4, 0)
      for (let i = -12; i < 12; i += 6) {
        box(g, steel2, 0.46, 8, 0.36, s * 8.38, 4, i)
        box(g, lamp, 0.49, 5, 0.086, s * 8.32, 4.25, i)
        box(g, lamp, 8.5, 0.1, 0.13, s * 4.25, 6.74, i)
      }
      box(g, lamp, 0.32, 0.1, 24.05, s * 8.2, 1.31, 0)
      box(g, wall, 8.9, 0.3, 24.1, s * 4.32, 7, 0)
      box(g, bulb, 0.18, 0.14, 23.25, s * 4.64, 6.63, 0)
      plane(g, id % 2 ? blue : magenta, 6, 8, s * 8, 3.4, 2)
      continue
    }
    const z = 0
    box(g, steel, 0.14, 8.6, 0.14, x, 4.3, z)
    box(g, steel, 0.12, 2.45, 0.12, x - s * 0.9, 8.94, z).rotation.z = s * 1.16
    box(g, bulb, 1.42, 0.103, 0.34, x - s * 2.32, 9.386, z)
    plane(g, section === 1 ? blue : light, 5.8, 4.7, x - s * 2.34, 9.33, z + 0.2)
    if (section === 0 || section === 1) {
      const h = 9 + ((id * 17 + s * 4 + 10) % 7)
      plane(g, boardwalk, 6, 24.5, s * 11.35, 0.04, 0, true)
      box(g, steel, 0.19, 0.34, 24.5, s * 14.2, 0.13, 0)
      box(g, edge, 0.21, 0.043, 24.5, s * 14.2, 0.31, 0)
      if (s < 0 || section === 1) box(g, steel, 28, 0.13, 24.5, s * 28, -0.09, 0)
      plane(g, palm, h * 0.68, h, s * (10 + (id % 3)), h / 2, 8)
      if (section === 0) {
        if (id % 2) plane(g, palm, h * 0.49, h * 0.8, s * 13.5, h * 0.4, -5)
        if (s === 1 || id === 2) continue
      }
      for (let i = 0; i < 2; i++) {
        const k = (id + i + (s === 1 ? 1 : 0)) % 3
        const height = section === 0 ? 21 + id * 5 + i * 8 : 20 + ((id * 21 + i * 11 + s * 7 + 42) % 47)
        const bx = s * (section === 0 ? 29 + id * 3 + i * 5 : 20 + i * 10)
        box(g, city[k], 11, height, 13.9, bx, height * 0.5 - 1, i * 12 - 6)
        if ((i === 0 && id === 1 && s < 0) || (section === 1 && i === 1 && id === 3 && s > 0)) {
          const loc = section === 0 ? 0 : 2
          plane(g, messages[loc + (s > 0 ? 1 : 0)], 9, 3, 19 * s, 6, 3)
          box(g, steel, 0.26, 5, 0.23, 19 * s, 2.5, 2.9)
        }
        if (section === 1) {
          box(
            g,
            k === 0 ? pink : k === 1 ? ice : violet,
            0.071,
            height,
            0.071,
            bx - s * 5.52,
            height * 0.5,
            i * 12 + 1.1,
          )
          box(g, k === 0 ? pink : ice, 11, 0.17, 0.1, bx, 8, i * 12 + 1.12)
          box(g, steel2, 11, 0.43, 14.2, bx, 7.7, i * 12 - 6)
          plane(g, k === 0 ? magenta : blue, 8, 9, bx - s * 5.6, 7, i * 12 + 1.2)
        }
      }
    } else {
      const top = id % 4 === 0
      if (top) {
        box(g, steel2, 1.4, 29, 2.5, s * 9, 14, 0)
        box(g, steel2, 9.4, 1.1, 2.5, s * 4.61, 24, 0)
        box(g, ice, 0.16, 28, 0.22, s * 8.36, 14, 1.3)
        box(g, violet, 9, 0.14, 0.15, s * 4.5, 23.4, 1.29)
      }
      const offset = id % 4
      for (let i = 0; i < 4; i++) {
        const dz = offset * 24 + i * 6 - 12
        const heightAt = (d: number) => 4 + 23 * (1 - Math.abs(d < 48 ? d : d - 96) / 48) ** 2
        const height = heightAt(dz),
          next = heightAt(dz + 6)
        const cable = box(
          g,
          edge,
          0.18,
          0.18,
          Math.hypot(6, next - height) + 0.14,
          s * 9.1,
          (height + next) / 2,
          9 - i * 6,
        )
        cable.rotation.x = Math.atan2(next - height, 6)
        box(g, edge, 0.068, height, 0.068, s * 9.1, height / 2, 12 - i * 6)
        box(g, ice, 0.23, 0.25, 0.26, s * 9.1, height, 12 - i * 6)
      }
      box(g, violet, 0.11, 0.08, 24, s * 8.34, 0.9, 0)
    }
  }
  // Keep the original paint order for overlapping trim. Rails and lights stay separate.
  const boxes = g.children.filter(
    (o): o is T.Mesh<T.BoxGeometry, T.MeshBasicMaterial> =>
      o instanceof T.Mesh && trimColors.has(o.material),
  )
  boxes.sort((a, b) => a.material.id - b.material.id)
  for (const box of boxes) {
    const geometry = box.geometry
    const colors = new Float32Array(geometry.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) box.material.color.toArray(colors, i)
    geometry.setAttribute('color', new T.BufferAttribute(colors, 3))
    geometry.deleteAttribute('normal')
    geometry.deleteAttribute('uv')
    box.material = trim
    g.add(box)
  }
  return batch(g)
}
