import * as T from 'three'
import type { Model } from './contact'
import { plate, shadow, trafficPaints, vehicle } from './models'
import { GroundSparks } from './particles'
import { loadCarModel } from './player-cars'
import type { PlayerCar, Players } from './world'

// What a driver needs to expose for their car to be drawn, in any race.
type Bot = {
  model: Model | number
  wheelDistance: number
  vx: number
  speed: number
  speedLimit: number
  boosting: boolean
}

type RivalCar = {
  node: T.Group
  update: (bot: Bot, distance: number, detail: number, time?: number) => void
}

function levels(
  node: T.Group,
  near: T.Object3D,
  far: T.Object3D,
  drive?: (bot: Bot, time?: number) => void,
): RivalCar {
  function update(bot: Bot, distance: number, detail: number, time?: number) {
    near.visible = distance < detail + (near.visible ? 2 : 0)
    far.visible = !near.visible
    if (near.visible) drive?.(bot, time)
  }
  return { node, update }
}

// Each model has one driver, so its scene can be reused across retries.
export class RivalCars {
  private models = new Map<Bot['model'], RivalCar>()
  private pending = new EventTarget()
  private status: 'idle' | 'loading' | 'error' = 'idle'

  constructor(
    private players: Players,
    private templates: T.Group[],
    private env: T.Texture,
  ) {}

  prepare(race: { bots: Bot[] }) {
    if (this.status === 'error') {
      this.status = 'idle'
      return 'error'
    }
    if (this.status === 'loading') return this.pending
    if (race.bots.every(({ model }) => this.models.has(model))) return 'ready'
    this.status = 'loading'
    const load = async ({ model }: Bot) => {
      if (this.models.has(model)) return
      if (typeof model === 'number') {
        const color = [0, 3, 1][model]
        const near = this.templates[color * 3 + model].clone()
        const far = vehicle(this.env, model, trafficPaints[color], true)
        const node = new T.Group()
        node.name = ['coupe', 'suv', 'hatch'][model]
        node.add(near, far)
        this.models.set(model, levels(node, near, far))
        return
      }
      const asset = model === 'palioMordeFronha' ? 'palio' : model
      const scene = await loadCarModel('/models/rivals/' + asset + '.glb')
      scene.name = model
      if (!scene.getObjectByName('near') || !scene.getObjectByName('far'))
        throw Error('Modelo de rival inválido: ' + model)
      const garage = this.players.get(model)
      if (!garage) throw Error('Carro indisponível: ' + model)
      this.models.set(model, this.garageCar(scene, garage))
    }
    Promise.allSettled(race.bots.map(load)).then((results) => {
      const failure = results.find((r) => r.status === 'rejected')
      if (failure) console.warn('Falha ao carregar os rivais', failure.reason)
      this.status = failure ? 'error' : 'idle'
      this.pending.dispatchEvent(new Event('settled'))
    })
    return this.pending
  }

  get(model: Bot['model']) {
    return this.models.get(model)!
  }

  private garageCar(node: T.Group, garage: PlayerCar) {
    const near = node.getObjectByName('near')!
    const far = node.getObjectByName('far')!
    node.scale.copy(garage.node.scale)
    const wheels: T.Object3D[] = []
    node.traverse((obj) => {
      if (obj.name.startsWith('wheel_')) wheels.push(obj)
      if (!(obj instanceof T.Mesh)) return
      if (obj.material.name === 'paint') {
        if (garage.paintColor !== undefined) obj.material.color.setHex(garage.paintColor)
        obj.material.envMap = garage.env
        obj.material.envMapIntensity = 0.86
      } else obj.material = trim
    })

    // Reuse the calibrated plates, tyre shadows and light positions. Never
    // reparent the player's parts or change their materials while racing.
    garage.node.traverse((obj) => {
      if (obj.name === 'cabin' || (obj instanceof T.Mesh && obj.material === plate))
        near.add(obj.clone())
    })
    const lamps = garage.lamps.clone()
    const flare = garage.flare.clone()
    flare.opacity = 0.85
    for (const part of garage.fx.children) {
      if (!(part instanceof T.Mesh)) continue
      const copy = part.clone()
      if (part.material === garage.flare) copy.material = flare
      if (part.material === garage.lamps) copy.material = lamps
      if (part.material === shadow) node.add(copy)
      else near.add(copy)
    }
    const sparks = node.name === 'gol' ? new GroundSparks() : undefined
    if (sparks) near.add(sparks)
    function drive(b: Bot, time?: number) {
      sparks?.update(b.speed, time)
      for (const wheel of wheels)
        wheel.rotation.set(
          -b.wheelDistance / (garage.radius * node.scale.x),
          wheel.name.startsWith('wheel_front') ? -b.vx * 0.02 : 0,
          0,
          'YXZ',
        )
      lamps.opacity = b.speedLimit < b.speed ? 1.9 : 0.83
      flare.visible = b.boosting
    }
    return levels(node, near, far, drive)
  }
}

const trim = new T.MeshPhongMaterial({
  vertexColors: true,
  specular: 0x373745,
  shininess: 22,
  side: T.DoubleSide,
})
