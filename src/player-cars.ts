import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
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
function playerCar(name: string, url: string, radius: number) {
  const node = new T.Group(),
    wing = new T.Group(),
    fx = new T.Group()
  node.name = name
  node.add(wing, fx)
  const finish = new T.MeshStandardMaterial({
    color: 0xb9bdc3,
    roughness: 0.2,
    metalness: 0.49,
    vertexColors: true,
    envMap: env,
    envMapIntensity: 0.86,
    side: T.DoubleSide,
  })
  const neon = glow(0xb037ff, 0.93),
    flare = glow(0x64f6ff),
    lamps = glow(0xff1525, 0.9)
  const wheels: T.Object3D[] = []
  let tail: T.MeshStandardMaterial | undefined
  let status: 'idle' | 'loading' | 'ready' | 'error' = 'idle'
  function prepare() {
    if (status !== 'idle') return status
    status = 'loading'
    new GLTFLoader()
      .loadAsync(url)
      .then(({ scene }) => {
        scene.traverse((obj) => {
          if (obj.name.startsWith('wheel_') && !(obj instanceof T.Mesh)) wheels.push(obj)
          if (!(obj instanceof T.Mesh)) return
          const mat = obj.material as T.MeshStandardMaterial
          if (mat.name === 'paint') obj.material = finish
          else {
            mat.envMap = env
            mat.envMapIntensity = mat.name === 'glass' ? 0.51 : 0.6
            if (mat.transparent) mat.depthWrite = false
            if (mat.name === 'tail') tail = mat
          }
        })
        if (wheels.length !== 4 || !tail) throw new Error('GLB incompatível com ' + name)
        node.add(scene)
        status = 'ready'
      })
      .catch((error) => {
        console.error('Falha ao carregar ' + name, error)
        status = 'error'
      })
    return status
  }
  function drive(distance: number, steering: number, brake: boolean) {
    for (const wheel of wheels)
      wheel.rotation.set(
        -distance / radius,
        wheel.name.startsWith('wheel_front') ? steering : 0,
        0,
        'YXZ',
      )
    if (tail) tail.emissiveIntensity = brake ? 2.4 : 1
  }
  return { node, fx, finish, wing, neon, flare, lamps, drive, prepare }
}

export function palio() {
  const car = playerCar('Fiat Palio Fire 2008 5P Celebration', '/models/palio.glb', 0.3)
  const { node, fx, finish, wing, neon, flare, lamps } = car
  node.scale.setScalar(1.06)
  const spoiler = box(wing, finish, 1.35, 0.055, 0.238, 0, 1.478, 1.394)
  spoiler.geometry.setAttribute(
    'color',
    new T.BufferAttribute(new Float32Array(spoiler.geometry.attributes.position.count * 3).fill(1), 3),
  )
  spoiler.rotation.x = -0.08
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
  box(wing, flat(0xff1229), 0.46, 0.02, 0.02, 0, 1.463, 1.51)
  plane(fx, shadow, 5.2, 8.6, 0, 0.012, 0, true)
  plane(fx, shadow, 3.81, 6.23, 0, 0.015, 0, true)
  plane(fx, neon, 4.2, 7.2, 0, 0.023, 0, true)
  plane(fx, neon, 3.4, 2.6, 0, 0.027, 1.72, true)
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

export function fluence() {
  const car = playerCar('Renault Fluence', '/models/renault_fluence.glb', 0.314)
  const { node, fx, finish, wing, neon, flare, lamps } = car
  const graphite = matte(0x1d1b28)
  const reflected = glow(0xff1527, 0.61)
  // The recess at the back slopes inwards towards the boot lid.
  box(node, graphite, 0.492, 0.126, 0.026, 0, 0.834, 2.195).rotation.x = -0.105
  plane(node, plate, 0.472, 0.115, 0, 0.834, 2.21).rotation.x = -0.105
  box(node, graphite, 0.492, 0.127, 0.026, 0, 0.513, -2.278).rotation.x = -0.127
  plane(node, plate, 0.472, 0.115, 0, 0.513, -2.293).rotation.set(-0.127, Math.PI, 0)
  // Bend the blade to follow the curve of the boot.
  const blade = new RoundedBoxGeometry(1.68, 0.052, 0.209, 6, 0.023)
  const points = blade.attributes.position
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i)
    points.setY(i, points.getY(i) + 0.035 * x * x)
    points.setZ(i, points.getZ(i) - 0.145 * x * x)
  }
  blade.computeVertexNormals()
  blade.setAttribute('color', new T.BufferAttribute(new Float32Array(points.count * 3).fill(1), 3))
  mesh(wing, blade, finish, 0, 1.268, 2.066).rotation.x = -0.095
  for (const side of [-1, 1]) {
    box(wing, graphite, 0.074, 0.028, 0.17, side * 0.49, 1.111, 1.972).rotation.x = 0.16
    box(wing, graphite, 0.038, 0.167, 0.114, side * 0.49, 1.187, 2.005).rotation.x = 0.32
    mesh(
      wing,
      new RoundedBoxGeometry(0.026, 0.119, 0.26, 3, 0.012),
      graphite,
      side * 0.831,
      1.288,
      1.969,
    ).rotation.x = -0.12
    for (const z of [-1.386, 1.297]) {
      plane(fx, shadow, 0.98, 1.35, side * 0.762, 0.014, z, true)
      plane(fx, shadow, 0.85, 0.77, side * 0.762, 0.015, z, true)
    }
    plane(fx, lamps, 0.68, 0.4, side * 0.61, 0.905, 2.119).rotation.y = side * 0.43
    plane(fx, reflected, 1.2, 4.1, side * 0.635, 0.032, 2.6, true)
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
  neon.opacity = 0.78
  plane(fx, shadow, 5.25, 9.65, 0, 0.012, 0, true)
  plane(fx, shadow, 3.98, 7.35, 0, 0.015, 0, true)
  plane(fx, neon, 4.45, 8.15, 0, 0.023, 0, true)
  plane(fx, neon, 3.55, 2.83, 0, 0.027, 2.003, true)
  batch(wing)
  batch(fx)
  return car
}

