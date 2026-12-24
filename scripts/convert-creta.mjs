import * as T from 'three'
import { convertCar } from './convert-car.mjs'

// The source is about 1.7 times too large, faces +Z and sits 3.9 degrees off its own axis.
const scale = 0.5841
const axes = new T.Matrix4()
  .makeScale(scale, scale, scale)
  .multiply(new T.Matrix4().makeRotationY(Math.PI + 0.06735))
  .multiply(new T.Matrix4().makeTranslation(0.1243, 0.0525, -0.3245))
const wheel = /^(Rims|TiresDecal|Brake_|Chrome_Black|cromado\.005)/

const names = {
  BODYY: 'paint',
  Plastico: 'black',
  'Plastico.001': 'black',
  'Black_Piano.001': 'black',
  'Material.002': 'black',
  'Plastic.001': 'black',
  'Matte.005': 'black',
  'Matte.006': 'black',
  Interior: 'black',
  Windsheld_Wiper: 'black',
  'Material.003': 'trim',
  'Material.006': 'trim',
  cromado: 'chrome',
  'cromado.001': 'chrome',
  'cromado.005': 'chrome',
  'Material.004': 'chrome',
  Chrome: 'reflector',
  'Carlight_triangle_chrome_white.002': 'reflector',
  Carlight_triangle_chrome_white: 'reflector',
  DRL_Emission_material_PL: 'drl',
  Farois: 'lens',
  'Farois.002': 'lens',
  'Farois.001': 'amber',
  'Carlight_triangle_chrome_red.002': 'amber',
  'Carlight_triangle_chrome_red.003': 'amber',
  'Farois.003': 'tail',
  'Carlight_triangle_chrome_red.001': 'tail',
  Farol_Traseiro: 'rearReflector',
  Carlight_triangle_chrome_red: 'rearReflector',
  'Material.005': 'glass',
  'Material.007': 'glass',
  glass: 'mirror',
  'Rims.001': 'rim',
  'Chrome_Black.001': 'hub',
  'Brake_Disc.001': 'disc',
  'Brake_Cap.001': 'metal',
  'TiresDecal.003': 'tire',
}

function configure(material) {
  material('paint', 0x0b0c11, 0.32, 0.2)
  material('black', 0x17161d, 0.06, 0.6)
  material('trim', 0x6d7079, 0.5, 0.36)
  material('chrome', 0xf5f7ff, 0.78, 0.17)
  material('reflector', 0xe9ecf8, 0.5, 0.2)
  material('drl', 0xf7fbff, 0.1, 0.2).setEmissiveFactor([0.55, 0.6, 0.68])
  material('lens', 0xcad9ef, 0.18, 0.12, 0.17)
  material('amber', 0xf08413, 0.25, 0.16)
  material('rearReflector', 0xa30618, 0.22, 0.22)
  material('tail', 0x980016, 0.18, 0.16, 0.86).setEmissiveFactor([0.21, 0.001, 0.005])
  // The source has no cabin, so the windows stay opaque.
  material('glass', 0x0a0f19, 0.35, 0.1)
  material('mirror', 0xc6d7f4, 0.88, 0.08)
  material('rim', 0xb4b6bd, 0.62, 0.24)
  material('hub', 0x23222b, 0.4, 0.4)
  material('disc', 0x8d8f98, 0.6, 0.35)
  material('metal', 0x55565f, 0.5, 0.4)
  material('tire', 0x1c1b22, 0, 0.86)
}

