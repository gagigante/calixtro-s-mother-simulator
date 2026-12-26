import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { GroundSparks } from './particles'
import { crew } from './crew'
import { batch, box, glow, matte, mesh, plane, shadow, flat, plate, texture } from './models'

// A dark horizon and long highlights keep the silver paint neutral at sunset.
function reflections() {
  const map = texture(1024, 512, (c) => {
    const gradient = c.createLinearGradient(0, 0, 0, 512)
    for (const [t, color] of [
      [0, '#6a78a1'],
      [0.24, '#c1c8ec'],
      [0.41, '#ffe9de'],
      [0.46, '#d29d8e'],
      [0.49, '#19192b'],
      [0.54, '#15162a'],
      [0.67, '#616378'],
      [1, '#131523'],
    ] as const)
      gradient.addColorStop(t, color)
    c.fillStyle = gradient
    c.fillRect(0, 0, 1024, 512)
    for (let i = 0; i < 52; i++) {
      c.fillStyle = i % 2 ? '#252639' : '#363749'
      c.fillRect(i * 20, 209 + Math.cos(i * 3.5) * 26, 20, 66)
      c.fillStyle = '#f9c398'
      c.fillRect(i * 20 + 7, 227, 5, 3)
    }
    c.fillStyle = '#f9ffff'
    for (let i = 0; i < 4; i++) c.fillRect(i * 256 + 38, 135, 156, 18)
  })
  map.mapping = T.EquirectangularReflectionMapping
  return map
}

function lettering(text: string) {
  return new T.MeshBasicMaterial({
    transparent: true,
    map: texture(256, 84, (c) => {
      c.textAlign = 'center'
      c.font = 'italic bold 66px Arial'
      c.shadowColor = '#060416'
      c.shadowBlur = 5
      c.shadowOffsetY = 6
      c.fillStyle = '#fff'
      c.fillText(text, 128, 59, 230)
    }),
  })
}
const env = reflections()
const palioModel = '/models/palio.glb'
const palioTemplates = new Map<string, Promise<T.Group>>()
export function loadCarModel(url: string) {
  const load = () => new GLTFLoader().loadAsync(url).then(({ scene }) => scene)
  if (!url.endsWith('/palio.glb')) return load()
  // Share geometry across Palio paints, keeping the full and lightweight
  // templates separate. Each driver needs independent wheels and materials.
  let pending = palioTemplates.get(url)
  if (!pending) {
    pending = load().catch((error) => {
      palioTemplates.delete(url)
      throw error
    })
    palioTemplates.set(url, pending)
  }
  return pending.then((template) => {
    const scene = template.clone()
    const materials = new Map<T.Material, T.Material>()
    scene.traverse((obj) => {
      if (!(obj instanceof T.Mesh)) return
      const mat = obj.material
      if (!materials.has(mat)) materials.set(mat, mat.clone())
      obj.material = materials.get(mat)!
    })
    return scene
  })
}

