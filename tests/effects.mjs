import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await chromium.launch()
try {
  for (const mode of ['normal', 'unsupported', 'corrupt', 'reset', 'offline']) {
    const page = await browser.newPage()
    const requests = []
    await page.route('**/blank', (r) =>
      r.fulfill({ contentType: 'text/html', body: '<button>Start</button>' }),
    )
    await page.route('**/music/', (r) => r.fulfill({ json: [] }))
    await page.route('**/audio/*', async (route) => {
      const path = new URL(route.request().url()).pathname
      requests.push(path)
      if (mode === 'offline' || (mode === 'reset' && path.endsWith('.ogg')))
        return route.abort('connectionreset')
      if (mode === 'corrupt' && path.endsWith('.ogg'))
        return route.fulfill({ contentType: 'audio/ogg', body: 'bad file' })
      return route.continue()
    })
    await page.goto(server.resolvedUrls.local[0] + 'blank')
    await page.evaluate(async (mode) => {
      if (mode === 'unsupported') HTMLMediaElement.prototype.canPlayType = () => ''
      const { AudioDeck } = await import('/src/audio.ts')
      document.querySelector('button').onclick = () => {
        const deck = new AudioDeck()
        deck.setLevels(false, 75, 75)
        deck.prepareOpening()
        deck.syncWind(4.02, true)
        deck.update({ speed: 100, drifting: true })
        window.effects = deck.effects
      }
    }, mode)
    await page.click('button')
    if (mode === 'offline') {
      await page.waitForFunction(() =>
        Object.values(window.effects).every((e) => e.error && e.src.endsWith('.wav')),
      )
      assert.equal(requests.length, 12)
    } else {
      await page.waitForFunction(() => Object.values(window.effects).every((e) => e.readyState >= 2))
      const data = await page.evaluate(() =>
        Object.entries(window.effects).map(([key, e]) => [
          key,
          new URL(e.currentSrc).pathname,
          e.duration,
          e.loop,
          e.paused,
        ]),
      )
      for (const [name, path, duration, loop, paused] of data) {
        assert.equal(path, '/audio/' + name + (mode === 'normal' ? '.ogg' : '.wav'))
        // Chromium includes 6.5 ms of Opus pre-skip in the media duration.
        const length = { boost: 2.3, engine: 3.3, skid: 2.5, crash: 1.7, click: 0.5, wind: 4.02 }[name]
        assert.ok(Math.abs(duration - length) < 0.01)
        assert.equal(loop, name === 'engine' || name === 'skid')
        assert.equal(paused, !(loop || name === 'wind'))
      }
      assert.equal(requests.length, ['normal', 'unsupported'].includes(mode) ? 6 : 12)
      // Seek across both loop boundaries and wait for playback to wrap.
      await page.evaluate(() => {
        for (const a of [window.effects.engine, window.effects.skid]) a.currentTime = a.duration - 0.1
      })
      await page.waitForFunction(() =>
        [window.effects.engine, window.effects.skid].every(
          (a) => !a.seeking && !a.paused && a.currentTime > 0 && a.currentTime < 1,
        ),
      )
    }
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
