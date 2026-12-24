import { readFileSync } from 'node:fs'
import { TextureInfo } from '@gltf-transform/core'
import * as T from 'three'
import { convertCar } from './convert-car.mjs'

// The R32 faces +Z and measures 0.0414 units from bumper to bumper.
const axes = new T.Matrix4().makeScale(-100, 100, -100).setPosition(0, 0.13591, 0)

const names = {
  wTARMAC_TYRE_TREAD1: 'tire',
  wTARMAC_TYRE_WALL1: 'sidewall',
  tire: 'rim', // The original "tire" is the alloy wheel, including the VW hub cap.
  Disk: 'disc',
  brake: 'caliper',
  carPaint: 'paint',
  material: 'trim',
  interior: 'interior',
  grille: 'grille',
  chassis: 'chassis',
  glass: (x, y, z) => {
    if (y > 1.35) return 'paint' // Only the sunroof is above the cabin windows.
    return z < -1.5 || (z > 1.6 && y < 0.91) ? 'lens' : 'glass'
  },
  Lights: (x, y, z) => (z > 1.6 ? 'tail' : 'lights'),
}

function configure(material, withTexture) {
  material('paint', 0xbfc2c6, 0.51, 0.21)
  material('glass', 0xffffff, 0.29, 0.12).setAlphaMode('BLEND')
  material('lens', 0xcad9ef, 0.18, 0.12, 0.14)
  withTexture(material('trim', 0xffffff, 0.38, 0.31), 'material')
  withTexture(material('interior', 0xbbbbbf, 0, 0.76), 'interior')
  withTexture(material('grille', 0xcacacf, 0.24, 0.48), 'grille')
  withTexture(material('chassis', 0x77777b, 0.15, 0.63), 'chassis')
  withTexture(material('tire', 0xbababc, 0, 0.85), 'wTARMAC_TYRE_TREAD1')
  withTexture(material('sidewall', 0xcacace, 0, 0.8), 'wTARMAC_TYRE_WALL1')
  withTexture(material('rim', 0xffffff, 0.58, 0.23), 'tire')
  withTexture(material('disc', 0xffffff, 0.55, 0.4), 'Disk')
  withTexture(material('caliper', 0xffffff, 0.24, 0.37), 'brake')
  const lights = material('lights', 0xffffff, 0.37, 0.19)
  withTexture(lights, 'Lights')
  material('tail', 0xffffff, 0.23, 0.18)
    .setBaseColorTexture(lights.getBaseColorTexture())
    .setEmissiveFactor([0.16, 0.001, 0.004])
}

const rotating = new Set(['tire', 'sidewall', 'rim', 'disc'])
function groupFor(key, x, y, z) {
  if (!rotating.has(key)) return 'body'
  return 'wheel_' + (z < 0 ? 'front' : 'back') + (x < 0 ? 'L' : 'R')
}

// Remove complete triangles before simplification and before baking their shadows.
function removeFaces(geo, unwanted) {
  const indices = geo.index.array
  const kept = []
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2]
    if (!unwanted(a) && !unwanted(b) && !unwanted(c)) kept.push(a, b, c)
  }
  geo.setIndex(kept)
}

// Fit the former panel and recessed lip to one continuous roof before welding.
// Height and normal come from the same curve fitted to the surrounding sheet metal.
function smoothRoof({ position, normal }) {
  const n = new T.Vector3()
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      z = position.getZ(i)
    if (position.getY(i) < 1.35 || Math.abs(x) > 0.43 || z < -0.05 || z > 0.43) continue
    const crown = 1.38265 + z * (0.12273 - 0.27132 * z + 0.22947 * z * z)
    const fall = 0.08146 - 0.04777 * z
    position.setY(i, crown - x * x * (fall + 0.16367 * x * x))
    const dx = -2 * x * (fall + 0.32734 * x * x)
    const dz = 0.12273 - 0.54264 * z + 0.68841 * z * z + 0.04777 * x * x
    n.set(-dx, 1, -dz).normalize()
    normal.setXYZ(i, n.x, n.y, n.z)
  }
}

