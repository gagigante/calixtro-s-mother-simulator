import * as T from 'three'
import { convertCar } from './convert-car.mjs'

// The HB20 is already in metres, facing +Z. Ignore the stray geometry when centring it.
const axes = new T.Matrix4().makeRotationY(Math.PI).setPosition(0.06825, 0.1816, 1.05035)
const names = {
  Espelhos: 'mirror',
  Interno: 'interior',
  Cromado: 'chrome',
  Metal: 'metal',
  Metal_Preto: 'black',
  Pintura: 'paint',
  Plastico: 'black',
  Pneu: 'tire',
  Refletor: 'reflector',
  Roda: 'rim',
  Vidro_Laranja: 'amber',
  // All cabin glazing starts above the bulbs and lenses, which end at Y = 0.964.
  Vidros: (x, y) => (y > 0.968 ? 'glass' : 'lens'),
  Vidros_Vermelhos: (x, y) => (y > 0.8 ? 'tail' : 'rearReflector'),
}

function configure(material) {
  material('paint', 0xf7f7f7, 0.28, 0.24)
  material('roof', 0x141414, 0.18, 0.22)
  material('mirror', 0xc6d7f4, 0.88, 0.08)
  material('interior', 0x35323d, 0, 0.81)
  material('chrome', 0xf5f7ff, 0.77, 0.18)
  material('metal', 0xb9bbc2, 0.58, 0.25)
  material('black', 0x18171f, 0.07, 0.54)
  material('tire', 0x1c1b22, 0, 0.86)
  material('rim', 0xb4b6bd, 0.62, 0.24)
  material('reflector', 0xf4f5ff, 0.45, 0.17)
  material('amber', 0xf08413, 0.25, 0.16)
  material('glass', 0x10192b, 0.31, 0.12, 0.81)
  material('lens', 0xcad9ef, 0.18, 0.12, 0.17)
  material('rearReflector', 0xa30618, 0.22, 0.22)
  material('tail', 0x980016, 0.18, 0.16, 0.86).setEmissiveFactor([0.21, 0.001, 0.005])
}

function splitFinish(finish, position, indices) {
  if (finish !== 'paint') return
  // The roof skin is a separate indexed island that contains the highest painted vertex.
  let peak = 0
  for (let i = 1; i < position.count; i++) {
    if (position.getY(i) > position.getY(peak)) peak = i
  }
  const roof = new Set([peak])
  let previousSize = 0
  while (roof.size !== previousSize) {
    previousSize = roof.size
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i],
        b = indices[i + 1],
        c = indices[i + 2]
      if (roof.has(a) || roof.has(b) || roof.has(c)) {
        roof.add(a)
        roof.add(b)
        roof.add(c)
      }
    }
  }
  return (index) => (roof.has(index) ? 'roof' : 'paint')
}

function groupFor(key, x, y, z) {
  // Only the wheel centres and lug nuts share chrome with the badges.
  if (key === 'rim' || key === 'tire' || (key === 'chrome' && Math.abs(x) > 0.75 && y < 0.4))
    return 'wheel_' + (z < 0 ? 'front' : 'back') + (x < 0 ? 'L' : 'R')
  return 'body'
}

await convertCar({
  file: 'hyundai_hb20.glb',
  title: 'Hyundai HB20 2015',
  changes:
    'Reoriented and centred, removed unrelated geometry, separated wheels, simplified meshes, applied white paint with a black roof and baked vertex occlusion.',
  axes,
  // Drop the unrelated Civic tires and four isolated triangles outside the car.
  finishes: (name) =>
    name.startsWith('00_-_HB20_-_2015_-') ? names[name.replace(/^00_-_HB20_-_2015_-_?/, '')] : null,
  groupFor,
  splitFinish,
  configure,
  ratios: {
    paint: 1,
    roof: 1,
    black: 0.78,
    glass: 1,
    lens: 0.85,
    tail: 1,
    rearReflector: 1,
    mirror: 1,
    amber: 0.68,
    reflector: 0.57,
    metal: 0.28,
    tire: 0.055,
    rim: 0.34,
    chrome: 0.32,
    interior: 0.13,
  },
})
