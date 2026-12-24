import * as T from 'three'
import { batch, box, plane, texture, gradient, halo } from './models'

function finish(map: T.Texture, transparent = false) {
  return new T.MeshBasicMaterial({ map, transparent, depthWrite: !transparent, fog: !transparent })
}

function officeWindows(random: () => number) {
  return texture(384, 768, (c) => {
    c.scale(0.75, 0.75)
    gradient(c, 0, 0, 512, 0, ['#222328', '#101622', '#0c0f16', '#333039'])
    c.fillRect(0, 0, 512, 1024)
    for (let y = 6; y < 1024; y += 48) {
      c.fillStyle = '#080e19'
      c.fillRect(6, y, 500, 38)
      for (let x = 9; x < 500; x += 21) {
        if (random() >= 0.34) continue
        c.globalAlpha = 0.16 + random() * 0.73
        gradient(
          c,
          0,
          y,
          0,
          y + 34,
          random() < 0.6 ? ['#ffe4b3', '#916a40', '#443537'] : ['#cde4ee', '#627488', '#283145'],
        )
        c.fillRect(x, y + 2, 17, 32)
        c.fillStyle = '#141a27'
        c.fillRect(x, y + 8 + random() * 19, 17, 3)
        c.globalAlpha = 1
      }
    }
  })
}

// Paint the glass and recessed rooms together. The concrete ribs in front cast baked shadows.
function glass(random: () => number) {
  return texture(1536, 1536, (c) => {
    c.scale(0.5, 0.5)
    const size = 3072,
      floor = size / 16,
      pane = size / 36
    gradient(c, 0, size, 0, 0, ['#625044', '#373539', '#2e313b', '#212433', '#161a22'])
    c.fillRect(0, 0, size, size)
    for (let j = 0; j < 16; j++) {
      const y = j * floor
      gradient(c, 0, y, 0, y + floor, ['#05060884', '#06070900', '#98958822', '#00000066'])
      c.fillRect(0, y, size, floor)
      c.fillStyle = '#070910'
      c.fillRect(0, y + 29, size, 125)
      for (let i = 0; i < 36; i++) {
        const x = i * pane
        const lit = random() < 0.11 && (i < 7 || i > 29 || j < 5)
        const colors = lit
          ? random() < 0.5
            ? ['#ffe4ae', '#846141', '#41332c']
            : ['#a8ccdf', '#4a5462', '#1c2934']
          : ['#080c13', '#0f1724', '#171d28']
        gradient(c, 0, y + 40, 0, y + 140, colors)
        c.fillRect(x + 2, y + 36, pane - 4, 114)
        c.fillStyle = 'rgba(0,0,0,' + random() * 0.51 + ')'
        c.fillRect(x + 2, y + 36, pane - 4, 114)
        c.fillStyle = '#060a1066'
        const blinds = random() * 9
        for (let v = 0; v < blinds; v++) c.fillRect(x + 2, y + 37 + v * 8, pane - 4, 4)
        c.fillStyle = '#fff0da17'
        c.fillRect(x + 3, y + 37, 2, 112)
        c.fillRect(x, y + 154, pane, 3)
        if (i % 6 === 0) {
          gradient(c, x - 41, y, x + 46, y, ['#00000000', '#020409ca', '#00000000'])
          c.fillRect(x - 41, y, 87, floor)
        }
      }
    }
    for (let n = 0; n < 28; n++)
      halo(c, random() * size, size * (0.5 + random() * 0.49), 28 + random() * 72, 450, '#7694b31a')
    halo(c, size * 0.5, size * 0.69, size * 0.42, size * 0.34, '#08080ec9')
    halo(c, size * 0.5, size * 0.48, size * 0.46, size * 0.13, '#f23d193e')
    for (let i = 0; i <= 6; i++) halo(c, (size * i) / 6, size, 230, 780, '#ffac5685')
  })
}

function entrance(c: CanvasRenderingContext2D) {
  gradient(c, 0, 0, 0, 512, ['#373338', '#796047', '#3d3731'])
  c.fillRect(0, 0, 512, 512)
  halo(c, 256, 0, 358, 512, '#ffd48ec0')
  c.fillStyle = '#0c0f19'
  c.beginPath()
  c.arc(256, 286, 218, Math.PI, Math.PI * 2)
  c.lineTo(474, 512)
  c.lineTo(38, 512)
  c.fill()
  c.strokeStyle = '#544536'
  c.lineWidth = 11
  c.stroke()
  for (let i = 0; i < 9; i++) {
    const angle = (i * Math.PI) / 8
    c.beginPath()
    c.moveTo(256, 286)
    c.lineTo(256 + 215 * Math.cos(angle), 286 - 215 * Math.sin(angle))
    c.stroke()
  }
  c.fillStyle = '#d89d5b'
  c.fillRect(38, 284, 438, 6)
}