function editPart(geo, key, node) {
  const { position, uv } = geo.attributes
  if (key === 'trim' && node.includes('SM_Interior_')) {
    // Remove the raised inner frame above the headliner.
    removeFaces(geo, (i) => position.getY(i) > 1.35)
    return
  }
  const rear = node.includes('SM_RearKit_')
  if (!rear && !node.includes('SM_FrontKit_')) return
  if (key === 'trim') {
    removeFaces(geo, (i) => {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i)
      // Both R32 badges share trim with the VW emblems and the grille backing.
      if (!rear) return x > 0.21 && x < 0.33 && y > 0.618 && y < 0.646 && z < -1.948
      if (x < -0.36 && x > -0.49 && y > 0.84 && y < 0.875 && z > 1.925) return true
      // The right pipe and its dark bore use separate regions of the trim texture.
      if (x < 0.23 || x > 0.5 || y < 0.21 || y > 0.301 || z < 1.74) return false
      return uv.getX(i) > 0.88 || (x > 0.4 && z > 1.84 && uv.getY(i) < 0.131)
    })
  }
  if (!rear || key !== 'paint') return
  smoothRoof(geo.attributes)
  if (!node.includes('_carPaint_')) return

  // Original RearKit vertex indices, before welding. Drop the inside of the right
  // exhaust notch and its bevel, then bridge the two sides using the bumper normals.
  const lip = new Set([
    2501, 2499, 2503, 2506, 2550, 2555, 2562, 2568, 2572, 2575, 2578, 2579, 2581, 2584, 2587, 2589, 2592,
    2597, 2601, 2604, 2607, 2691, 2694, 2696, 2697, 2700, 2703,
  ])
  removeFaces(geo, (i) => lip.has(i) || (i >= 3965 && i <= 4038))
  const left = [2500, 2502, 2505, 2545, 2549, 2554, 2561, 2567, 2571, 2574, 2577, 2580, 2583]
  const right = [2704, 2702, 2699, 2695, 2693, 2690, 2606, 2603, 2600, 2596, 2594, 2591, 2588, 2586]
  const faces = Array.from(geo.index.array)
  let l = 0,
    r = 0
  while (l + 1 < left.length || r + 1 < right.length) {
    const advanceLeft =
      r + 1 === right.length ||
      (l + 1 < left.length && position.getY(left[l + 1]) < position.getY(right[r + 1]))
    faces.push(left[l], right[r], advanceLeft ? left[++l] : right[++r])
  }
  geo.setIndex(faces)
}

// Project 夜の走り屋 directly onto the curved windshield. Other panes sample only the tint.
function finishGeometry(geo, mat, doc) {
  if (mat.getName() !== 'glass') return
  const { position, normal } = geo.attributes
  const uv = new T.BufferAttribute(new Float32Array(position.count * 2), 2)
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i)
    if (z > -0.17 || normal.getZ(i) > -0.3) continue
    // Distance down the slope and inwards from the vehicle's right A-pillar (+X).
    const v = 0.7 * (1.292 - y) + 1.15 * (-0.224 - z) + 0.33 * (x - 0.52)
    const u = (0.568 + 0.153 * v - x - 0.03) / 0.14
    // The 256 × 1280 lettering has 64 pixels of padding on every side.
    uv.setXY(i, (u * 256 + 64) / 384, (v * 1.04 * 1280 + 64) / 1408)
  }
  geo.setAttribute('uv', uv)
  const image = readFileSync(new URL('./golf-glass.png', import.meta.url))
  const glass = doc.createTexture().setImage(image).setMimeType('image/png')
  mat.setBaseColorTexture(glass).setEmissiveTexture(glass).setEmissiveFactor([0.42, 0.42, 0.42])
  for (const info of [mat.getBaseColorTextureInfo(), mat.getEmissiveTextureInfo()])
    info.setWrapS(TextureInfo.WrapMode.CLAMP_TO_EDGE).setWrapT(TextureInfo.WrapMode.CLAMP_TO_EDGE)
}

await convertCar({
  file: 'vw_golf.glb',
  title: 'VW Golf Reels',
  changes:
    'Reoriented and scaled, separated wheels, simplified meshes, applied silver paint, replaced the sunroof with a continuous roof, removed R32 badges and right exhaust, closed the bumper notch, added Japanese windshield lettering and baked vertex occlusion.',
  axes,
  finishes: (name) => names[name],
  groupFor,
  configure,
  editPart,
  finishGeometry,
  ratios: {
    paint: 0.72,
    trim: 0.49,
    glass: 1,
    lens: 0.8,
    lights: 0.65,
    tail: 1,
    grille: 1,
    tire: 1,
    sidewall: 1,
    rim: 0.7,
    caliper: 0.3,
    disc: 0.65,
    chassis: 1,
    interior: 0.4,
  },
})
