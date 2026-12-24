// The material names, scale and wheel regions below refer to renault_fluence.glb.
import * as T from 'three'
import { convertCar } from './convert-car.mjs'

function configure(material) {
  material('paint', 0xb9bdc3, 0.49, 0.2)
  material('black', 0x191820, 0.07, 0.58)
  material('brakedisk', 0x79777a, 0.54, 0.46)
  material('chrome', 0xf5f7ff, 0.77, 0.18)
  material('clearglass', 0xa0aec7, 0.29, 0.11, 0.24)
  material('interior', 0x39323b, 0, 0.81)
  material('mirror', 0xc6d7f4, 0.88, 0.08)
  material('orangeglass', 0xf08413, 0.25, 0.16)
  material('tail', 0x800115, 0.25, 0.15, 0.95).setEmissiveFactor([0.15, 0.002, 0.005])
  material('rim', 0xd7d9e0, 0.55, 0.24)
  material('tire', 0x1c1b22, 0, 0.86)
  material('glass', 0x0a132d, 0.38, 0.13, 0.72)
}
const names = { carpaint: 'paint', redglass: 'tail', windowglass: 'glass', material: 'rim' }

// The source has Z up, its nose along -Y and a total length of 498 units.
const axes = new T.Matrix4().set(-1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1)
axes.scale(new T.Vector3().setScalar(0.0092))
function groupFor(key, x, y, z) {
  // The Renault diamonds, lug nuts and discs share meshes between wheels and body.
  const front = z < 0
  if (
    key === 'rim' ||
    key === 'tire' ||
    key === 'brakedisk' ||
    (key === 'chrome' && Math.abs(x) > 0.8 && Math.hypot(y - 0.314, z - (front ? -1.386 : 1.297)) < 0.22)
  )
    return 'wheel_' + (front ? 'front' : 'back') + (x < 0 ? 'L' : 'R')
  return 'body'
}
const ratios = {
  paint: 0.17,
  tire: 0.09,
  brakedisk: 0.05,
  glass: 0.1,
  interior: 0.07,
  black: 0.09,
  tail: 0.29,
  rim: 0.16,
}

await convertCar({
  file: 'renault_fluence.glb',
  title: 'Renault Fluence',
  axes,
  finishes: (name) => (name.startsWith('Material__') ? null : (names[name] ?? name)),
  groupFor,
  ratios,
  configure,
})