function playerCar(name: string, url: string, radius: number, paintColor?: number) {
  const node = new T.Group(),
    fx = new T.Group()
  const suspension = new T.Group()
  node.name = name
  node.add(fx)
  const flare = glow(0x64f6ff),
    lamps = glow(0xff1525, 0.9)
  const wheels: T.Object3D[] = []
  let tail: T.MeshStandardMaterial | undefined
  // Repeated prepares share a single completion signal, even across garage and race.
  const pending = new EventTarget()
  let status: 'idle' | 'loading' | 'ready' | 'error' = 'idle'
  function prepare() {
    if (status !== 'idle') return status === 'loading' ? pending : status
    status = 'loading'
    loadCarModel(url)
      .then((scene) => {
        scene.traverse((obj) => {
          if (obj.name.startsWith('wheel_') && !(obj instanceof T.Mesh)) wheels.push(obj)
          if (!(obj instanceof T.Mesh)) return
          const mat = obj.material as T.MeshStandardMaterial
          if (mat.name === 'paint' && paintColor !== undefined) mat.color.setHex(paintColor)
          mat.envMap = env
          mat.envMapIntensity =
            mat.name === 'paint' || mat.name === 'roof' ? 0.86 : mat.name === 'glass' ? 0.51 : 0.6
          if (mat.transparent) mat.depthWrite = false
          if (mat.name === 'tail') tail = mat
        })
        const body = scene.getObjectByName('body')
        if (wheels.length !== 4 || !tail || !body) throw new Error('GLB incompatível com ' + name)
        // Plates, badges and exhaust move with the shell. Tyres and contact
        // shadows stay planted while the suspension rolls and dives.
        suspension.add(body, ...node.children.filter((child) => child !== fx))
        node.add(scene, suspension)
        status = 'ready'
      })
      .catch((error) => {
        console.error('Falha ao carregar ' + name, error)
        status = 'error'
      })
      .finally(() => pending.dispatchEvent(new Event('settled')))
    return pending
  }
  function drive(distance: number, steering: number, brake: boolean, pitch = 0, roll = 0) {
    suspension.rotation.set(pitch, 0, roll)
    for (const wheel of wheels)
      wheel.rotation.set(
        -distance / radius,
        wheel.name.startsWith('wheel_front') ? steering : 0,
        0,
        'YXZ',
      )
    if (tail) tail.emissiveIntensity = brake ? 2.4 : 1
  }
  return { node, fx, flare, lamps, drive, prepare, radius, env, paintColor }
}

export const palios = {
  palio: { name: 'Fiat Palio de manobras', paintColor: undefined, credits: null },
  palioMordeFronha: { name: 'Fiat Palio Morde Fronha', paintColor: 0xffffff, credits: null },
  palioKayko: { name: 'Fiat Palio do Kaykó', paintColor: 0xa7bdae, credits: null },
}

export function palio(version: keyof typeof palios = 'palio') {
  const { name, paintColor } = palios[version]
  const car = playerCar(name, palioModel, 0.3, paintColor)
  const { node, fx, flare, lamps } = car
  node.scale.setScalar(1.06)
  box(node, flat(0x211e26), 0.516, 0.164, 0.022, 0, 0.786, 1.911).rotation.x = -0.12
  plane(node, plate, 0.49, 0.147, 0, 0.786, 1.928).rotation.x = -0.12
  plane(node, plate, 0.5, 0.147, 0, 0.443, -1.991).rotation.y = Math.PI
  plane(node, lettering('Palio'), 0.193, 0.062, -0.443, 0.935, 1.885).rotation.y = -0.18
  plane(node, lettering('Fire'), 0.155, 0.056, 0.447, 0.937, 1.881).rotation.y = 0.18
  for (const side of [-1, 1])
    for (const z of [-1.18, 1.382]) {
      plane(fx, shadow, 0.98, 1.35, 0.755 * side, 0.014, z, true)
      plane(fx, shadow, 0.85, 0.77, 0.755 * side, 0.015, z, true)
    }
  plane(fx, shadow, 5.2, 8.6, 0, 0.012, 0, true)
  plane(fx, shadow, 3.81, 6.23, 0, 0.015, 0, true)
  plane(fx, flare, 0.55, 2.1, -0.355, 0.21, 2.453, true)
  plane(fx, flare, 0.55, 0.41, -0.355, 0.21, 1.933)
  const reflected = glow(0xf21323, 0.61)
  for (const side of [-1, 1]) {
    plane(fx, lamps, 0.5, 0.54, side * 0.733, 0.9, 1.923)
    plane(fx, reflected, 1.12, 4, side * 0.71, 0.03, 2.26, true)
  }
  batch(fx)
  return car
}

let sharedReflection: T.MeshBasicMaterial | undefined
function tailLightReflection() {
  return (sharedReflection ??= glow(0xff1527, 0.61))
}

