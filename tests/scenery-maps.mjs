import { chromium } from 'playwright'
import { createServer } from 'vite'
import assert from 'node:assert/strict'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.route('**/blank', (r) => r.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html>' }))
  await page.goto(server.resolvedUrls.local[0] + 'blank')
  const result = await page.evaluate(async () => {
    const maps = []
    const ctx = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      if (type === '2d' && [256, 170, 180].includes(this.height)) maps.push([this.width, this.height])
      return ctx.call(this, type, ...args)
    }
    const { tile, gantry } = await import('/src/scenery.ts')
    const initial = maps.length
    gantry(0)
    tile(0, 0)
    const first = maps.length
    gantry(1)
    tile(2, 2)
    return { initial, first, final: maps.length }
  })
  assert.deepEqual(result, { initial: 0, first: 10, final: 10 })
} finally {
  await browser.close()
  await server.close()
}
