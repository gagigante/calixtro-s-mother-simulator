import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
  await page.route('**/blank', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<div id="world"></div>' }),
  )
  await page.goto(server.resolvedUrls.local[0] + 'blank')
  const result = await page.evaluate(async () => {
    const { Display } = await import('/src/display.ts')
    const { Workshop } = await import('/src/workshop.ts')
    const display = new Display()
    const gl = display.prepare(1).getContext()
    const upload = gl.bufferData
    let bytes = 0
    gl.bufferData = function (target, data, ...args) {
      bytes += data.byteLength ?? data
      return upload.call(this, target, data, ...args)
    }

    // Draw the room on its own, as when waiting for a model on a slow connection.
    const workshop = new Workshop(display)
    let triangles = 0
    workshop.scene.traverse((o) => {
      if (!o.isMesh) return
      const g = o.geometry
      const count = g.index?.count ?? g.attributes.position.count
      triangles += (count / 3) * (o.isInstancedMesh ? o.count : 1)
    })
    const draw = () => workshop.render(undefined, { quality: 1 }, 0)
    draw()
    const first = bytes
    workshop.reset()
    draw()
    return { triangles, first, repeat: bytes - first, error: gl.getError() }
  })
  console.log(result)
  assert.equal(result.error, 0)
  assert.equal(result.triangles, 25_522)
  assert.ok(result.first > 0 && result.first < 2_450_112 / 10)
  assert.equal(result.repeat, 0)
} finally {
  await browser.close()
  await server.close()
}
