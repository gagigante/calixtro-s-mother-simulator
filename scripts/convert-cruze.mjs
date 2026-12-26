import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { convertCar } from './convert-car.mjs'

// The 2012 hatch faces +Z, in centimetres. Its centreline is 115.599 cm to the right.
const axes = new T.Matrix4()
  .makeScale(-0.01, 0.01, -0.01)
  .multiply(new T.Matrix4().makeTranslation(-115.599, 0, 0.2))

// Only the hatch materials. The sedan has different suffixes and Material__* is
// the original plate assembly. The lower red lenses are passive reflectors.
const finishes = {
  'carpaint.068': 'paint',
  'black.067': 'black',
  // Preserve the fine lettering on the hatch and the circular lip of the exhaust.
  'chrome.068': (x, y, z) =>
    z > 1.8 && (y < 0.4 || (y > 0.78 && y < 0.82 && Math.abs(x) < 0.51)) ? 'detail' : 'chrome',
  'windowglass.057': 'glass',
  'interior.058': 'interior',
  'orangeglass.045': 'orangeglass',
  'clearglass.068': 'clearglass',
  'rim.064': 'rim',
  'brakedisk.036': 'brakedisk',
  'mirror.067': 'mirror',
  'tire.068': 'tire',
  'gold.014': 'gold',
  'redglass.068': (x, y) => (y < 0.65 ? 'reflector' : 'tail'),
}

// The supplied badge reads "CRUZ LTZ". Reuse the first E from CHEVROLET
// and shift CRUZ along the curved hatch to leave one letter's width.
function completeBadge(geo, key) {
  if (key !== 'detail') return
  const p = geo.attributes.position
  const letter = []
  const indices = geo.index.array
  for (let i = 0; i < indices.length; i += 3) {
    const face = indices.subarray(i, i + 3)
    if (face.every((v) => p.getY(v) > 0.78 && p.getX(v) > -0.447 && p.getX(v) < -0.427))
      letter.push(...face)
  }
  const e = geo.clone().setIndex(letter).toNonIndexed()
  e.center().rotateY(0.35).scale(1.1, 1.08, 1).translate(0.402, 0.8015, 2.1064)
  for (const i of new Set(geo.index.array)) {
    const x = p.getX(i)
    if (x > 0.3 && x < 0.42) p.setXYZ(i, x - 0.027, p.getY(i), p.getZ(i) + 0.01 * x)
  }
  geo.copy(mergeGeometries([geo.toNonIndexed(), e]))
}

function configure(material) {
  material('paint', 0xf8f8f6, 0.21, 0.23)
  material('black', 0x191820, 0.07, 0.58)
  material('chrome', 0xf5f7ff, 0.77, 0.18)
  material('detail', 0xcbd0d9, 0.74, 0.22)
  material('glass', 0x101d29, 0.35, 0.12, 0.72)
  material('interior', 0x39363b, 0, 0.81)
  material('orangeglass', 0xf08413, 0.25, 0.16)
  material('clearglass', 0xb3bed3, 0.29, 0.11, 0.26)
  material('rim', 0xd7d9e0, 0.55, 0.24)
  material('brakedisk', 0x79777a, 0.54, 0.46)
  material('mirror', 0xc6d7f4, 0.88, 0.08)
  material('tire', 0x1c1b22, 0, 0.86)
  material('gold', 0xffb72c, 0.48, 0.23)
  material('reflector', 0x970313, 0.16, 0.19)
  material('tail', 0x930116, 0.21, 0.16, 0.92).setEmissiveFactor([0.19, 0.002, 0.005])
}

function groupFor(key, x, y, z) {
  // The small bowties on the centre caps share the black body trim material.
  const cap =
    key === 'black' && Math.abs(x) > 0.88 && Math.hypot(y - 0.327, z - (z < 0 ? -1.3 : 1.378)) < 0.04
  if (cap || key === 'rim' || key === 'tire' || key === 'brakedisk')
    return 'wheel_' + (z < 0 ? 'front' : 'back') + (x < 0 ? 'L' : 'R')
  return 'body'
}

await convertCar({
  file: 'chevrolet_cruze.glb',
  title: 'GM Cruze do pmminho',
  changes:
    'Isolated the 2012 hatchback, removed plates, completed the CRUZE badge, reoriented, rescaled and simplified the meshes, separated wheels, adapted materials and baked vertex occlusion.',
  axes,
  finishes: (name) => finishes[name] ?? null,
  configure,
  editPart: completeBadge,
  groupFor,
  ratios: {
    paint: 0.26,
    black: 0.075,
    chrome: 0.12,
    glass: 0.12,
    interior: 0.06,
    tire: 0.08,
    brakedisk: 0.06,
    rim: 0.17,
    tail: 0.3,
    detail: 1,
    gold: 1,
  },
})
