import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  // Load only the car factories, without starting the game or the opening sequence.
  const url = server.resolvedUrls.local[0]
  await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
  await page.goto(url)
  const thumbnails = await page.evaluate(async () => {
    const { carFactories } = await import('/src/world.ts')
    const T = await import('/@id/three')
    const renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
    renderer.setSize(640, 320)
    const scene = new T.Scene()
    const camera = new T.OrthographicCamera(-2.55, 2.55, 1.275, -1.275, 0.1, 80)
    camera.position.set(8, 3.2, -6.5)
    scene.add(new T.HemisphereLight(0xffffff, 0xadb2c8, 1.85))
    for (const [x, y, z, power] of [
      [3, 5, -4, 2.25],
      [-2, 3, 3, 3],
    ]) {
      const light = new T.DirectionalLight(0xfff8eb, power)
      light.position.set(x, y, z)
      scene.add(light)
    }

    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 160
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    const images = {}
    for (const [id, create] of Object.entries(carFactories)) {
      const car = create()
      const pending = car.prepare()
      if (pending instanceof EventTarget)
        await new Promise((resolve) => pending.addEventListener('settled', resolve, { once: true }))
      if (car.prepare() !== 'ready') throw new Error('Falha ao carregar ' + id)
      car.fx.visible = false
      // The Weekend's open tailgate extends well above the roof.
      const openHatch = id === 'weekend'
      camera.zoom = openHatch ? 0.91 : 1
      camera.lookAt(0, openHatch ? 1.01 : 0.74, 0)
      camera.updateProjectionMatrix()
      scene.add(car.node)
      renderer.render(scene, camera)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(renderer.domElement, 0, 0, canvas.width, canvas.height)
      images[id] = canvas.toDataURL('image/webp', 0.94).split(',')[1]
      scene.remove(car.node)
    }
    return images
  })
  await mkdir('public/images/cars', { recursive: true })
  for (const [id, data] of Object.entries(thumbnails))
    await writeFile('public/images/cars/' + id + '.webp', Buffer.from(data, 'base64'))
} finally {
  await browser.close()
  await server.close()
}
