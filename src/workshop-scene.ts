import * as T from 'three'
import { batch, flat, glow, gradient, halo, matte, plane, shadow, texture } from './models'

// Two different tile sizes keep the combined grain from repeating across the surface.
function grain(c: CanvasRenderingContext2D, random: () => number, floor: boolean) {
  const { width, height } = c.canvas
  const density = (floor ? 155000 : 55000) / (width * height)
  for (const size of [197, 233]) {
    const tile = document.createElement('canvas')
    tile.width = tile.height = size
    const brush = tile.getContext('2d')!
    brush.fillStyle = '#10142033'
    // Include specks that cross the top and left edges, avoiding seams.
    const count = (density * (size + 4) ** 2) / 2
    for (let i = 0; i < count; i++) {
      const x = random() * (size + 4) - 4
      const y = random() * (size + 4) - 4
      if (floor) {
        brush.fillStyle = i % 3 ? '#12151e19' : '#faf5e820'
        brush.fillRect(x, y, 1 + random() * 3, 1 + random() * 1.5)
      } else brush.fillRect(x, y, 2, 2)
    }
    c.fillStyle = c.createPattern(tile, 'repeat')!
    c.fillRect(0, 0, width, height)
  }
}

// The wide centre bay is clear all the way across the building.
function concrete(random: () => number) {
  const map = texture(2048, 1024, (c) => {
    gradient(c, 0, 0, 0, 1024, ['#23282c', '#747c77', '#8d958a', '#747e7b', '#323e49'])
    c.fillRect(0, 0, 2048, 1024)
    for (const x of [47, 510, 1480, 1970]) {
      halo(c, x, 365, 335, 435, '#b7edff9c')
      halo(c, x + 70, 438, 47, 370, '#f3f8eb74')
      halo(c, x + 169, 410, 28, 210, '#ffbf7066')
    }
    halo(c, 1010, 676, 480, 265, '#f6f1daa6')
    for (let i = 0; i < 700; i++) {
      halo(
        c,
        random() * 2048,
        random() * 1024,
        6 + random() * 84,
        random() * 60,
        i % 3 ? '#13172612' : '#ffffff11',
      )
    }
    for (let i = 40; i < 2048; i += 256) {
      c.fillStyle = '#13162670'
      c.fillRect(i, 0, 1.8, 1024)
      c.fillRect(0, i, 2048, 1.8)
      c.fillStyle = '#f6efe75c'
      c.fillRect(i + 2, 0, 1, 1024)
      c.fillRect(0, i + 2, 2048, 1)
    }
    // Recessed cross drain and faded paint stop well short of the display area.
    c.fillStyle = '#242928'
    c.fillRect(0, 470, 2048, 16)
    c.fillStyle = '#818482'
    for (let i = 0; i < 2048; i += 5) c.fillRect(i, 471, 1.5, 14)
    c.fillStyle = '#d9aa4eab'
    for (let x = 20; x < 2048; x += 512) {
      c.fillRect(x, 60, 5, 376)
      c.fillRect(x - 30, 432, 65, 4)
    }
    for (let i = 0; i < 55; i++) {
      c.fillStyle = '#14182208'
      c.fillRect(random() * 1800, 651 + (i % 2) * 123 + random() * 18, random() * 560, random() * 6)
    }
    grain(c, random, true)
  })
  return new T.MeshBasicMaterial({ map })
}

function finish(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  return new T.MeshBasicMaterial({ map: texture(w, h, draw) })
}