export function fluence() {
  const car = playerCar('Renault Fluence do Naldeco', '/models/renault_fluence.glb', 0.314)
  const { node, fx, flare, lamps } = car
  const graphite = matte(0x1d1b28)
  // The recess at the back slopes inwards towards the boot lid.
  box(node, graphite, 0.492, 0.126, 0.026, 0, 0.834, 2.195).rotation.x = -0.105
  plane(node, plate, 0.472, 0.115, 0, 0.834, 2.21).rotation.x = -0.105
  box(node, graphite, 0.492, 0.127, 0.026, 0, 0.513, -2.278).rotation.x = -0.127
  plane(node, plate, 0.472, 0.115, 0, 0.513, -2.293).rotation.set(-0.127, Math.PI, 0)
  for (const side of [-1, 1]) {
    for (const z of [-1.386, 1.297]) {
      plane(fx, shadow, 0.98, 1.35, side * 0.762, 0.014, z, true)
      plane(fx, shadow, 0.85, 0.77, side * 0.762, 0.015, z, true)
    }
    plane(fx, lamps, 0.68, 0.4, side * 0.61, 0.905, 2.119).rotation.y = side * 0.43
    plane(fx, tailLightReflection(), 1.2, 4.1, side * 0.635, 0.032, 2.6, true)
  }
  // Follow the slanted lip of the GLB's single left exhaust, inset under the bumper.
  const outlet = new T.Vector3(-0.397, 0.347, 2.215)
  const rim = mesh(node, new T.TorusGeometry(0.035, 0.0035, 8, 32), matte(0xb3a58c))
  rim.position.copy(outlet)
  rim.rotation.x = 0.22
  const bore = mesh(node, new T.CircleGeometry(0.033, 32), flat(0x09070a))
  bore.position.copy(outlet)
  bore.position.z -= 0.006
  bore.rotation.x = rim.rotation.x
  plane(fx, flare, 0.71, 2.35, outlet.x, outlet.y, outlet.z + 0.61, true)
  plane(fx, flare, 0.68, 0.52, outlet.x, outlet.y, outlet.z + 0.026)
  // Keep contact with the road visible through the garage's ambient light.
  fx.renderOrder = 1
  plane(fx, shadow, 5.25, 9.65, 0, 0.012, 0, true)
  plane(fx, shadow, 3.98, 7.35, 0, 0.015, 0, true)
  batch(fx)
  return car
}

export function argo() {
  const car = playerCar('Fiat Argo com avarias', '/models/fiat_argo.glb', 0.319)
  const { node, fx, flare, lamps } = car
  // The rear plate sits on a sloped recess low in the bumper.
  plane(node, plate, 0.396, 0.117, 0, 0.502, 1.975).rotation.x = -0.312
  plane(node, plate, 0.396, 0.117, 0, 0.487, -2.017).rotation.set(-0.012, Math.PI, 0)

  for (const side of [-1, 1]) {
    for (const z of [-1.179, 1.353]) {
      plane(fx, shadow, 0.98, 1.35, side * 0.759, 0.014, z, true)
      plane(fx, shadow, 0.85, 0.77, side * 0.759, 0.015, z, true)
    }
    plane(fx, lamps, 0.66, 0.32, side * 0.581, 0.938, 1.886).rotation.y = side * 0.42
    plane(fx, tailLightReflection(), 1.12, 4, side * 0.61, 0.03, 2.32, true)
  }
  fx.renderOrder = 1
  plane(fx, shadow, 5.2, 8.6, 0, 0.012, 0, true)
  plane(fx, shadow, 3.81, 6.23, 0, 0.015, 0, true)
  plane(fx, flare, 0.74, 2.25, -0.413, 0.264, 2.5, true)
  plane(fx, flare, 0.66, 0.46, -0.413, 0.264, 1.954)
  batch(fx)
  return car
}

