// Somente leitura. Executar da raiz do jogo, com as dependências do projeto.
import { statSync } from 'node:fs'
import { extname } from 'node:path'
import { NodeIO } from '@gltf-transform/core'
import * as T from 'three'

const [file, mode, side, a, b] = process.argv.slice(2)
const format = extname(file ?? '').toLowerCase()
if (
  !['.glb', '.skp'].includes(format) ||
  ![undefined, '--pecas', '--validar', '--medir'].includes(mode) ||
  (format === '.skp' && ['--medir', '--validar'].includes(mode)) ||
  (mode === '--medir' &&
    (!['traseira', 'frente', 'topo'].includes(side) || ![+a, +b].every(Number.isFinite)))
) {
  console.error('Uso: node inspecionar.mjs arquivo.glb|arquivo.skp [--pecas]')
  console.error('GLB: --validar | --medir traseira X Y | --medir frente X Y | --medir topo X Z')
  process.exit(2)
}
const bounds = new T.Box3()
const rows = new Map()
const surfaces = []
const vec = (v) =>
  v
    .toArray()
    .map((n) => +n.toFixed(4))
    .join(' ')
const size = (box) => box.getSize(new T.Vector3())
const center = (box) => box.getCenter(new T.Vector3())
let triangles = 0
function record(node, material, positions, faces) {
  const key = mode === '--pecas' ? node + ' / ' + material : material
  if (!rows.has(key)) rows.set(key, { faces: 0, bounds: new T.Box3() })
  const row = rows.get(key)
  const box = new T.Box3().setFromBufferAttribute(positions)
  row.bounds.union(box)
  row.faces += faces
  triangles += faces
  bounds.union(box)
  return box
}

const wheels = ['wheel_frontL', 'wheel_frontR', 'wheel_backL', 'wheel_backR']
function check(ok, message) {
  if (!ok) {
    console.error('Falha:', message)
    process.exitCode = 1
  }
}
function validate(nodes, parts) {
  const names = nodes.map((n) => n.getName())
  for (const name of ['body', ...wheels])
    check(names.filter((n) => n === name).length === 1, 'esperado um grupo ' + name)
  check(names.filter((n) => n.startsWith('wheel_')).length === 4, 'esperadas quatro rodas')
  const paint = parts.filter((p) => p.key === 'paint')
  const lamps = parts.filter((p) => p.key === 'tail')
  check(paint.length && paint.every((p) => p.prim.getAttribute('COLOR_0')), 'paint precisa de COLOR_0')
  check(
    lamps.length &&
      lamps.every((p) =>
        p.prim
          .getMaterial()
          .getEmissiveFactor()
          .some((n) => n > 0),
      ),
    'tail precisa de emissão para acender ao frear',
  )
  for (const node of nodes.filter((n) => wheels.includes(n.getName()))) {
    const name = node.getName()
    const pivot = new T.Vector3().setFromMatrixPosition(new T.Matrix4().fromArray(node.getWorldMatrix()))
    // GLTFLoader transforma uma malha de uma só primitiva em Mesh, ignorado por playerCar.
    check(
      !node.getMesh() || node.getMesh().listPrimitives().length > 1,
      name + ' seria um Mesh sem grupo',
    )
    check(
      (name.endsWith('L') ? pivot.x < 0 : pivot.x > 0) &&
        (name.startsWith('wheel_front') ? pivot.z < 0 : pivot.z > 0),
      name + ' no quadrante errado',
    )
    const tire = new T.Box3()
    const wheelNodes = new Set()
    node.traverse((child) => wheelNodes.add(child))
    for (const part of parts)
      if (wheelNodes.has(part.node) && ['tire', 'rubber'].includes(part.key)) tire.union(part.box)
    check(!tire.isEmpty(), name + ' sem pneu tire/rubber no grupo exportado')
    if (tire.isEmpty()) continue
    const radius = size(tire).y / 2
    console.log(name, 'pivô', vec(pivot), 'raio', radius.toFixed(4), 'piso', tire.min.y.toFixed(4))
    check(radius > 0 && center(tire).distanceTo(pivot) < 0.01, name + ' com pivô fora do centro do pneu')
    check(Math.abs(tire.min.y) < 0.01, name + ' fora do chão')
  }
  if (!process.exitCode) console.log('Estrutura do carro OK')
}

