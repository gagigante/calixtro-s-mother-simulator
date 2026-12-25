import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const avif = '/images/rio.avif'
  const png = '/images/rio.png'
  const hashes = {}
  for (const mode of ['picture', 'bitmap', 'noCanvas', 'badAVIF', 'dropped']) {
    const page = await browser.newPage()
    const paths = []
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname
      if (path === avif || path === png) paths.push(path)
    })
    await page.route('**/blank', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="world"></div>' }),
    )
    if (mode === 'badAVIF')
      await page.route('**/rio.avif', (route) =>
        route.fulfill({ contentType: 'image/avif', body: 'bad' }),
      )
    if (mode === 'dropped') await page.route('**/rio.avif', (route) => route.abort('connectionreset'))
    await page.goto(server.resolvedUrls.local[0] + 'blank')
    const result = await page.evaluate(async (mode) => {
      const { Display } = await import('/src/display.ts')
      const { preloadSkyline } = await import('/src/world.ts')
      const renderer = new Display().prepare(1)
      const gl = renderer.getContext()
      if (mode === 'picture') delete window.ImageDecoder
      if (mode === 'noCanvas') OffscreenCanvas.prototype.getContext = () => null
      const sky = preloadSkyline()
      const start = performance.now()
      while (!sky.image) {
        if (performance.now() - start > 10000) throw Error('Skyline did not load')
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
      sky.colorSpace = 'srgb'
      renderer.initTexture(sky)
      // Compare the actual GPU pixels, including orientation and color conversion.
      gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer())
      const texture = renderer.properties.get(sky).__webglTexture
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
      const { width, height } = sky.image
      const rgba = new Uint8Array(4 * width * height)
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba)
      if (gl.getError() !== gl.NO_ERROR || !rgba.some(Boolean)) throw Error('Missing skyline texture')
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', rgba)))
      return { hash, bitmap: sky.image instanceof ImageBitmap, cached: preloadSkyline() === sky }
    }, mode)
    const fallback = mode === 'badAVIF' || mode === 'dropped'
    assert.deepEqual(paths, fallback ? [avif, png] : [avif])
    assert.equal(result.bitmap, mode === 'bitmap' || mode === 'noCanvas')
    assert.ok(result.cached)
    hashes[mode] = result.hash
    assert.deepEqual(result.hash, fallback ? hashes.badAVIF : hashes.picture)
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