export function argo() {
  const car = playerCar('Fiat Argo HGT', '/models/fiat_argo.glb', 0.319)
  const { node, fx, finish, wing, neon, flare, lamps } = car
  const graphite = matte(0x20202b)
  const reflected = glow(0xff1527, 0.61)
  // The rear plate sits on a sloped recess low in the bumper.
  plane(node, plate, 0.396, 0.117, 0, 0.502, 1.975).rotation.x = -0.312
  plane(node, plate, 0.396, 0.117, 0, 0.487, -2.017).rotation.set(-0.012, Math.PI, 0)

  // Mount the optional wing above the HGT's factory roof spoiler.
  const blade = new RoundedBoxGeometry(1.36, 0.046, 0.205, 5, 0.021)
  blade.setAttribute(
    'color',
    new T.BufferAttribute(new Float32Array(blade.attributes.position.count * 3).fill(1), 3),
  )
  mesh(wing, blade, finish, 0, 1.512, 1.62).rotation.x = -0.11
  for (const side of [-1, 1]) {
    box(wing, graphite, 0.046, 0.127, 0.111, side * 0.43, 1.449, 1.531).rotation.x = 0.39
    mesh(
      wing,
      new RoundedBoxGeometry(0.028, 0.102, 0.228, 3, 0.012),
      graphite,
      side * 0.676,
      1.515,
      1.62,
    ).rotation.x = -0.11
    for (const z of [-1.179, 1.353]) {
      plane(fx, shadow, 0.98, 1.35, side * 0.759, 0.014, z, true)
      plane(fx, shadow, 0.85, 0.77, side * 0.759, 0.015, z, true)
    }
    plane(fx, lamps, 0.66, 0.32, side * 0.581, 0.938, 1.886).rotation.y = side * 0.42
    plane(fx, reflected, 1.12, 4, side * 0.61, 0.03, 2.32, true)
  }
  fx.renderOrder = 1
  plane(fx, shadow, 5.2, 8.6, 0, 0.012, 0, true)
  plane(fx, shadow, 3.81, 6.23, 0, 0.015, 0, true)
  plane(fx, neon, 4.2, 7.2, 0, 0.023, 0, true)
  plane(fx, neon, 3.4, 2.6, 0, 0.027, 1.72, true)
  plane(fx, flare, 0.74, 2.25, -0.413, 0.264, 2.5, true)
  plane(fx, flare, 0.66, 0.46, -0.413, 0.264, 1.954)
  batch(wing)
  batch(fx)
  return car
}

export function hb20() {
  const car = playerCar('Hyundai HB20 2015', '/models/hyundai_hb20.glb', 0.3123)
  const { node, fx, finish, wing, neon, flare, lamps } = car
  const graphite = matte(0x20202b)
  const reflected = glow(0xff1527, 0.61)

  // The rear recess is shallow. The front bracket spans the curve above the lower grille.
  box(node, graphite, 0.423, 0.132, 0.025, 0, 0.453, 1.947).rotation.x = -0.06
  plane(node, plate, 0.41, 0.121, 0, 0.453, 1.961).rotation.x = -0.06
  box(node, graphite, 0.423, 0.132, 0.036, 0, 0.46, -1.945)
  plane(node, plate, 0.41, 0.121, 0, 0.46, -1.965).rotation.y = Math.PI

  // Sweep the ends forward, keeping the centre clear of the roof antenna.
  const blade = new RoundedBoxGeometry(1.3, 0.047, 0.19, 5, 0.021)
  const points = blade.attributes.position
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i)
    points.setZ(i, points.getZ(i) - 0.15 * x * x)
    points.setY(i, points.getY(i) + 0.04 * x * x)
  }
  blade.computeVertexNormals()
  blade.setAttribute('color', new T.BufferAttribute(new Float32Array(points.count * 3).fill(1), 3))
  mesh(wing, blade, finish, 0, 1.523, 1.548).rotation.x = -0.1
  for (const side of [-1, 1]) {
    box(wing, graphite, 0.064, 0.019, 0.103, side * 0.405, 1.395, 1.394)
    box(wing, graphite, 0.036, 0.155, 0.077, side * 0.405, 1.452, 1.439).rotation.x = 0.63
    mesh(
      wing,
      new RoundedBoxGeometry(0.024, 0.09, 0.21, 3, 0.01),
      graphite,
      side * 0.646,
      1.54,
      1.486,
    ).rotation.x = -0.1
    for (const [x, z] of [
      [0.709, -1.194],
      [0.719, 1.366],
    ]) {
      plane(fx, shadow, 0.98, 1.35, side * x, 0.014, z, true)
      plane(fx, shadow, 0.85, 0.77, side * x, 0.015, z, true)
    }
    plane(fx, lamps, 0.61, 0.293, side * 0.56, 0.951, 1.848).rotation.y = side * 0.39
    plane(fx, reflected, 1.12, 4, side * 0.59, 0.03, 2.32, true)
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
  plane(fx, neon, 4.2, 7.2, 0, 0.023, 0, true)
  plane(fx, neon, 3.4, 2.6, 0, 0.027, 1.72, true)
  batch(wing)
  batch(fx)
  return car
}
