import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.route('**/blank', (r) => r.fulfill({ contentType: 'text/html', body: '<html></html>' }))
  await page.route('**/images/**', (r) => r.abort('connectionreset'))
  await page.goto(server.resolvedUrls.local[0] + 'blank')
  const checks = await page.evaluate(async () => {
    const { World } = await import('/src/world.ts')
    const { district } = await import('/src/simulation.ts')
    const world = new World(null, null)
    const { camera } = world
    let seen = 0
    for (const s of [0, 24, 949, 950, 1880, 2820, 3800, 10001, 0]) {
      world.track({ s, traffic: [] }, 0)
      camera.position.set(Math.sin(s), 4, 8)
      camera.lookAt(0, 0, -16)
      camera.rotateZ(0.2)
      world.updateTiles()
      world.scene.updateMatrixWorld()
      const counts = new Map()
      for (const [i, details] of world.scenery.children.entries()) {
        const k = Math.floor(s / 24) + i - 1
        const piece = world.pieces[district(k * 24)][(k + 4) % 4]
        const index = counts.get(piece) ?? 0
        const expected = details.matrixWorld.clone().premultiply(camera.matrixWorldInverse)
        for (const mesh of piece.meshes) {
          const actual = details.matrix.clone()
          mesh.getMatrixAt(index, actual)
          if (actual.elements.some((n, j) => n !== Math.fround(expected.elements[j])))
            throw new Error('Roadside mesh detached from its details')
        }
        counts.set(piece, index + 1)
        seen++
      }
      for (const piece of world.tileGroups) {
        if (piece.solids.visible !== counts.has(piece)) throw new Error('Inactive scenery appeared')
        if (piece.solids.visible && piece.meshes.some((m) => m.count !== counts.get(piece)))
          throw new Error('Wrong number of visible instances')
      }
    }
    return seen
  })
  assert.equal(checks, 17 * 9)
} finally {
  await browser.close()
  await server.close()
}
