import assert from 'node:assert/strict'
import { stat } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const skyline = '/images/rio.avif'
const bytes = (await stat('public' + skyline)).size
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  for (const fail of [true, false]) {
    const page = await browser.newPage({
      viewport: { width: 640, height: 360 },
    })
    const requests = []
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname
      if (path === skyline || path === '/images/rio.png') requests.push(request)
    })
    await page.route('**/music/**', (route) => route.fulfill({ json: [] }))
    await page.addInitScript((fail) => {
      localStorage.setItem('calix.settings', JSON.stringify({ quality: 0 }))
      window.failWebGL = fail
      const getContext = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        if (window.failWebGL && type.startsWith('webgl')) return null
        return getContext.call(this, type, ...args)
      }
    }, fail)

    async function check(stage, count) {
      await page.waitForLoadState('networkidle')
      const sizes = await Promise.all(requests.map((request) => request.sizes()))
      const transferred = sizes.reduce((sum, size) => sum + size.responseBodySize, 0)
      console.log(stage, requests.length, 'skyline requests,', transferred, 'body bytes')
      assert.equal(requests.length, count)
      assert.equal(transferred, count * bytes)
      assert.deepEqual(errors, [])
    }
    await page.goto(server.resolvedUrls.local[0])
    await page.waitForSelector('body[data-screen=home]')
    assert.equal(await page.locator('body.flat-menu').count(), Number(fail))
    await check(fail ? 'WebGL failed' : 'WebGL ready', fail ? 0 : 1)
    await page.locator('.home nav [data-action=songs]').click()
    if (fail) {
      await page.locator('[data-action=start0]').click()
      await page.getByText(/Ative o WebGL/).waitFor()
      await check('Still unavailable', 0)
      await page.evaluate(() => (window.failWebGL = false))
    }
    await page.locator('[data-action=start0]').click()
    await page.waitForSelector('body[data-screen=race] #count:not(:empty)')
    await check(fail ? 'Recovered' : 'Race', 1)
    await page.keyboard.press('Escape')
    await page.locator('[data-action=retry]').click()
    await page.waitForSelector('body[data-screen=race] #count:not(:empty)')
    await check('Restart', 1)
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
