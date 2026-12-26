import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } })
  const files = ['eu-queria-mudar', 'carro-de-malandro', 'estilo-cachorro', 'chevette-com-nitro']
  const requests = []
  await page.route('**/music/', (route) => route.fulfill({ json: files.map((f) => f + '.mp3') }))
  await page.route('**/music/*.mp3', (route) => {
    requests.push(new URL(route.request().url()).pathname)
    return route.fulfill({ path: 'public/audio/engine.wav' })
  })
  await page.addInitScript(() => {
    localStorage.setItem('calix.settings', JSON.stringify({ quality: 0 }))
    const Original = window.Audio
    window.Audio = function (src) {
      if (src) return new Original(src)
      window.player = new Original()
      return window.player
    }
  })
  await page.goto(server.resolvedUrls.local[0])
  const click = (key) =>
    page
      .locator('[data-action="' + key + '"]')
      .first()
      .click()
  const playing = (i) =>
    page.waitForFunction(
      (file) => !player.paused && player.currentTime > 0 && player.currentSrc.endsWith(file),
      files[i] + '.mp3',
    )
  await click('songs')
  await click('start0')
  await playing(0)
  await page.keyboard.press('KeyP')
  await page.waitForSelector('body[data-screen=pause]')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  requests.length = 0

  // Keep the burst and the final assertion in one turn, independent of machine speed.
  const select = (count, resume) =>
    page.evaluate(
      ({ count, resume }) => {
        const key = (code) => document.dispatchEvent(new KeyboardEvent('keydown', { code }))
        const original = player.src
        for (let i = 0; i < count; i++) key('ArrowRight')
        const unchanged = player.paused && player.src === original
        if (resume) key('Escape')
        return { unchanged, src: player.src }
      },
      { count, resume },
    )
  assert.ok((await select(3, false)).unchanged)
  await page.waitForFunction(
    () =>
      player.paused && player.readyState >= 2 && player.currentSrc.endsWith('chevette-com-nitro.mp3'),
  )
  assert.deepEqual(requests, ['/music/chevette-com-nitro.mp3'])

  const resumed = await select(2, true)
  assert.ok(resumed.unchanged)
  assert.ok(resumed.src.endsWith('carro-de-malandro.mp3'))
  await playing(1)
  await page.keyboard.press('KeyM')
  await playing(2)
  assert.ok(!requests.includes('/music/eu-queria-mudar.mp3'))
} finally {
  await browser.close()
  await server.close()
}