export function buildFacade() {
  let seed = 8239
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const scene = new T.Scene()
  scene.background = texture(512, 512, (c) => {
    gradient(c, 0, 0, 0, 512, ['#040712', '#152136', '#393348', '#b87347'])
    c.fillRect(0, 0, 512, 512)
    for (let i = 0; i < 200; i++)
      halo(c, random() * 512, random() * 512, 150, 10 + random() * 35, '#090c151b')
  })
  scene.fog = new T.FogExp2(0x333346, 0.0039)
  const buildings = new T.Group()
  const finishes = new Map<number, T.Material>()
  function block(x: number, y: number, z: number, w: number, h: number, d: number, color: number) {
    if (!finishes.has(color)) finishes.set(color, new T.MeshBasicMaterial({ color }))
    box(buildings, finishes.get(color)!, w, h, d, x, y, z)
  }
  const lamp = finish(
    texture(128, 128, (c) => {
      halo(c, 64, 64, 64, 64, '#ffb6655c')
      halo(c, 64, 64, 64, 3, '#f8d89a6a')
      halo(c, 64, 64, 11, 11, '#fff6ceff')
    }),
    true,
  )
  const office = finish(officeWindows(random))
  for (const [x, y, z, w] of [
    [62, 43, -55, 29],
    [84, 54, -39, 22],
    [59, 32, -21, 16],
    [52, 19, -11, 22],
    [-55, 34, -28, 27],
    [-81, 24, -24, 24],
  ]) {
    block(x, y / 2 - 7, z - 9, w, y + 14, 18, 0x0b1119)
    plane(buildings, office, w - 0.6, y + 14, x, y / 2 - 7, z + 0.02)
    for (const k of [-0.5, -0.31, 0.31, 0.5]) block(x + w * k, y / 2 - 7, z, 0.49, y + 14, 1, 0x3b3b43)
    for (const a of [0, 1.2]) {
      block(x, y + a, z, w + 1, 0.84, 1.9, 0x373843)
      block(x, y + a + 0.46, z, w + 0.9, 0.13, 2, 0xf6ce8b)
    }
    block(x, y + 1, z - 4, w * 0.83, 4.2, 7, 0x242736)
    for (const k of [-0.46, 0, 0.46]) plane(buildings, lamp, 6, 6, x + k * w, y + 1.7, z + 1.4)
  }
  block(0, 28, -9, 64, 84, 18, 0x141825)
  plane(buildings, finish(glass(random)), 64, 64, 0, 36, 0.015)
  for (let i = -18; i <= 18; i++) {
    const x = (i * 64) / 36
    block(x, 36, 0.07, 0.077, 64, 0.12, 0x40414a)
    if (i % 6 === 0) {
      block(x, 36, 0.22, 0.96, 64, 0.64, 0x191c24)
      block(x, 36, 0.56, 0.78, 64, 0.09, 0x383940)
      block(x - 0.41, 36, 0.57, 0.048, 64, 0.11, 0x5a524b)
    }
  }
  for (let y = 4; y <= 64; y += 4) {
    block(0, y, 0, 64, 0.15, 0.57, 0x111620)
    block(0, y - 0.09, 0.07, 64, 0.045, 0.48, 0x4d4949)
  }
  const arch = finish(texture(512, 512, entrance))
  for (let i = -6; i < 6; i++) {
    const x = ((i + 0.5) * 64) / 12
    plane(buildings, arch, 64 / 12, 5.1, x, 1.42, 0.2)
    plane(buildings, lamp, 3.8, 3.8, x, 3.86, 1.5)
  }
  block(0, 4, 0.55, 64, 0.5, 1.3, 0x4a3c30)
  block(0, 3.87, 1.24, 64, 0.09, 0.15, 0xd89f61)

  // Two groups of rooms fade independently, away from the menu lettering.
  const rooms = [0xffca85, 0x98c4db].map(
    (color) =>
      new T.MeshBasicMaterial({
        color,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
  )
  for (const [i, j] of [
    [2, 3],
    [3, 3],
    [32, 4],
    [34, 7],
    [5, 6],
    [30, 2],
    [1, 8],
    [33, 8],
  ]) {
    plane(buildings, rooms[j % 2], 1.6, 2.3, ((i - 17.5) * 64) / 36, 6 + j * 4, 0.03)
  }
  scene.add(batch(buildings))

  // The concrete mullions occlude the reflected lights as the viewpoint moves.
  const reflections = texture(512, 256, (c) => {
    halo(c, 100, 196, 48, 160, '#ffc8892e')
    halo(c, 109, 192, 9, 80, '#ffb67920')
    halo(c, 398, 171, 54, 178, '#739ccb31')
    halo(c, 385, 139, 12, 105, '#96bde221')
    halo(c, 262, 90, 203, 28, '#ec361c1a')
  })
  const reflection = plane(scene, finish(reflections, true), 60, 40, 0, 24, 0.05)
  reflection.material.blending = T.AdditiveBlending

  const lights = texture(1024, 192, (c) => {
    gradient(c, 0, 0, 1024, 0, ['#fff0de5c', '#ca1015b5', '#9d070ae2', '#910009a0', '#d61a1b75'])
    c.fillRect(0, 0, 1024, 192)
    for (let i = 0; i < 32; i++)
      for (let j = 0; j < 6; j++) {
        c.fillStyle = random() < 0.5 ? '#fd250f' : '#200000'
        c.globalAlpha = random() * 0.36
        c.fillRect(i * 32, j * 32, 31, 31)
      }
    c.globalAlpha = 0.32
    c.fillStyle = '#fff2c8'
    c.fillRect(0, 189, 1024, 3)
    c.fillStyle = '#1e0a0a'
    for (let y = 0; y < 192; y += 2) c.fillRect(0, y, 1024, 1)
  })
  const banner = plane(scene, finish(lights, true), 1, 1, 0, 0, 0.68)
  return { scene, banner, rooms, reflection }
}
