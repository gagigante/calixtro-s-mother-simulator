import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ deviceScaleFactor: 2 })
  await page.route('**/blank', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<div class="home"><svg id="logo"></svg><nav></nav></div>',
    }),
  )
  await page.goto(server.resolvedUrls.local[0] + 'blank')
  // Supply rounded animation timestamps and count draws independently of machine speed.
  const result = await page.evaluate(async () => {
    const { MenuScene } = await import('/src/menu.ts')
    const draws = []
    const menu = new MenuScene({
      prepare: (quality) => ({ render: () => draws.push(quality) }),
    })
    function run(hz, quality = 1) {
      draws.length = 0
      let last = 0
      for (let i = 1; i <= hz; i++) {
        const now = Math.round((i * 10000) / hz) / 10000
        menu.render({ quality }, true, now - last)
        last = now
      }
      return [draws.length, draws.at(-1)]
    }
    const smooth = [60, 90, 120, 144].map((hz) => run(hz))
    menu.render({ quality: 0 }, true) // Start a fresh measurement window on the next quality change.
    const slow = [run(15), run(15)]
    const high = run(15, 2)
    const normal = run(60)
    const still = run(60, 0)
    return { smooth, slow, high, normal, still }
  })
  assert.deepEqual(result.smooth, Array(4).fill([30, 1]))
  assert.deepEqual(result.slow, [
    [15, 1],
    [15, 0],
  ])
  assert.deepEqual(result.high, [15, 2])
  assert.deepEqual(result.normal, [30, 1])
  assert.equal(result.still[0], 0)
  console.log('Menu frame pacing and adaptive background resolution OK')
} finally {
  await browser.close()
  await server.close()
}