export function hb20() {
  const car = playerCar('Hyundai HB20 roedores', '/models/hyundai_hb20.glb', 0.3123)
  const { node, fx, flare, lamps } = car
  const graphite = matte(0x20202b)

  // The rear recess is shallow. The front bracket spans the curve above the lower grille.
  box(node, graphite, 0.423, 0.132, 0.025, 0, 0.453, 1.947).rotation.x = -0.06
  plane(node, plate, 0.41, 0.121, 0, 0.453, 1.961).rotation.x = -0.06
  box(node, graphite, 0.423, 0.132, 0.036, 0, 0.46, -1.945)
  plane(node, plate, 0.41, 0.121, 0, 0.46, -1.965).rotation.y = Math.PI

  for (const side of [-1, 1]) {
    for (const [x, z] of [
      [0.709, -1.194],
      [0.719, 1.366],
    ]) {
      plane(fx, shadow, 0.98, 1.35, side * x, 0.014, z, true)
      plane(fx, shadow, 0.85, 0.77, side * x, 0.015, z, true)
    }
    plane(fx, lamps, 0.61, 0.293, side * 0.56, 0.951, 1.848).rotation.y = side * 0.39
    plane(fx, tailLightReflection(), 1.12, 4, side * 0.59, 0.03, 2.32, true)
  }

  // No exhaust mesh in the source. Tuck a single outlet under the right bumper lip.
  const outlet = new T.Vector3(0.39, 0.205, 1.908)
  mesh(
    node,
    new T.CylinderGeometry(0.031, 0.031, 0.19, 24, 1, true),
    matte(0x595860),
    outlet.x,
    outlet.y + 0.027,
    outlet.z - 0.091,
  ).rotation.x = Math.PI / 2 + 0.29
  mesh(
    node,
    new T.CircleGeometry(0.029, 24),
    flat(0x09070a),
    outlet.x,
    outlet.y,
    outlet.z - 0.002,
  ).rotation.x = 0.29
  plane(fx, flare, 0.68, 2.25, outlet.x, outlet.y, outlet.z + 0.58, true)
  plane(fx, flare, 0.63, 0.44, outlet.x, outlet.y, outlet.z + 0.025)
  fx.renderOrder = 1
  plane(fx, shadow, 5.2, 8.6, 0, 0.012, 0, true)
  plane(fx, shadow, 3.81, 6.23, 0, 0.015, 0, true)
  batch(fx)
  return car
}

export function golf() {
  const car = playerCar('VW Golf Reels', '/models/vw_golf.glb', 0.3069)
  const { node, fx, flare, lamps } = car
  const graphite = matte(0x191923)

  // The rear bumper has a narrow, sloping recess below the hatch.
  box(node, graphite, 0.328, 0.132, 0.015, 0, 0.45, 2.032).rotation.x = -0.225
  plane(node, plate, 0.316, 0.119, 0, 0.45, 2.041).rotation.x = -0.225
  box(node, graphite, 0.413, 0.127, 0.024, 0, 0.453, -2.068).rotation.x = -0.06
  plane(node, plate, 0.401, 0.116, 0, 0.453, -2.082).rotation.set(-0.06, Math.PI, 0)

  const badge = new T.MeshBasicMaterial({
    transparent: true,
    map: texture(384, 112, (c) => {
      c.font = 'bold 94px Arial'
      c.textAlign = 'center'
      c.letterSpacing = '9px'
      c.lineWidth = 6
      c.strokeStyle = '#171822'
      c.strokeText('GOLF', 196, 91)
      const chrome = c.createLinearGradient(0, 21, 0, 91)
      chrome.addColorStop(0, '#ffffff')
      chrome.addColorStop(0.45, '#e9ecf3')
      chrome.addColorStop(0.52, '#676975')
      chrome.addColorStop(1, '#e2e4ed')
      c.fillStyle = chrome
      c.fillText('GOLF', 196, 89)
    }),
  })
  plane(node, badge, 0.173, 0.047, -0.41, 0.855, 1.9448).rotation.set(-0.143, -0.156, 0)

  for (const side of [-1, 1]) {
    for (const [x, z] of [
      [0.741, -1.193],
      [0.734, 1.309],
    ]) {
      plane(fx, shadow, 0.98, 1.35, side * x, 0.014, z, true)
      plane(fx, shadow, 0.85, 0.77, side * x, 0.015, z, true)
    }
    plane(fx, lamps, 0.57, 0.31, side * 0.604, 0.835, 1.929).rotation.y = side * 0.36
    plane(fx, tailLightReflection(), 1.12, 4, side * 0.61, 0.03, 2.36, true)
  }
  plane(fx, flare, 0.66, 2.25, -0.448, 0.256, 2.585, true)
  plane(fx, flare, 0.58, 0.44, -0.448, 0.256, 2.027)
  fx.renderOrder = 1
  plane(fx, shadow, 5.2, 8.6, 0, 0.012, 0, true)
  plane(fx, shadow, 3.81, 6.23, 0, 0.015, 0, true)
  batch(fx)
  return car
}