export function buildWorkshop() {
  let seed = 52
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const scene = new T.Scene()
  scene.background = new T.Color(0x1d2128)
  scene.fog = new T.FogExp2(0x212c38, 0.022)
  const key = new T.DirectionalLight(0xffefdc, 1.68)
  key.position.set(4, 6, 4)
  const rim = new T.DirectionalLight(0xb6e6ff, 2.35)
  rim.position.set(-4, 3, -4)
  scene.add(key, rim, new T.HemisphereLight(0xe4f3ff, 0xa4a4aa, 1.1))

  const shop = new T.Group()
  shop.rotation.y = -0.34
  scene.add(shop)
  const steel = matte(0x37414d),
    iron = matte(0x151c24),
    chrome = matte(0x89939a)
  const red = matte(0xab271e),
    blue = matte(0x214a78),
    yellow = matte(0xffac24)
  const rubber = matte(0x0e1017),
    warm = flat(0xfff1c5),
    white = flat(0xedffff)
  const light = glow(0xb3e5ff, 0.45),
    amber = glow(0xffb258, 0.63)
  // Keep one geometry per solid shape. Share the same two shaders by storing
  // the paint color alongside each instance transform.
  const solids: (() => T.InstancedMesh)[] = []
  function repeated(shape: T.BufferGeometry, material: T.Material) {
    const parts: { pose: T.Object3D; color: T.Color }[] = []
    solids.push(() => {
      const group = new T.InstancedMesh(shape, material, parts.length)
      parts.forEach(({ pose, color }, i) => {
        pose.updateMatrix()
        group.setMatrixAt(i, pose.matrix)
        group.setColorAt(i, color)
      })
      return group
    })
    return (paint: { color: T.Color }, x: number, y: number, z: number, w = 1, h = 1, d = 1) => {
      const pose = new T.Object3D()
      pose.position.set(x, y, z)
      pose.scale.set(w, h, d)
      parts.push({ pose, color: paint.color })
      return pose
    }
  }
  const unlit = flat(0xffffff)
  const lit = matte(0xffffff)
  const cube = new T.BoxGeometry()
  const basicBlock = repeated(cube, unlit)
  const litBlock = repeated(cube, lit)
  const block = (
    m: T.MeshBasicMaterial | T.MeshLambertMaterial,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) => (m instanceof T.MeshBasicMaterial ? basicBlock : litBlock)(m, x, y, z, w, h, d)
  const pool = glow(0xffdf99, 0.24)
  const floor = concrete(random)
  for (const x of [-48, -24, 0, 24]) plane(shop, floor, 24, 18, x, 0, -3, true)
  plane(shop, flat(0x646b68), 84, 6, -10, 0, -15, true)
  const wall = finish(1024, 1024, (c) => {
    gradient(c, 0, 0, 0, 1024, ['#17191e', '#464748', '#86847a', '#685f55', '#373838'])
    c.fillRect(0, 0, 1024, 1024)
    c.fillStyle = '#29313a'
    c.fillRect(0, 835, 1024, 189)
    c.fillStyle = '#9f3527'
    c.fillRect(0, 780, 1024, 42)
    halo(c, 512, 520, 508, 490, '#fff6d957')
    c.fillStyle = '#10142033'
    for (let y = 0; y < 1024; y += 32) {
      c.fillRect(0, y, 1024, 1.5)
      for (let x = y % 64; x < 1024; x += 64) c.fillRect(x, y, 1.6, 32)
    }
    grain(c, random, false)
  })
  for (let x = -49; x < 23; x += 2) {
    plane(shop, shadow, 6, 4.5, x, 0.004, -11.9, true)
  }
  for (let x = -51; x <= 21; x += 6) {
    plane(shop, wall, 6, 6, x, 3, -12)
    block(steel, x - 3, 3, -11.81, 0.24, 6, 0.35)
    block(iron, x - 3, 5.7, -3, 0.2, 0.38, 18)
  }
  block(iron, -15, 6.08, -3, 80, 0.16, 20)
  for (const z of [-11.5, -7.5, -3.5, 0.5, 4.5]) {
    for (const y of [4.96, 5.79]) block(steel, -15, y, z, 80, 0.13, 0.18)
    for (let x = -40; x < 18; x++)
      block(steel, x, 5.38, z, 0.08, 1.24, 0.09).rotation.z = x % 2 ? 0.86 : -0.86
  }
  for (const y of [3.53, 3.64, 4.7]) block(y > 4 ? red : steel, -15, y, -11.62, 76, 0.074, 0.087)
  // Solid partition between the service bay and the offices.
  plane(shop, wall, 6, 6, -11.9, 3, -9).rotation.y = Math.PI / 2
  for (let z = -6.6; z > -12; z -= 1.2) plane(shop, shadow, 3.2, 4.2, -11.94, 0.004, z, true)
  block(iron, -11.74, 3.66, -9, 0.13, 0.16, 6)
  block(iron, -11.74, 3.48, -9, 0.08, 0.066, 6)
  // Restore the original fixture layout independently of the grain density.
  // This was the state after 733,020 draws from seed 52.
  seed = 639280244
  const officeGlass = (desk: boolean) =>
    finish(768, 384, (c) => {
      gradient(c, 0, 0, 0, 384, ['#111b27', '#485664', '#807962', '#17222c'])
      c.fillRect(0, 0, 768, 384)
      c.fillStyle = '#111b27'
      for (let x = 0; x < 768; x += 186) c.fillRect(x, 234 + random() * 90, 170, 160)
      if (desk) {
        c.fillRect(416, 185, 133, 90)
        c.fillRect(466, 258, 22, 80)
      }
      c.fillStyle = '#10191f59'
      for (let y = 100; y < 280; y += 13) c.fillRect(0, y, 768, 4)
      c.fillStyle = '#fceac1'
      c.fillRect(48, 84, 234, 8)
      c.fillRect(428, 84, 234, 8)
      halo(c, 154, 84, 360, 94, '#ffdd904d')
      halo(c, 562, 84, 360, 94, '#ffdd904d')
      c.fillStyle = '#1e2426'
      for (let x = 0; x < 768; x += 128) c.fillRect(x, 0, 11, 384)
      for (let y = 0; y < 384; y += 128) c.fillRect(0, y, 768, 11)
      c.strokeStyle = '#252b32'
      c.lineWidth = 28
      c.strokeRect(0, 0, 768, 384)
    })
  plane(shop, officeGlass(false), 3.7, 1.63, -11.81, 2.16, -8.39).rotation.y = Math.PI / 2
  block(steel, -11.76, 1.33, -8.39, 0.29, 0.08, 3.8)
  plane(shop, officeGlass(true), 3.2, 1.58, -8.43, 2.12, -11.72)
  block(steel, -8.43, 1.33, -11.67, 3.3, 0.08, 0.32)
  block(steel, -10.96, 1.19, -11.75, 1.15, 2.38, 0.17)
  block(iron, -10.96, 1.74, -11.65, 0.84, 0.79, 0.04)
  block(chrome, -10.59, 1.09, -11.62, 0.17, 0.04, 0.07)
  const exit = finish(256, 96, (c) => {
    c.fillStyle = '#184635'
    c.fillRect(0, 0, 256, 96)
    c.fillStyle = '#dbffe4'
    c.font = 'bold 65px Arial'
    c.fillText('SAÍDA', 24, 73)
  })
  plane(shop, exit, 0.86, 0.32, -10.96, 2.72, -11.72)
  block(white, -8.45, 3.15, -11.48, 2.3, 0.042, 0.12)
  plane(shop, light, 4.5, 1.6, -8.45, 3.15, -11.32)
  const shutter = (branded: boolean) =>
    finish(512, 512, (c) => {
      gradient(c, 0, 0, 512, 0, ['#1c2127', '#666969', '#313d43', '#171e24'])
      c.fillRect(0, 0, 512, 512)
      // Paint under the rib highlights so the lettering follows the metal.
      if (branded) {
        c.textAlign = 'center'
        c.fillStyle = '#e5e6de99'
        c.font = '900 62px Arial, sans-serif'
        c.fillText("VALDECYR'S", 256, 163, 325)
        c.font = 'bold 33px Arial, sans-serif'
        c.letterSpacing = '9px'
        c.fillText('CUSTOMS', 260, 206)
      }
      for (let y = 0; y < 512; y += 12) {
        c.fillStyle = '#070d13a0'
        c.fillRect(0, y, 512, 2)
        c.fillStyle = '#ffffff3c'
        c.fillRect(0, y + 2, 512, 1)
      }
    })
  const plain = shutter(false)
  for (const x of [-3, -15, -21, -27, -33, -39, 15]) {
    plane(shop, x === -3 ? shutter(true) : plain, 5.45, 3.86, x, 1.94, -11.48)
    block(iron, x, 4, -11.45, 5.77, 0.24, 0.3)
    block(warm, x, 3.77, -11.2, 2.2, 0.055, 0.1)
    plane(shop, amber, 4, 2.4, x, 3.77, -11.1)
  }
  const pillar = matte(0xb3b4a7)
  for (const x of [-26, -18, -11.9, 6, 14]) {
    const z = x === -11.9 ? -6.17 : -7.55
    block(pillar, x, 2.57, z, 0.56, 5.14, 0.58)
    block(steel, x, 0.28, z, 0.62, 0.56, 0.64)
    for (const y of [0.75, 1.03]) block(red, x, y, z, 0.58, 0.17, 0.6)
    block(iron, x, 4.62, z, 0.65, 0.24, 0.66)
    plane(shop, shadow, 4.8, 3.9, x, 0.004, z, true)
  }
  // Industrial pendants suspended from the roof girders.
  const shade = repeated(new T.CylinderGeometry(0.12, 0.45, 0.32, 24), lit)
  const diffuser = repeated(new T.CylinderGeometry(0.45, 0.45, 0.05, 24), unlit)
  const bulb = repeated(new T.SphereGeometry(0.145, 16, 10), unlit)
  for (const x of [-19, -14, -7.5, 1.24, 8, 14]) {
    const z = -7.5
    block(iron, x, 4.36, z, 0.035, 1.55, 0.035)
    shade(steel, x, 3.67, z)
    diffuser(warm, x, 3.5, z)
    bulb(white, x, 3.46, z)
    plane(shop, amber, 3.3, 3.3, x, 3.45, z + 0.5)
    plane(shop, amber, 5.5, 0.26, x, 3.45, z + 0.55)
    plane(shop, pool, 4, 8, x, 0.006, z, true)
    // Soft, elongated reflections on the worn concrete.
    const dx = x - 2.1
    const dz = z - 6
    const reflection = plane(shop, pool, 1.3, 7.5, x - dx * 0.38, 0.008, z - dz * 0.38, true)
    reflection.rotation.z = -Math.atan2(dx, dz)
  }
  // Two-post lift with safety stripes, sliding carriages and swing arms.
  const hazard = finish(64, 512, (c) => {
    c.fillStyle = '#151922'
    c.fillRect(0, 0, 64, 512)
    c.fillStyle = '#ffb631'
    c.transform(1, -0.65, 0, 1, 0, 0)
    for (let i = 0; i < 600; i += 80) c.fillRect(0, i, 64, 40)
  })
  for (const side of [-1, 1]) {
    const x = 2.25 + side * 1.8
    block(blue, x, 1.99, -6.38, 0.37, 3.98, 0.46)
    block(iron, x, 0.08, -6.38, 0.58, 0.16, 0.68)
    block(chrome, x - 0.12 * side, 1.93, -6.14, 0.046, 3.65, 0.03)
    block(blue, x, 0.57, -6.38, 0.5, 0.8, 0.55)
    plane(shop, hazard, 0.17, 1.26, x, 1.06, -6.09)
    block(yellow, x - side * 0.58, 0.2, -6.38, 0.9, 0.16, 0.16).rotation.y = 0.57 * side
    block(yellow, x - side * 0.58, 0.2, -6.38, 0.9, 0.16, 0.16).rotation.y = -0.57 * side
    plane(shop, shadow, 3.8, 3.4, x, 0.006, -6.38, true)
    plane(shop, shadow, 1.8, 1.12, x - side * 0.58, 0.008, -6.38, true)
    plane(shop, shadow, 1.7, 4.2, x, 0.007, -6.6, true)
    plane(shop, light, 3, 2, x, 2.5, -6.08)
    block(white, x + side * 0.19, 2.4, -6.13, 0.03, 1.48, 0.04)
  }
  block(blue, 2.25, 3.83, -6.38, 3.6, 0.24, 0.39)
  block(iron, 4.15, 1.54, -6.08, 0.25, 0.37, 0.13)
  block(red, 4.15, 1.55, -6, 0.08, 0.08, 0.06)
  // Service benches, perforated tool boards, open bins and rolling cabinets.
  const pegboard = finish(768, 256, (c) => {
    gradient(c, 0, 0, 0, 256, ['#accad7', '#49545c', '#1f2531'])
    c.fillRect(0, 0, 768, 256)
    c.fillStyle = '#0409148a'
    for (let x = 0; x < 768; x += 10) for (let y = 0; y < 256; y += 10) c.fillRect(x, y, 3, 3)
    for (let x = 30; x < 420; x += 30) {
      const length = 140 - x * 0.23
      c.fillStyle = '#131923'
      c.fillRect(x, 46, 12, length + 9)
      c.fillStyle = '#c1c9cc'
      c.fillRect(x, 44, 7, length)
      c.strokeStyle = '#a3b2b9'
      c.lineWidth = 6
      c.beginPath()
      c.arc(x + 3, 40, 10, -Math.PI * 0.22, Math.PI * 1.22)
      c.stroke()
      c.beginPath()
      c.arc(x + 3, 46 + length, 8, 0, Math.PI * 2)
      c.stroke()
    }
    for (let x = 480; x < 735; x += 23) {
      c.fillStyle = '#141921'
      c.fillRect(x, 45, 5, 122)
      c.fillStyle = x % 3 ? '#b92a18' : '#182433'
      c.fillRect(x - 6, 45, 17, 57)
      c.fillStyle = '#11151c'
      c.fillRect(460, 93, 280, 11)
    }
  })
  for (const x of [2.45, 9.1]) {
    plane(shop, pegboard, 3.85, 1.27, x, 1.63, -11.35)
    block(iron, x, 2.34, -11.17, 4, 0.15, 0.55)
    block(white, x, 2.26, -10.9, 3.72, 0.048, 0.04)
    for (const dx of [-1.44, 0, 1.44]) {
      plane(shop, light, 3.4, 1.6, x + dx, 2.24, -10.84)
      plane(shop, light, 3.3, 0.28, x + dx, 2.24, -10.8)
    }
    plane(shop, light, 6.6, 4.2, x, 0.009, -9.15, true)
    block(steel, x, 0.96, -11, 4, 0.11, 0.78)
    for (const dx of [-1.35, 0, 1.35]) {
      block(iron, x + dx, 0.47, -11, 1.3, 0.92, 0.68)
      for (let i = 0; i < 6; i++) {
        block(dx === 0 ? steel : blue, x + dx, 0.15 + 0.139 * i, -10.64, 1.25, 0.124, 0.055)
        block(chrome, x + dx, 0.19 + 0.139 * i, -10.6, 1.18, 0.018, 0.028)
      }
      const bottles = 2 + Math.floor(random() * 3)
      for (let j = 0; j < bottles; j++) {
        const h = 0.14 + random() * 0.21
        const px = x + dx + 0.14 * j - 0.18
        block([red, steel, blue, yellow, iron][j], px, 1 + h / 2, -11.1, 0.11, h, 0.12)
        block(chrome, px, 1.03 + h, -11.1, 0.055, 0.055, 0.06)
        block(chrome, px, 1 + h / 2, -11.03, 0.086, 0.06, 0.01)
      }
      plane(shop, shadow, 4.5, 2.5, x + dx, 0.005, -10.85, true)
    }
  }
  // Stacks of spare tyres by the walls.
  const tyre = repeated(new T.TorusGeometry(0.27, 0.107, 10, 32), lit)
  const cylinder = repeated(new T.CylinderGeometry(1, 1, 1, 32), lit)
  for (const [x, z, count] of [
    [-10.98, -7.28, 4],
    [-10.98, -8.08, 3],
    [4.7, -9.35, 3],
    [5.5, -9.35, 5],
  ]) {
    for (let i = 0; i < count; i++) {
      tyre(rubber, x, 0.12 + i * 0.22, z).rotation.x = Math.PI / 2
      for (const dy of [-0.04, 0, 0.04]) cylinder(iron, x, 0.12 + i * 0.22 + dy, z, 0.38, 0.025, 0.38)
    }
    plane(shop, shadow, 2.5, 2, x, 0.01, z, true)
  }
  // A hose reel on the end post.
  cylinder(red, -6.19, 1.9, -11.12, 0.32, 0.19, 0.32).rotation.x = Math.PI / 2
  cylinder(iron, -6.19, 1.9, -11.1, 0.18, 0.2, 0.18).rotation.x = Math.PI / 2
  block(iron, -6.46, 1.36, -11.1, 0.028, 1.1, 0.028)
  block(yellow, -6.46, 0.81, -11.1, 0.055, 0.13, 0.055)

  // Overhead strip lights along the edges of the maintenance bays.
  for (const x of [-12, -6, 0, 6]) {
    block(steel, x, 5.5, -2.5, 0.34, 0.15, 4)
    for (const dx of [-0.09, 0.09]) block(white, x + dx, 5.4, -2.5, 0.046, 0.032, 3.7)
    plane(shop, light, 1.5, 6, x, 5.34, -2.5, true)
  }
  batch(shop)
  for (const build of solids) shop.add(build())
  return scene
}
