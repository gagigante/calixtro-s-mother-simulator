import * as T from 'three'
import { blockBatch } from './blocks'
import { plane, texture, vehicleFactory, gradient, halo } from './models'

const modulus = 0x7fffffff
function nextSeed(seed: number) {
  // Park–Miller modulo 2^31 - 1. Each high bit folds back 31 places, so
  // adding the low and high parts needs at most one subtraction.
  const product = seed * 16807
  const folded = (product & modulus) + Math.floor(product / 0x80000000)
  return folded >= modulus ? folded - modulus : folded
}

export function addGrain(pixels: Uint8ClampedArray, power: number, seed: number) {
  for (let i = 0; i < pixels.length; i += 4) {
    seed = nextSeed(seed)
    const offset = power * (seed / modulus - 0.5)
    pixels[i] += offset
    pixels[i + 1] += offset
    pixels[i + 2] += offset
  }
  return seed
}

// The fly-through is built once and released before the player can enter the garage.
export function buildAvenue() {
  const root = new T.Group()
  let seed = 103
  const rand = () => (seed = nextSeed(seed)) / modulus
  const pick = <T>(a: T[]) => a[Math.floor(rand() * a.length)]
  const blocks = blockBatch()
  const materials = new Map<number, T.MeshBasicMaterial>()
  const basic = (color: number) => {
    if (!materials.has(color)) materials.set(color, new T.MeshBasicMaterial({ color }))
    return materials.get(color)!
  }
  const block = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number | T.Material,
  ) => blocks.box(typeof color === 'object' ? color : basic(color), w, h, d, x, y, z)
  const mat = (map: T.Texture) => new T.MeshBasicMaterial({ map })
  function grain(c: CanvasRenderingContext2D, w: number, h: number, power: number) {
    const data = c.getImageData(0, 0, w, h)
    seed = addGrain(data.data, power, seed)
    c.putImageData(data, 0, 0)
  }
  const flare = texture(128, 128, (c) => {
    halo(c, 64, 64, 64, 64, '#ffffff32')
    halo(c, 64, 64, 33, 33, '#ffffff48')
    halo(c, 64, 64, 12, 12, '#ffffffbd')
    halo(c, 64, 64, 64, 1.6, '#ffffff8a')
    halo(c, 64, 64, 4, 4, '#ffffffff')
  })
  const flares = new Map<number, T.SpriteMaterial>(),
    stars: number[] = [],
    dots: number[] = [],
    radii: number[] = []
  function light(x: number, y: number, z: number, s: number, col: number, parent?: T.Group) {
    if (!parent) {
      stars.push(x, y, z)
      dots.push(...new T.Color(col).toArray())
      radii.push(s)
      return
    }
    if (!flares.has(col))
      flares.set(
        col,
        new T.SpriteMaterial({
          map: flare,
          color: col,
          blending: T.AdditiveBlending,
          depthWrite: false,
          transparent: true,
        }),
      )
    const p = new T.Sprite(flares.get(col))
    p.position.set(x, y, z)
    p.scale.set(s, s, 1)
    parent.add(p)
  }
  // Paint the lanes, crosswalks and reflections into a single road texture.
  const asphalt = texture(4096, 768, (c) => {
    c.fillStyle = '#161924'
    c.fillRect(0, 0, 4096, 768)
    for (const y of [0, 768])
      for (let x = 0; x < 4200; x += 192) {
        const hot = rand() > 0.32
        halo(c, x, y, 166, 416, hot ? '#f6ba7539' : '#66caff38')
        halo(c, x, y, 89, 260, hot ? '#ffd99655' : '#73cbff55')
        for (let j = 0; j < 175; j++) {
          c.fillStyle = hot ? '#fbe4ad21' : '#97caff25'
          c.fillRect(
            x + rand() * 56 - 28,
            y + (y === 0 ? 1 : -1) * rand() * 155,
            rand() * 32,
            rand() * 3,
          )
        }
      }
    for (const y of [0, 1])
      for (let x = 0; x < 4096; x += 57) {
        const col = pick(['#5b92d4', '#ff4543', '#ffc38b', '#449fb3', '#e2864a'])
        halo(c, x, 768 * y, 26, 170 + rand() * 390, col + '24')
      }
    for (let i = 0; i < 450; i++) {
      const y = rand() * 768
      c.fillStyle = rand() < 0.6 ? '#08091429' : '#afbbd512'
      c.fillRect(rand() * 4096, y, rand() * 600, rand() * 3)
    }
    for (const y of [60, 171, 315, 456, 594, 705]) {
      gradient(c, 0, y - 40, 0, y + 40, ['#06071300', '#02020b82', '#06071300'])
      c.fillRect(0, y - 40, 4096, 80)
    }
    const stripe = (y: number, t: number, col: string) => {
      c.fillStyle = col
      c.fillRect(0, y, 4096, t)
    }
    for (const y of [11, 751]) stripe(y, 5, '#b9b6ac')
    for (const y of [377, 386]) stripe(y, 5, '#dc992f')
    for (const y of [196, 567])
      for (let x = 0; x < 4096; x += 89) {
        c.fillStyle = '#cac7bb'
        c.fillRect(x, y, 39, 6)
      }
    for (const xx of [1220, 1869, 2415, 3678]) {
      c.fillStyle = '#272732'
      c.fillRect(xx - 103, 0, 206, 768)
      for (const sign of [-1, 1]) {
        c.fillStyle = '#a3a1a6'
        c.fillRect(xx + sign * 143, 0, 3, 768)
        for (let x = 0; x < 5; x++) c.fillRect(xx + sign * (100 + x * 8), 9, 4, 750)
      }
    }
    for (let x = 0; x < 4096; x += 256) {
      c.fillStyle = '#05071566'
      c.fillRect(x, 0, 1, 768)
    }
    grain(c, 4096, 768, 26)
  })
  block(-96, -0.42, 40, 650, 0.6, 340, 0x151520)
  blocks.plane(mat(asphalt), 480, 20, -96, 0, 40, true)
  const curb = mat(
    texture(512, 256, (c) => {
      c.fillStyle = '#282834'
      c.fillRect(0, 0, 512, 256)
      for (let x = 0; x < 512; x += 64) {
        c.fillStyle = '#151520'
        c.fillRect(x, 0, 2, 256)
      }
      for (let y = 0; y < 256; y += 64) c.fillRect(0, y, 512, 2)
      grain(c, 512, 256, 19)
    }),
  )
  curb.map!.wrapS = curb.map!.wrapT = T.RepeatWrapping
  curb.map!.repeat.set(30, 3)
  for (const side of [-1, 1]) {
    block(-96, 0, 40 + side * 25, 480, 0.22, 30, 0x38343e)
    blocks.plane(curb, 480, 30, -96, 0.144, 40 + side * 25, true)
    block(-96, 0.158, 40 + side * 10.12, 480, 0.05, 0.24, 0x938d8b)
  }
  const skins = [0, 1, 2, 3, 4].map((k) =>
    mat(
      texture(512, 1024, (c) => {
        const w = [32, 22, 42, 26, 32][k],
          h = [58, 44, 50, 46, 38][k]
        gradient(c, 0, 0, 512, 0, ['#28263a', '#101424', '#212637', '#141624'])
        c.fillRect(0, 0, 512, 1024)
        for (let y = 3; y < 1024; y += h) {
          c.fillStyle = '#0a101b'
          c.fillRect(0, y, 512, h * 0.8)
          for (let x = 3; x < 512; x += w) {
            const a = rand(),
              bright = a > 0.66
            const palette = bright
              ? rand() < 0.5
                ? ['#fff7d3', '#cc9962', '#574141']
                : ['#dcf9ff', '#8da6c8', '#445067']
              : ['#0b1021', '#1d2739', '#101626']
            gradient(c, 0, y, 0, y + h * 0.8, palette)
            c.globalAlpha = bright ? 0.3 + rand() * 0.65 : 1
            c.fillRect(x, y + 1, w - 4, h * 0.74)
            c.globalAlpha = 1
            c.fillStyle = '#070b17aa'
            c.fillRect(x, y + h * 0.2, w - 4, 2)
            c.fillRect(x + w * 0.65, y + 2, 2, h * 0.77)
            if (rand() < 0.6) c.fillRect(x, y + h * 0.48, w - 3, rand() * 9)
          }
          c.fillStyle = '#7172786e'
          c.fillRect(0, y + h - 2, 512, 1)
        }
        for (let x = 0; x < 512; x += w * 4) {
          c.fillStyle = '#1c1d27'
          c.fillRect(x, 0, 6, 1024)
        }
        gradient(c, 0, 0, 0, 1024, ['#06071589', '#0b0d1c2a', '#0a0c1a85'])
        c.fillRect(0, 0, 512, 1024)
      }),
    ),
  )
  const amber = 0xffb668,
    cyan = 0x54d7fd,
    red = 0xff3539
  function tower(x: number, z: number, w: number, d: number, h: number, k: number, trim = 0) {
    block(x, h / 2, z, w, h, d, skins[k])
    const edge = k % 2 ? 0x333243 : 0x303547
    for (const a of [-1, 1])
      for (const b of [-1, 1]) block(x + (a * w) / 2, h / 2, z + (b * d) / 2, 1, h, 1, edge)
    for (const y of [h, h * 0.54, 5.4]) block(x, y, z, w + 1, 0.6, d + 1, edge)
    block(x, h + 1.5, z, w * 0.73, 3, d * 0.8, 0x161924)
    if (trim) {
      block(x, h + 0.42, z, w + 1.1, 0.24, d + 1.1, trim)
      block(x, 5.72, z, w + 1.05, 0.14, d + 1.05, trim)
      for (const a of [-1, 1]) {
        block(x + a * w * 0.4, h * 0.5, z, w * 0.024, h, d + 0.9, edge)
        block(x + a * w * 0.4, h * 0.5, z, w * 0.006, h, d + 0.95, trim)
      }
    }
    light(x, h + 3.31, z, 4, red)
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < (side === -1 ? 8 : 16); i++)
      tower(
        -304 + 32 * i,
        40 + side * (64 + rand() * 31),
        26 + rand() * 12,
        27,
        26 + rand() * 82,
        i % 5,
        rand() > 0.65 ? pick([cyan, amber, red]) : 0,
      )
    for (let i = 0; i < 12; i++) {
      const x = -306 + i * 38
      if (side === -1 && x > -54 && x < 113) continue
      if (side === -1 && i === 1) continue
      // The wider opening tower occupies lot 1. Set back the facing edge of each
      // neighbour by eight metres, keeping its outer edge on the regular grid.
      const besideOpeningTower = side === -1 && (i === 0 || i === 2)
      tower(
        besideOpeningTower ? x + (i - 1) * 4 : x,
        40 + side * 30,
        besideOpeningTower ? 25 : 33,
        22,
        18 + rand() * 45,
        (i + 1) % 5,
        i % 3 === 1 ? pick([amber, cyan]) : 0,
      )
    }
  }
  for (let i = 0; i < 6; i++)
    tower(108 + rand() * 25, -28 + i * 29, 27, 28, 22 + rand() * 75, i % 5, i % 2 ? amber : 0)
  tower(-268, 9, 53, 24, 33, 3)
  const signFont = 'italic 92px "Russo One", sans-serif'
  const fontReady = document.fonts.load(signFont)
  function sign(label: string, col: string) {
    function paint(c: CanvasRenderingContext2D) {
      c.save()
      c.fillStyle = '#0d101d'
      c.fillRect(0, 0, 1024, 128)
      c.textAlign = 'center'
      c.font = signFont
      c.fillStyle = col
      c.shadowColor = col
      c.shadowBlur = 12
      c.fillText(label, 512, 96, 940)
      c.fillRect(0, 3, 1024, 3)
      c.fillRect(0, 122, 1024, 3)
      c.restore()
    }
    const map = texture(1024, 128, paint)
    // Font requests can finish after the first frame. Keep the camera independent of loading.
    fontReady.then(
      () => {
        if (!root.parent) return
        paint(map.image.getContext('2d')!)
        map.needsUpdate = true
      },
      () => {},
    )
    return mat(map)
  }
  const signs = [
    'CALIX  MOTORS',
    'AVENIDA  021',
    'GARAGEM',
    'AUTO  PEÇAS',
    'HOTEL  ORLA',
    'PNEUS',
    'POSTO  24H',
    'CENTRO',
    'RIO  CLUB',
  ]
  const litSigns = signs.map((s, i) => sign(s, ['#fd5849', '#81d9ff', '#ffce82', '#fff1ce'][i % 4]))
  const showroom = mat(
    texture(512, 256, (c) => {
      gradient(c, 0, 0, 0, 256, ['#0c0e1b', '#cab99a', '#484757', '#1b202a'])
      c.fillRect(0, 0, 512, 256)
      for (let x = 0; x < 512; x += 64) {
        c.fillStyle = '#171728'
        c.fillRect(x, 0, 8, 256)
        c.fillRect(x + 7, 115, 64, 8)
        c.fillStyle = '#ffe2b2'
        c.fillRect(x + 16, 29, 40, 4)
        c.fillStyle = '#151823aa'
        c.fillRect(x + rand() * 26, 95, 27, rand() * 120 + 40)
      }
    }),
  )
  for (const side of [-1, 1])
    for (let i = 0; i < 27; i++) {
      const x = -298 + i * 15.8
      if (Math.abs(x) < 49 && side === -1) continue
      if (i % 5 === 0) {
        block(x, 3.3, 40 + side * 18.4, 15.75, 6.6, 1.18, 0x1d1e2c)
        for (let j = -2; j <= 2; j++) block(x, 2.5 + j * 0.88, 40 + side * 17.4, 14.6, 0.36, 1, 0x232331)
        for (const j of [-6, 0, 6]) block(x + j, 3, 40 + side * 17, 1.08, 6, 1.1, 0x272535)
        block(x, 5.36, 40 + side * 16.2, 15.7, 0.11, 0.81, cyan)
        continue
      }
      const z = 40 + side * 16
      block(x, 2.6, z + side * 2, 15.6, 5.2, 4, 0x20202e)
      block(x, 2, z, 14.7, 3.83, 0.1, showroom)
      block(x, 4.2, z, 15.9, 0.36, 1.45, 0x49424a)
      block(x, 4.9, z, 15.8, 1.25, 0.26, 0x11111b)
      block(x, 4.87, z - 0.2 * side, 11.4, 1.27, 0.28, litSigns[(i + (side + 1) * 2) % 9])
      for (const dx of [-7, 7]) block(x + dx, 2, z - 0.6 * side, 0.44, 4, 0.44, 0x514b4c)
    }
  const pool = mat(texture(128, 128, (c) => halo(c, 64, 64, 64, 64, '#ffcd843f')))
  pool.transparent = true
  pool.depthWrite = false
  pool.blending = T.AdditiveBlending
  for (const side of [-1, 1])
    for (let x = -312; x <= 140; x += 22) {
      if (side === -1 && x > -43 && x < 45) continue
      const z = 40 + side * 10.8
      block(x, 3.5, z, 0.155, 7, 0.155, 0x151622)
      block(x, 0.74, z, 0.32, 1.48, 0.32, 0x262638)
      block(x, 7, z - side * 1.02, 0.145, 0.152, 2.15, 0x434051)
      block(x, 6.88, z - side * 2.1, 0.43, 0.19, 1.37, 0xffedbf)
      light(x, 6.78, z - side * 2.14, 6.2, 0xffd39c)
      blocks.plane(pool, 15, 14, x, 0.16, z - side * 1.6, true)
    }
  for (let j = 0; j < 4; j++) {
    const z = j % 2 === 0 ? 1 : -1,
      x = -202 + 44 * j
    block(x, 2.5, 40 + z * 13.9, 0.37, 5, 1.1, 0x252433)
    block(x, 4.88, 40 + z * 13.9, 5.7, 0.25, 2, 0x2d3442)
    block(x, 4.95, 40 + z * 13.9, 5.8, 0.04, 2.08, 0xfea350)
  }
  for (let x = -40; x <= 40; x += 5) {
    block(x, 0.59, 20, 0.34, 1.07, 0.34, 0x20232c)
    block(x, 1.04, 20, 0.37, 0.18, 0.37, 0xffdb8c)
    light(x, 1.06, 20.18, 2, amber)
    blocks.plane(pool, 6, 10, x, 0.174, 20, true)
  }
  for (let x = -32; x < 32; x += 5.33) blocks.plane(pool, 7, 13, x + 2.66, 0.18, 1.3, true)
  for (const x of [-193, -117, -53, 95]) {
    for (const side of [-1, 1]) {
      block(x, 3.55, 40 + side * 10.25, 0.2, 7.1, 0.2, 0x242231)
      block(x, 7, 40 + side * 6, 0.19, 0.15, 8.6, 0x2b2c35)
      for (const n of [3, 7]) {
        block(x, 6.08, 40 + side * n, 0.44, 1.9, 0.76, 0x151829)
        const green = side > 0
        const y = green ? 5.54 : 6.65
        block(x - 0.27, y, 40 + side * n, 0.12, 0.36, 0.38, green ? 0x51ffd3 : red)
        light(x - 0.42, y, 40 + side * n, 3.5, green ? 0x22ffd1 : red)
      }
    }
  }
  // Landmark on the left of the approach. The arch facade stays unchanged.
  block(-32.04, 32, -9, 0.08, 64, 18, skins[3])
  for (let j = 0; j < 16; j++) block(-32.14, 4 * j + 4, -9, 0.33, 0.26, 18.12, 0x454047)

  // Batch distant lights as points and size them in physical screen pixels.
  const points = new T.BufferGeometry()
  points.setAttribute('position', new T.Float32BufferAttribute(stars, 3))
  points.setAttribute('color', new T.Float32BufferAttribute(dots, 3))
  points.setAttribute('diameter', new T.Float32BufferAttribute(radii, 1))
  const lampMat = new T.ShaderMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { flare: { value: flare }, h: { value: 720 } },
    vertexShader: `
      attribute float diameter;
      uniform float h;
      varying vec3 tint;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * p;
        gl_PointSize = clamp(diameter * h * .5 * projectionMatrix[1][1] / (-p.z), 1., 650.);
        tint = color * (1. - smoothstep(75., 180., -p.z));
      }`,
    fragmentShader: `
      uniform sampler2D flare;
      varying vec3 tint;
      void main() {
        gl_FragColor = vec4(tint, texture2D(flare, gl_PointCoord).a);
        #include <colorspace_fragment>
      }`,
  })
  const street = blocks.finish()
  const bulbs = new T.Points(points, lampMat)
  root.add(street, bulbs)
  const key = new T.DirectionalLight(0xffd0a8, 1.8)
  key.position.set(3, 8, 4)
  root.add(new T.HemisphereLight(0xc9dcff, 0x81594b, 1.25), key)
  const cars: { car: T.Group; start: number; z: number; dir: number }[] = []
  const env = texture(512, 256, (c) => {
    gradient(c, 0, 0, 0, 256, ['#212336', '#3d4565', '#ffdcac', '#12152a', '#151528'])
    c.fillRect(0, 0, 512, 256)
  })
  env.mapping = T.EquirectangularReflectionMapping
  const makeSedan = vehicleFactory(env, 0)
  for (const [start, z, dir, color] of [
    [-221, 46, 1, '#dc282b'],
    [-141, 37, -1, '#b7c7e0'],
    [-164, 44, 1, '#ff622b'],
    [-89, 33, -1, '#dd353c'],
    [-71, 47, 1, '#9299ae'],
    [46, 38, -1, '#aab3cd'],
  ] as const) {
    const car = makeSedan(color)
    car.rotation.y = (-Math.PI / 2) * dir
    root.add(car)
    for (const s of [-1, 1]) {
      light(0.6 * s, 0.67, -2.3, 3.2, 0xffecd0, car)
      light(0.68 * s, 0.72, 2.38, 2, 0xff162e, car)
      plane(car, pool, 1.92, 7, s * 0.62, 0.06, -4.1, true)
    }
    cars.push({ car, start, z, dir })
  }
  function update(t: number, cam: T.Camera, screenHeight: number) {
    lampMat.uniforms.h.value = screenHeight
    street.visible = bulbs.visible = t < 3.93
    for (const { car, start, z, dir } of cars) {
      car.position.set(start + dir * (t - 1.55) * 13, 0.01, z)
      const dx = car.position.x - cam.position.x
      car.visible = t < 3.38 && dx >= -6 && dx < 130
    }
  }

  function dispose() {
    root.removeFromParent()
    // Vehicle paints and buffers belong to this shot. The generic wheel, shadow,
    // and plate materials in models.ts are shared with race traffic.
    const geometries = new Set<T.BufferGeometry>()
    const finishes = new Set<T.Material>()
    const maps = new Set<T.Texture>([env, flare])
    root.traverse((item) => {
      if (item instanceof T.Mesh || item instanceof T.Points) {
        geometries.add(item.geometry)
        const material = item.material
        if (item.parent === street || material instanceof T.MeshPhongMaterial) {
          finishes.add(material)
          if (material.map) maps.add(material.map)
        }
      }
    })
    for (const geometry of geometries) geometry.dispose()
    for (const material of finishes) material.dispose()
    for (const material of flares.values()) material.dispose()
    for (const map of maps) map.dispose()
    lampMat.dispose()
  }
  return { root, update, dispose }
}
