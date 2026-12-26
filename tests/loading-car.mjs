import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  for (const screen of ['garage', 'race']) {
    const page = await browser.newPage({
      viewport: { width: 640, height: 360 },
      reducedMotion: 'reduce',
    })
    await page.route('**/music/', (route) => route.abort('connectionreset'))
    await page.addInitScript(() => {
      localStorage.setItem('calix.settings', JSON.stringify({ mute: true }))
    })
    const request = Promise.withResolvers()
    await page.route('**/models/renault_fluence.glb', (route) => {
      request.resolve(route)
    })
    await page.goto(server.resolvedUrls.local[0])
    const click = (action) =>
      page
        .locator('[data-action="' + action + '"]')
        .first()
        .click()
    if (screen === 'garage') await click('garage')
    else {
      await click('songs')
      await click('start0')
    }
    const route = await request.promise
    await page.waitForSelector('body.loading-car')
    const scheduled = await page.evaluate(async () => {
      const raf = window.requestAnimationFrame
      let calls = 0
      window.requestAnimationFrame = (cb) => {
        calls++
        return raf(cb)
      }
      for (let i = 0; i < 5; i++) await new Promise(raf)
      window.requestAnimationFrame = raf
      return calls
    })
    assert.equal(scheduled, 0)
    if (screen === 'garage') {
      await route.abort('connectionreset')
      await page.waitForSelector('body:not(.loading-car) [data-action=car] b:text("Fiat Palio de manobras")')
    } else {
      await route.continue()
      await page.waitForFunction(() => document.getElementById('count')?.textContent === '3')
    }
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
