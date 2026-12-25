import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })

try {
  const results = [30, 50, 10, 30, 20, 40, 20].map((score, i) => ({
    score,
    distance: 350,
    date: '0' + (i + 1) + '/01/2026',
  }))
  const best = [results[1], results[5], results[0], results[3], results[4]]
  const large = [null, ...Array(10000).fill(results[2]), ...results]
  for (const records of [best, large]) {
    const page = await browser.newPage({ reducedMotion: 'reduce' })
    await page.route('**/music/**', (r) => r.abort('connectionreset'))
    const saved = JSON.stringify(records)
    await page.addInitScript((data) => {
      localStorage.setItem('calix.records', data)
      localStorage.setItem('calix.settings', JSON.stringify({ mute: true }))
    }, saved)
    await page.goto(server.resolvedUrls.local[0])
    await page.locator('[data-action=mute]').click()
    await page.locator('.home [data-action=records]').click()
    assert.deepEqual(
      await page.locator('.board small').allTextContents(),
      best.map((r) => r.date),
    )
    assert.equal(await page.evaluate(() => localStorage.getItem('calix.records')), saved)
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
