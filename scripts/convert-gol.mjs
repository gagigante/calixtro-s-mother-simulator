import * as T from 'three'
import { convertCar } from './convert-car.mjs'

// The source faces -Z. Centre the bumpers and drop the shell by 10 cm,
// keeping the bottom of the tyres on the road.
const scale = 1.04
const drop = 0.1
const axes = new T.Matrix4()
  .makeScale(scale, scale, scale)
  .setPosition(0, 0.117 * scale - drop, 0.397 * scale)

const finishes = {
  Paint: 'paint',
  Plastic: 'trim',
  plastic: 'trim',
  Black: 'black',
  metal: 'chrome',
  glass: 'glass',
  Gol_headlight: 'lens',
  Gol_cornerlight: 'lens',
  'Material.001': 'tail',
  Taillight_pic: 'tail',
  Starlet_tire: 'tire',
  material: 'rim',
  Lettering: 'badge',
  ezo_plate: null,
}

function configure(material, withTexture) {
  material('paint', 0xffffff, 0.24, 0.23)
  material('trim', 0x26252c, 0.09, 0.52)
  material('black', 0x101019, 0, 0.85)
  material('chrome', 0xe3e3e5, 0.76, 0.23)
  material('glass', 0x121b2b, 0.25, 0.12, 0.84)
  material('lens', 0xe6eaff, 0.21, 0.14, 0.39)
  material('rim', 0xe7e7e7, 0.65, 0.28)
  withTexture(material('tire', 0xffffff, 0, 0.88), 'Starlet_tire')
  const tail = material('tail', 0xffffff, 0.12, 0.18).setEmissiveFactor([0.17, 0.001, 0.003])
  withTexture(tail, 'Taillight_pic')
  withTexture(material('badge', 0xffffff, 0.38, 0.24).setAlphaMode('MASK'), 'Lettering')
}

function groupFor(key, x, y, z) {
  const hub = key === 'badge' && Math.abs(x) > 0.7 && Math.abs(z) > 1 && y < 0.25
  if (!hub && key !== 'tire' && key !== 'rim') return 'body'
  return 'wheel_' + (z < 0 ? 'front' : 'back') + (x < 0 ? 'L' : 'R')
}

function editPart(geo, key, node) {
  const { position, uv } = geo.attributes
  // The hood bulge has inward-facing normals and winding in the source.
  if (node === 'Object_39') {
    const { normal } = geo.attributes
    for (let i = 0; i < normal.array.length; i++) normal.array[i] *= -1
    geo.index.array.reverse()
  }
  if (node === 'Object_69') {
    // The lettering atlas also contains VW, 16V and the artist's signature.
    // GTI and 2000 occupy the first two rows on the hatch, grille and flanks.
    const kept = []
    for (let i = 0; i < geo.index.count; i += 3) {
      const [a, b, c] = geo.index.array.subarray(i, i + 3)
      if ((uv.getY(a) + uv.getY(b) + uv.getY(c)) / 3 > 0.29) kept.push(a, b, c)
    }
    geo.setIndex(kept)
  }
  if (key === 'rim' || key === 'tire' || node === 'Object_10' || node === 'Object_14') {
    for (const i of new Set(geo.index.array)) {
      const x = position.getX(i)
      position.setX(i, x - Math.sign(x) * (position.getZ(i) < 0 ? 0.045 : 0.024))
      position.setY(i, position.getY(i) + drop)
    }
  }
}

await convertCar({
  file: 'vw_gol.glb',
  title: 'VW Gol G2 baixo',
  changes:
    'Rescaled, lowered body, tucked and separated wheels, adapted materials and applied white paint, removed GTI and 2000 decals and original plates, baked vertex occlusion.',
  axes,
  finishes: (name) => finishes[name],
  groupFor,
  configure,
  editPart,
  // Already a low-poly model. Keep the original contours and UV seams.
  ratios: Object.fromEntries(Object.values(finishes).map((key) => [key, 1])),
})
