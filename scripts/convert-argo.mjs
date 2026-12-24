import * as T from 'three'
import { convertCar } from './convert-car.mjs'

// The HGT faces -X. Rotate it to -Z, convert to metres and put the tires on the ground.
const axes = new T.Matrix4().makeRotationY(-Math.PI / 2)
axes.scale(new T.Vector3().setScalar(5.5)).setPosition(0, 0.19684, 0)

const names = {
  Badges: 'chrome',
  Lentes_Vermelhas: 'tail',
  Placas: 'black', // Includes the backing behind both grilles.
  Bottom: 'badge',
  Lentes: 'lens',
  Vidro: 'glass',
  Pisca: 'amber',
  Escape_Hgt: 'chrome',
  Fundo: 'black',
  Reflexivos_Farol: 'reflector',
  Moldura_Parachoque: 'chrome',
  Teto: 'graphite',
  Badge_At6: 'chrome',
  Aerofolio: 'graphite',
  Disco_Freio: 'disc',
  Metais: 'chrome',
  Interno: 'interior',
  Grade: 'black',
  Plasticos_Superiores: 'black',
  Plasticos_HGT: 'trim',
  Pneu: 'tire',
  Lataria: 'paint',
  Colunas: 'graphite',
  Tambor_Freio: 'disc',
  Roda_Preto: 'rim',
  Roda_Branca: 'spokes',
  Parafusos: 'rim',
  Bico_Roda: 'spokes',
}

function configure(material, withTexture) {
  material('paint', 0x151515, 0.18, 0.2)
  material('chrome', 0xececf5, 0.74, 0.17)
  material('tail', 0x9e0015, 0.18, 0.16, 0.85).setEmissiveFactor([0.22, 0.001, 0.005])
  material('lens', 0xcad9ef, 0.18, 0.12, 0.17)
  material('glass', 0x10192b, 0.31, 0.12, 0.87)
  material('amber', 0xff8409, 0.1, 0.2)
  material('badge', 0x980a1b, 0.45, 0.21)
  material('black', 0x17151e, 0.1, 0.52)
  material('graphite', 0x272632, 0.42, 0.21)
  material('trim', 0x302f38, 0.04, 0.67)
  material('interior', 0x383543, 0, 0.83)
  material('disc', 0x77767b, 0.5, 0.46)
  material('rim', 0xe7e8f0, 0.62, 0.24)
  material('spokes', 0x302f37, 0.52, 0.24)
  withTexture(material('reflector', 0xffffff, 0.34, 0.2), 'Reflexivos_Farol_sdr')
  withTexture(material('tire', 0xffffff, 0, 0.82), 'Pneu_sdr')
}

// The source splits the rims across meshes, some spanning multiple wheels.
const wheelParts = new Set(['rim', 'spokes', 'tire', 'disc'])
function groupFor(key, x, y, z) {
  if (!wheelParts.has(key)) return 'body'
  return 'wheel_' + (z < 0 ? 'front' : 'back') + (x < 0 ? 'L' : 'R')
}

await convertCar({
  file: 'fiat_argo.glb',
  title: 'Fiat Argo HGT',
  axes,
  finishes: (name) => names[name.replace(/_sdr$/, '')],
  groupFor,
  configure,
  ratios: {
    paint: 0.26,
    tire: 0.4,
    spokes: 0.015,
    rim: 0.15,
    disc: 0.5,
    glass: 0.45,
    graphite: 0.25,
    reflector: 0.55,
    lens: 0.48,
    tail: 0.66,
    chrome: 0.44,
    interior: 0.12,
  },
})