// The front wheels were modelled mid-turn. Straighten them around their own centres.
function prepare(document) {
  const root = document.getRoot()
  const parts = []
  for (const node of root.listNodes()) {
    if (!node.getMesh()) continue
    const world = new T.Matrix4().fromArray(node.getWorldMatrix())
    for (const prim of node.getMesh().listPrimitives()) {
      const name = prim.getMaterial().getName()
      if (!wheel.test(name)) continue
      const position = new T.BufferAttribute(prim.getAttribute('POSITION').getArray().slice(), 3)
      const normal = new T.BufferAttribute(prim.getAttribute('NORMAL').getArray().slice(), 3)
      position.applyMatrix4(world).applyMatrix4(axes)
      const turn = new T.Matrix3().getNormalMatrix(axes.clone().multiply(world))
      normal.applyNormalMatrix(turn)
      parts.push({ node, prim, name, position, normal, world })
    }
  }
  const p = new T.Vector3()
  for (const side of [-1, 1]) {
    const box = new T.Box3()
    const front = (at, i) => at.getZ(i) < 0 && at.getX(i) * side > 0
    const tires = parts.filter(({ name }) => name === 'TiresDecal.003')
    for (const { position } of tires)
      for (let i = 0; i < position.count; i++)
        if (front(position, i)) box.expandByPoint(p.fromBufferAttribute(position, i))
    const centre = box.getCenter(new T.Vector3())
    // The tyre is narrowest across the car when it points straight ahead.
    let best = [Infinity, 0]
    for (let a = -0.6; a <= 0.6; a += 0.002) {
      let low = Infinity,
        high = -Infinity
      for (const { position } of tires)
        for (let i = 0; i < position.count; i += 23) {
          if (!front(position, i)) continue
          const x =
            (position.getX(i) - centre.x) * Math.cos(a) + (position.getZ(i) - centre.z) * Math.sin(a)
          low = Math.min(low, x)
          high = Math.max(high, x)
        }
      if (high - low < best[0]) best = [high - low, a]
    }
    console.log('front wheel', side, 'turned back by', ((best[1] * 180) / Math.PI).toFixed(1), 'degrees')
    const back = new T.Matrix4()
      .makeTranslation(centre)
      .multiply(new T.Matrix4().makeRotationY(best[1]))
      .multiply(new T.Matrix4().makeTranslation(centre.clone().negate()))
    for (const { position, normal } of parts)
      for (let i = 0; i < position.count; i++) {
        if (!front(position, i)) continue
        p.fromBufferAttribute(position, i)
          .applyMatrix4(back)
          .toArray(position.array, i * 3)
        p.fromBufferAttribute(normal, i)
          .transformDirection(back)
          .toArray(normal.array, i * 3)
      }
  }
  for (const { prim, position, normal, world } of parts) {
    const local = axes.clone().multiply(world).invert()
    position.applyMatrix4(local)
    normal.applyNormalMatrix(new T.Matrix3().getNormalMatrix(local))
    const accessor = (array) => document.createAccessor().setType('VEC3').setArray(array)
    prim
      .setAttribute('POSITION', accessor(position.array))
      .setAttribute('NORMAL', accessor(normal.array))
  }
}

function groupFor(key, x, y, z) {
  if (['rim', 'hub', 'disc', 'tire'].includes(key) || (key === 'chrome' && y < 0.4 && Math.abs(x) > 0.7))
    return 'wheel_' + (z < 0 ? 'front' : 'back') + (x < 0 ? 'L' : 'R')
  return 'body'
}

await convertCar({
  file: 'hyundai_creta.glb',
  title: 'Hyundai Creta',
  changes:
    'Rescaled, reoriented and straightened, separated wheels, simplified meshes, applied black paint, adapted materials, removed original plates and baked vertex occlusion.',
  axes,
  prepare,
  finishes: (name) => (name === 'Plate_A' ? null : names[name]),
  groupFor,
  configure,
  ratios: {
    paint: 0.085,
    black: 0.024,
    trim: 0.08,
    chrome: 0.05,
    reflector: 0.05,
    drl: 0.3,
    lens: 0.12,
    amber: 0.12,
    rearReflector: 0.05,
    tail: 0.09,
    glass: 0.5,
    mirror: 0.05,
    rim: 0.04,
    hub: 0.02,
    disc: 0.06,
    metal: 0.006,
    tire: 0.03,
  },
})