export function creta() {
  const car = playerCar('Hyundai Creta da tia Carla', '/models/hyundai_creta.glb', 0.3404)
  const { node, fx, flare, lamps } = car
  const graphite = matte(0x191a22)

  // The source leaves an opening behind its rear plate, so the bracket fills the whole recess.
  box(node, graphite, 0.62, 0.17, 0.02, 0, 0.69, 2.082).rotation.x = -0.14
  plane(node, plate, 0.44, 0.128, 0, 0.69, 2.0945).rotation.x = -0.14
  box(node, graphite, 0.45, 0.138, 0.03, 0, 0.49, -2.128)
  plane(node, plate, 0.43, 0.125, 0, 0.49, -2.1445).rotation.y = Math.PI

  for (const side of [-1, 1]) {
    for (const z of [-1.295, 1.295]) {
      plane(fx, shadow, 1, 1.45, side * 0.765, 0.014, z, true)
      plane(fx, shadow, 0.88, 0.85, side * 0.765, 0.015, z, true)
    }
    plane(fx, lamps, 0.62, 0.34, side * 0.66, 1.02, 1.985).rotation.y = side * 0.5
    plane(fx, tailLightReflection(), 1.2, 4.1, side * 0.64, 0.03, 2.5, true)
  }
  // No exhaust in the source. The nitro leaves from under the left of the bumper.
  const outlet = new T.Vector3(-0.43, 0.27, 2.0)
  mesh(
    node,
    new T.CylinderGeometry(0.033, 0.033, 0.2, 24, 1, true),
    matte(0x595860),
    outlet.x,
    outlet.y,
    outlet.z - 0.1,
  ).rotation.x = Math.PI / 2
  mesh(node, new T.CircleGeometry(0.031, 24), flat(0x09070a), outlet.x, outlet.y, outlet.z - 0.004)
  plane(fx, flare, 0.68, 2.25, outlet.x, outlet.y, outlet.z + 0.58, true)
  plane(fx, flare, 0.63, 0.46, outlet.x, outlet.y, outlet.z + 0.025)
  fx.renderOrder = 1
  plane(fx, shadow, 5.3, 8.9, 0, 0.012, 0, true)
  plane(fx, shadow, 3.95, 6.5, 0, 0.015, 0, true)
  batch(fx)
  return car
}