if (format === '.skp') {
  const { SkpFile, worldPositions } = await import('openskp')
  const scene = SkpFile.open(file).buildScene({
    frontSideOnly: true,
    originalTextures: true,
    includeCurveSets: false,
  })
  console.log('Texturas', scene.textures.map((t) => t.mimeType).join(', ') || 'nenhuma')
  for (const p of scene.glbPrimitives) {
    record(
      p.geomName,
      scene.gltfMaterials[p.materialIndex]?.name || '(sem nome)',
      new T.Float32BufferAttribute(worldPositions(p), 3),
      p.indices.length / 3,
    )
  }
} else {
  const root = (await new NodeIO().read(file)).getRoot()
  const scene = root.getDefaultScene() ?? root.listScenes()[0]
  const nodes = [],
    parts = []
  const material = new T.MeshBasicMaterial({ side: T.DoubleSide })
  scene.traverse((node) => {
    nodes.push(node)
    const matrix = new T.Matrix4().fromArray(node.getWorldMatrix())
    for (const prim of node.getMesh()?.listPrimitives() ?? []) {
      const key = prim.getMaterial()?.getName() || '(sem nome)'
      const positions = new T.BufferAttribute(
        prim.getAttribute('POSITION').getArray().slice(),
        3,
      ).applyMatrix4(matrix)
      const indices = prim.getIndices()
      if (prim.getMode() !== 4) throw new Error('Primitiva sem triângulos em ' + node.getName())
      const box = record(node.getName(), key, positions, (indices?.getCount() ?? positions.count) / 3)
      parts.push({ node, key, prim, box })
      if (mode === '--medir') {
        const geo = new T.BufferGeometry().setAttribute('position', positions)
        if (indices) geo.setIndex(new T.BufferAttribute(indices.getArray(), 1))
        const obj = new T.Mesh(geo, material)
        obj.name = node.getName() + ' / ' + key
        surfaces.push(obj)
      }
    }
  })
  if (mode === '--validar') validate(nodes, parts)
  else if (mode !== '--medir') {
    console.log('Metadados', JSON.stringify(root.getAsset().extras ?? {}))
    console.log(
      'Materiais com textura de cor',
      root
        .listMaterials()
        .filter((m) => m.getBaseColorTexture())
        .map((m) => m.getName())
        .join(', ') || 'nenhum',
    )
    for (const p of parts)
      if (!p.prim.getIndices() || !p.prim.getAttribute('NORMAL') || !p.prim.getMaterial())
        console.warn('Verificar índices, normais e material em', p.node.getName())
  }
}

if (mode === '--medir') {
  const z = side === 'frente' ? bounds.min.z - 1 : bounds.max.z + 1
  const ray =
    side === 'topo'
      ? new T.Raycaster(new T.Vector3(+a, bounds.max.y + 1, +b), new T.Vector3(0, -1, 0))
      : new T.Raycaster(new T.Vector3(+a, +b, z), new T.Vector3(0, 0, side === 'frente' ? 1 : -1))
  const hits = ray.intersectObjects(surfaces, false)
  if (!hits.length) console.log('Nenhuma superfície nessas coordenadas.')
  for (const hit of hits.slice(0, 5))
    console.log(hit.object.name, 'XYZ', vec(hit.point), 'normal', vec(hit.face.normal))
} else {
  console.log(file, (statSync(file).size / 1048576).toFixed(2), 'MiB', triangles, 'triângulos')
  console.log('Dimensões XYZ', vec(size(bounds)), 'mín', vec(bounds.min), 'máx', vec(bounds.max))
  if (!mode || mode === '--pecas')
    for (const [key, row] of rows)
      console.log(key, row.faces, 'tri', vec(row.bounds.min), '→', vec(row.bounds.max))
}