export function weekend() {
  const car = playerCar('Fiat Palio Weekend nicotinado', '/models/palio_weekend.glb', 0.294)
  const { node, fx, flare, lamps, drive } = car
  node.scale.setScalar(1.04)
  // The 1998 car carries its rear plate on the bumper, clear of the open tailgate.
  box(node, matte(0x191a22), 0.43, 0.13, 0.02, 0, 0.525, 2.036)
  plane(node, plate, 0.41, 0.118, 0, 0.525, 2.047)
  plane(node, plate, 0.41, 0.108, 0, 0.466, -2.068).rotation.y = Math.PI

  // The source is an empty shell. Fit a floor, seats and a dashboard inside it.
  const cabin = new T.Group(),
    carpet = matte(0x1b1922),
    fabric = matte(0x34313d)
  cabin.name = 'cabin'
  node.add(cabin)
  box(cabin, carpet, 1.1, 0.05, 1.2, 0, 0.585, 1.4)
  box(cabin, carpet, 1.3, 0.05, 1.75, 0, 0.36, -0.08)
  box(cabin, carpet, 1.24, 0.36, 0.3, 0, 0.77, -0.82)
  box(cabin, fabric, 1.16, 0.2, 0.5, 0, 0.51, 0.56)
  box(cabin, fabric, 1.16, 0.34, 0.1, 0, 0.7, 0.84)
  for (const side of [-1, 1]) {
    box(cabin, fabric, 0.44, 0.2, 0.46, side * 0.31, 0.5, -0.24)
    box(cabin, fabric, 0.43, 0.55, 0.11, side * 0.31, 0.83, 0.02).rotation.x = 0.16
    box(cabin, fabric, 0.23, 0.13, 0.08, side * 0.31, 1.17, 0.08)
  }
  batch(cabin)

  const createRiders = () =>
    crew([
      { who: 'bluecap', at: [-0.37, 0.65, 1.87], legs: 'hanging' },
      { who: 'longhair', at: [0.37, 0.65, 1.87], legs: 'hanging' },
      // The middle seat stays further in, so the plate and the back seat remain visible.
      { who: 'thumbs', at: [0, 0.66, 1.62], legs: 'crossed' },
      { who: 'whitecap', at: [-0.34, 0.67, 1.4] },
      { who: 'bun', at: [0.34, 0.67, 1.4] },
      { who: 'beard', at: [-0.38, 0.65, 0.58], turn: -0.55 },
      { who: 'navy', at: [0, 0.65, 0.6] },
      { who: 'blackcap', at: [0.38, 0.65, 0.58], turn: 0.55 },
    ])
  let riders: ReturnType<typeof crew> | undefined

  for (const side of [-1, 1]) {
    for (const z of [-1.307, 1.154]) {
      plane(fx, shadow, 0.95, 1.3, side * 0.655, 0.014, z, true)
      plane(fx, shadow, 0.82, 0.74, side * 0.655, 0.015, z, true)
    }
    plane(fx, lamps, 0.36, 0.5, side * 0.69, 0.825, 1.93).rotation.y = side * 0.5
    plane(fx, tailLightReflection(), 1.12, 4, side * 0.64, 0.03, 2.35, true)
  }
  plane(fx, flare, 0.6, 2.15, -0.355, 0.29, 2.55, true)
  plane(fx, flare, 0.56, 0.42, -0.355, 0.29, 2.02)
  fx.renderOrder = 1
  plane(fx, shadow, 5.1, 8.7, 0, 0.012, 0, true)
  plane(fx, shadow, 3.7, 6.3, 0, 0.015, 0, true)
  batch(fx)
  return {
    ...car,
    prepare() {
      // The lightweight rival uses the cabin but never needs the full crew.
      if (!riders) {
        riders = createRiders()
        node.add(riders.node)
      }
      return car.prepare()
    },
    drive(distance: number, steering: number, brake: boolean, pitch = 0, roll = 0) {
      drive(distance, steering, brake, pitch, roll)
      riders?.sway(distance * 0.03, steering)
    },
  }
}

export function cruze() {
  const car = playerCar('GM Cruze do pmminho', '/models/chevrolet_cruze.glb', 0.3273)
  const { node, fx, flare, lamps } = car
  const graphite = matte(0x191a22)
  box(node, graphite, 0.502, 0.128, 0.028, 0, 0.449, -2.24)
  plane(node, plate, 0.484, 0.116, 0, 0.449, -2.256).rotation.y = Math.PI
  box(node, graphite, 0.502, 0.128, 0.014, 0, 0.54, 2.181).rotation.x = -0.134
  plane(node, plate, 0.484, 0.116, 0, 0.54, 2.19).rotation.x = -0.134

  for (const side of [-1, 1]) {
    for (const z of [-1.305, 1.374]) {
      plane(fx, shadow, 1, 1.4, side * 0.77, 0.014, z, true)
      plane(fx, shadow, 0.88, 0.82, side * 0.77, 0.015, z, true)
    }
    plane(fx, lamps, 0.55, 0.41, side * 0.65, 0.91, 2.058).rotation.y = side * 0.54
    plane(fx, tailLightReflection(), 1.2, 4.1, side * 0.65, 0.03, 2.56, true)
  }
  // The GLB includes a single chrome exhaust tucked into the left side of the valance.
  const outlet = new T.Vector3(-0.474, 0.329, 2.11)
  mesh(node, new T.CircleGeometry(0.032, 24), flat(0x09070a), outlet.x, outlet.y, outlet.z - 0.004)
  plane(fx, flare, 0.68, 2.25, outlet.x, outlet.y, outlet.z + 0.58, true)
  plane(fx, flare, 0.63, 0.46, outlet.x, outlet.y, outlet.z + 0.025)
  fx.renderOrder = 1
  plane(fx, shadow, 5.3, 9.5, 0, 0.012, 0, true)
  plane(fx, shadow, 3.98, 7.2, 0, 0.015, 0, true)
  batch(fx)
  return car
}

export function gol() {
  const car = playerCar('VW Gol G2 baixo', '/models/vw_gol.glb', 0.2913)
  const { node, fx, lamps, flare } = car
  // Match the Palio's in-game scale (4.20 m long, 0.318 m tyre radius).
  node.scale.setScalar(1.1)
  const trim = matte(0x181821)
  box(node, trim, 0.408, 0.136, 0.012, 0, 0.31, -1.938).rotation.x = -0.019
  plane(node, plate, 0.395, 0.122, 0, 0.31, -1.945).rotation.set(-0.019, Math.PI, 0)
  box(node, trim, 0.408, 0.136, 0.012, 0, 0.33, 1.889).rotation.x = -0.148
  plane(node, plate, 0.395, 0.122, 0, 0.331, 1.896).rotation.x = -0.148

  for (const side of [-1, 1]) {
    for (const [x, z] of [
      [0.638, -1.196],
      [0.659, 1.363],
    ]) {
      plane(fx, shadow, 0.92, 1.24, side * x, 0.014, z, true)
      plane(fx, shadow, 0.79, 0.73, side * x, 0.015, z, true)
    }
    plane(fx, lamps, 0.47, 0.38, side * 0.632, 0.71, 1.87).rotation.y = side * 0.27
    plane(fx, tailLightReflection(), 1, 3.7, side * 0.63, 0.03, 2.22, true)
  }
  plane(fx, flare, 0.56, 2.1, -0.406, 0.113, 2.41, true)
  plane(fx, flare, 0.5, 0.32, -0.406, 0.113, 1.85)
  fx.renderOrder = 1
  plane(fx, shadow, 4.8, 8, 0, 0.012, 0, true)
  plane(fx, shadow, 3.6, 6, 0, 0.015, 0, true)
  batch(fx)
  const sparks = new GroundSparks()
  fx.add(sparks)
  function drive(
    distance: number,
    steering: number,
    brake: boolean,
    pitch = 0,
    roll = 0,
    speed = 0,
    time?: number,
  ) {
    // Short suspension travel keeps the sills above the road and the tyres inside the arches.
    car.drive(distance, T.MathUtils.clamp(steering, -0.2, 0.2), brake, pitch * 0.32, roll * 0.32)
    sparks.update(speed, time)
  }
  return { ...car, drive }
}
