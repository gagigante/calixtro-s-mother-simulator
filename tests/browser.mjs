import { chromium } from 'playwright'
import { createServer } from 'vite'
import assert from 'node:assert/strict'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const errors = []
const descriptions = {
  'Renault Fluence': 'O CVT sobreaquecido grita igual um câmbio helicoidal',
  'Fiat Palio Fire': 'Pra tirar racha sem passar do limite de velocidade',
  'Fiat Palio Morde Fronha': 'Roda até 60 km sem óleo. Depois disso, o segundo pistão voa',
  'Fiat Argo': 'O colírio no porta-luvas é por conta da “conjuntivite”',
  'Hyundai HB20': 'Carro de loira odonto ou de desenvolvedor calvo',
  'VW Golf Reels': 'Um reel enviado pra cada enquadro',
  'Hyundai Creta': 'Admita: a tia Carla dirige melhor que você',
  'Fiat Palio Weekend': 'Cheiro de Egypt de filtro amarelo até no porta-mala',
}
// Each car has its own line, clear of the name, the button and the credits.
async function checkGarageCar(page, expectedName) {
  const { name, text, fits } = await page.locator('.workshop').evaluate((garage) => {
    const box = (selector) => garage.querySelector(selector).getBoundingClientRect()
    const own = box('.description')
    const apart = (other) =>
      own.top >= other.bottom - 1 ||
      own.bottom <= other.top + 1 ||
      own.left >= other.right ||
      own.right <= other.left
    return {
      name: garage.querySelector('.choice b').textContent,
      text: garage.querySelector('.description').textContent,
      fits:
        own.left >= 0 &&
        own.right <= innerWidth &&
        own.bottom <= innerHeight &&
        own.top >= box('.choice b').bottom - 1 &&
        apart(box('.launch')) &&
        apart(box('.credits')),
    }
  })
  assert.equal(name, expectedName)
  assert.equal(text, descriptions[name])
  assert.ok(fits, 'description layout: ' + name)
}
try {
  // Even a silent click must not force media loading before the first unmute.
  const silent = await browser.newPage({ reducedMotion: 'reduce' })
  await silent.addInitScript(() => {
    localStorage.setItem('calix.settings', JSON.stringify({ mute: true }))
  })
  await silent.route('**/music/', (r) => r.fulfill({ json: [] }))
  const effects = []
  silent.on('request', (r) => {
    if (r.url().includes('/audio/')) effects.push(r.url())
  })
  await silent.goto(server.resolvedUrls.local[0], { waitUntil: 'networkidle' })
  await silent.locator('[data-action=options]').click()
  assert.deepEqual(effects, [])
  const engine = silent.waitForResponse('**/audio/engine.{ogg,wav}')
  await silent.locator('[data-action=mute]').click()
  assert.ok((await engine).ok())
  await silent.close()
  const page = await browser.newPage({
    viewport: { width: 960, height: 540 },
    reducedMotion: 'no-preference',
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  const menuRequests = []
  page.on('request', (r) => {
    if (r.url().endsWith('/music/menu.mp3')) menuRequests.push(r.url())
  })
  // Stand in for R2 and keep the original player when uploads create validation elements.
  await page.route('**/music/', (route) => route.fulfill({ json: ['menu.mp3', 'garagem.mp3'] }))
  await page.route(
    (url) => ['/music/menu.mp3', '/music/garagem.mp3'].includes(url.pathname),
    (route) => route.fulfill({ path: 'public/audio/engine.wav' }),
  )
  await page.addInitScript(() => {
    const Native = window.Audio
    window.Audio = function (src) {
      if (src) {
        const effect = new Native(src)
        if (src.startsWith('/audio/wind.')) window.wind = effect
        return effect
      }
      const audio = new Native()
      window.theme ??= audio
      return audio
    }
  })
  const themePlaying = () => page.evaluate(() => !window.theme.paused)
  const waitForTheme = (file) =>
    page.waitForFunction((name) => {
      const player = window.theme
      return (
        !player.paused &&
        player.currentTime > 0 &&
        new URL(player.currentSrc).pathname.endsWith('/' + name)
      )
    }, file)
  // Workers Assets can return the entire Ogg with HTTP 200 even for a range request.
  // Click after metadata arrives, when Chromium can report an infinite duration.
  await page.route('**/audio/wind.ogg', (r) =>
    r.fulfill({ path: 'public/audio/wind.ogg', contentType: 'audio/ogg' }),
  )
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.wind?.readyState >= 1)
  await page.locator('#start').click()
  await page.waitForSelector('body:not(.opening) #ui:not([inert]) .home nav')
  assert.deepEqual(errors, [])
  await page.unroute('**/audio/wind.ogg')
  menuRequests.length = 0

  const skyline = page.waitForResponse('**/images/rio.avif')
  await page.goto(server.resolvedUrls.local[0])
  assert.equal((await skyline).status(), 200)
  const press = (k) => page.keyboard.press(k)
  const click = (action) =>
    page
      .locator('[data-action="' + action + '"]')
      .first()
      .click()
  const screen = (name) => page.waitForSelector('body[data-screen=' + name + ']')
  const opening = page.locator('body.opening[data-screen=home]')
  await opening.waitFor()
  assert.equal(await page.locator('#ui').evaluate((el) => el.inert), true)
  await page.locator('#start').waitFor()
  assert.equal(await page.evaluate(() => window.wind.paused), true)
  // The sound gate keeps the first frame, but viewport changes still need a draw.
  const gateDraws = await page.evaluate(async () => {
    await document.fonts.ready
    const gl = document.querySelector('#world canvas').getContext('webgl2')
    const clear = gl.clear
    let clears = 0
    gl.clear = (mask) => {
      clears++
      clear.call(gl, mask)
    }
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const idle = clears
    window.dispatchEvent(new Event('resize'))
    delete gl.clear
    return { idle, resized: clears > idle }
  })
  assert.deepEqual(gateDraws, { idle: 0, resized: true })
  assert.deepEqual(menuRequests, [])
  await press('Enter')
  assert.equal(await themePlaying(), false)
  await page.waitForFunction(() => !window.wind.paused && window.wind.currentTime > 0)
  assert.equal(await page.evaluate(() => window.wind.volume), 0.75)
  // The theme starts during the last 800 ms of the flight, before controls unlock.
  await page.waitForFunction(() => !window.theme.paused && document.getElementById('ui').inert)
  await opening.waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => window.wind.paused), true)
  await waitForTheme('menu.mp3')
  assert.equal(menuRequests.length, 1)
  const settings = () => page.evaluate(() => JSON.parse(localStorage.getItem('calix.settings')))
  assert.equal((await settings()).car, 'fluence')
  const title = page.locator('.home nav')
  const projection = () => title.evaluate((el) => el.style.transform)
  const checkGarageTitle = async (label) => {
    assert.equal(await label.textContent(), "Garagem (Valdecyr's custom)")
    assert.ok(
      await label.locator('.garage-name').evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return (
          rect.left >= 0 &&
          rect.right <= innerWidth &&
          parseFloat(getComputedStyle(el).fontSize) <
            parseFloat(getComputedStyle(el.parentElement).fontSize)
        )
      }),
    )
  }
  const checkTitle = async () => {
    await checkGarageTitle(title.locator('[data-action=garage]'))
    assert.equal(await page.locator('#ui').evaluate((el) => el.inert), false)
    assert.equal(await page.locator('#world canvas').count(), 1)
    assert.match(await projection(), /^matrix3d\(/)
    assert.deepEqual(
      await title.locator('button').evaluateAll((rows) =>
        rows.map((row) => {
          const box = row.getBoundingClientRect()
          const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
          return hit?.closest('button')?.dataset.action
        }),
      ),
      ['songs', 'garage', 'records', 'options'],
    )
  }
  await checkTitle()
  await press('ArrowUp')
  assert.equal(await title.locator('.active').getAttribute('data-action'), 'options')
  await press('Enter')
  await screen('options')
  // Holding right raises music from 75% to 100% in five steps, then stops writing.
  const louder = page.locator('[data-action="music+"]')
  await louder.focus()
  const writes = await page.evaluate(() => {
    const set = Storage.prototype.setItem
    let saves = 0
    Storage.prototype.setItem = function (key, value) {
      if (key === 'calix.settings') saves++
      set.call(this, key, value)
    }
    for (let i = 0; i < 12; i++)
      document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', repeat: i > 0 }))
    Storage.prototype.setItem = set
    return saves
  })
  assert.equal(writes, 5)
  assert.ok(await louder.evaluate((el) => el === document.activeElement))
  assert.equal(await page.locator('[data-action=music] b').textContent(), '100%')
  assert.equal(await page.evaluate(() => window.theme.volume), 1)
  assert.equal((await settings()).music, 100)
  await click('quality-')
  await press('Escape')
  await screen('home')
  // Adjusting preferences before the first race must not write an empty scoreboard.
  assert.equal(await page.evaluate(() => localStorage.getItem('calix.records')), null)
  // A save with an unknown car should fall back without resetting other preferences.
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('calix.settings'))
    localStorage.setItem('calix.settings', JSON.stringify({ ...saved, car: 'unknown' }))
  })
  await page.reload()
  await screen('home')
  const migrated = await settings()
  assert.equal(migrated.car, 'fluence')
  assert.equal(migrated.quality, 0)
  assert.equal(await page.evaluate(() => 'wind' in window), false)
  const still = await projection()
  const checkIdle = async () => {
    const scheduled = await page.evaluate(async () => {
      const raf = window.requestAnimationFrame
      let requests = 0
      window.requestAnimationFrame = (draw) => {
        requests++
        return raf(draw)
      }
      await new Promise((done) => raf(() => raf(() => raf(done))))
      window.requestAnimationFrame = raf
      return requests
    })
    assert.equal(scheduled, 0)
  }
  await checkIdle()
  assert.equal(await projection(), still)
  await click('next')
  assert.equal(await page.locator('.radio strong').textContent(), 'Carro de malandro')
  await click('options')
  await click('files')
  for (const [i, track] of [
    [1, 'Carro de malandro'],
    [2, 'Estilo cachorro'],
    [4, 'Menu principal'],
    [5, 'Garagem'],
  ]) {
    const chooser = page.waitForEvent('filechooser')
    await click('file' + i)
    await (await chooser).setFiles('public/audio/engine.wav')
    // Hosted tracks already say "Trocar" before the upload finishes.
    await page
      .locator('#notice.show')
      .getByText(track + ' • Arquivo carregado')
      .waitFor()
  }
  await press('Escape')
  await screen('options')
  await click('help')
  await click('back')
  await press('Escape')
  await screen('home')
  const menuUpload = await page.evaluate(() => window.theme.src)
  assert.match(menuUpload, /^blob:/)
  const credits = page.locator('.workshop .credits')
  const modelResponse = (model) => page.waitForResponse('**/models/' + model + '.glb')
  const waitForArrival = async (name) => {
    // The name changes synchronously. Loading and animation start in the next game frame.
    await page.evaluate(() => new Promise(requestAnimationFrame))
    await page.waitForSelector('body[data-screen=garage]:not(.loading-car):not(.switching) .workshop')
    await checkGarageCar(page, name)
  }
  const fluence = modelResponse('renault_fluence')
  await click('garage')
  assert.ok((await fluence).ok())
  await waitForArrival('Renault Fluence')
  await checkIdle()
  const garageUpload = await page.evaluate(() => window.theme.src)
  assert.match(garageUpload, /^blob:/)
  assert.notEqual(garageUpload, menuUpload)
  assert.ok(await themePlaying())
  await checkGarageTitle(page.locator('.workshop h1'))
  assert.equal(await credits.getAttribute('href'), '/models/renault_fluence.txt')
  let palioRequests = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/models/palio.glb')) palioRequests++
  })
  await press('ArrowRight')
  await waitForArrival('Fiat Palio Fire')
  await press('ArrowRight')
  await waitForArrival('Fiat Palio Morde Fronha')
  assert.equal(palioRequests, 1)
  await press('Escape')
  await screen('home')
  assert.equal(await page.evaluate(() => window.theme.src), menuUpload)
  await press('ArrowUp')
  await press('Enter')
  await screen('songs')
  assert.equal(await page.locator('[data-action^=start]').count(), 4)
  await press('Enter')
  await screen('race')
  assert.equal(await page.locator('.controls [aria-label] svg').count(), 4)
  await press('Escape')
  await screen('pause')
  await click('song+')
  assert.equal(await page.locator('[data-action=song] b').textContent(), 'Estilo cachorro')
  await click('song-')
  await click('options')
  await click('camera+')
  await press('Escape')
  await screen('pause')
  await checkIdle()
  await click('resume')
  await screen('race')
  // Switch tracks during the countdown, before a slow frame can take us into the crash.
  await page.locator('#track').getByText('Carro de malandro').waitFor()
  await press('KeyM')
  await page.locator('#track').getByText('Estilo cachorro').waitFor()
  assert.equal(await page.locator('#track svg').count(), 1)
  await screen('over')
  await checkIdle()
  await click('retry')
  const waitForDrive = () =>
    page.waitForFunction(() => parseInt(document.getElementById('dist')?.textContent) > 1)
  await waitForDrive()
  await page.keyboard.down('Space')
  await page.keyboard.down('ArrowLeft')
  await page.locator('#cue').getByText('Drift').waitFor()
  await page.keyboard.up('ArrowLeft')
  await page.keyboard.up('Space')
  await page.keyboard.down('Shift')
  await page.waitForSelector('#hud.boost')
  await page.keyboard.up('Shift')
  await page.keyboard.down('ArrowDown')
  await page.waitForFunction(() => parseInt(document.getElementById('speed')?.textContent) < 95)
  await page.keyboard.up('ArrowDown')
  await press('Escape')
  await click('home')
  await page.reload()
  await screen('home')
  const prefs = await settings()
  assert.deepEqual([prefs.camera, prefs.song], [1, 2])
  assert.equal(prefs.car, 'palioMordeFronha')
  await click('records')
  assert.equal(await page.locator('.board div').count(), 1)
  await press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(
    (last) => document.querySelector('.home nav').style.transform !== last,
    still,
  )
  await checkTitle()
  palioRequests = 0
  const savedPalio = modelResponse('palio')
  await click('garage')
  assert.ok((await savedPalio).ok())
  await waitForArrival('Fiat Palio Morde Fronha')
  await waitForTheme('garagem.mp3')
  const palioBody = { x: 80, y: 385, width: 190, height: 64 }
  const whitePalio = await page.screenshot({ clip: palioBody })
  await click('car-')
  await waitForArrival('Fiat Palio Fire')
  assert.notDeepEqual(await page.screenshot({ clip: palioBody }), whitePalio)
  assert.equal(palioRequests, 1)
  await click('car+')
  await waitForArrival('Fiat Palio Morde Fronha')
  for (const [name, model] of [
    ['Fiat Argo', 'fiat_argo'],
    ['Hyundai HB20', 'hyundai_hb20'],
    ['VW Golf Reels', 'vw_golf'],
    ['Hyundai Creta', 'hyundai_creta'],
    ['Fiat Palio Weekend', 'palio_weekend'],
  ]) {
    const response = modelResponse(model)
    await click('car+')
    assert.ok((await response).ok(), model)
    await waitForArrival(name)
    assert.equal(await credits.getAttribute('href'), '/models/' + model + '.txt')
  }

  // Enter a race with the saved model before the garage has loaded it.
  await page.reload()
  await screen('home')
  await click('songs')
  const startModel = modelResponse('palio_weekend')
  await click('start0')
  assert.ok((await startModel).ok())
  await waitForDrive()
  assert.equal((await settings()).car, 'weekend')
  const dir = page.locator('[data-key=ArrowRight]')
  await dir.hover()
  await page.mouse.down()
  assert.ok((await dir.getAttribute('class')).includes('held'))
  await page.mouse.up()
  await click('pause')
  await screen('pause')
  await click('home')

  // A pending model must not blank the parked car.
  await page.setViewportSize({ width: 960, height: 540 })
  await page.waitForFunction(() => document.querySelector('#world canvas').clientWidth === innerWidth)
  await click('garage')
  await waitForArrival('Fiat Palio Weekend')
  const carArea = { x: 210, y: 155, width: 540, height: 235 }
  const parked = await page.screenshot({ clip: carArea })
  const pending = Promise.withResolvers()
  await page.route(
    '**/models/renault_fluence.glb',
    async (route) => {
      await pending.promise
      await route.continue()
    },
    { times: 1 },
  )
  await press('ArrowRight')
  await page.waitForSelector('body.loading-car #world canvas')
  assert.deepEqual(await page.screenshot({ clip: carArea }), parked)
  pending.resolve()
  await page.waitForSelector('body.switching')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('ArrowRight')
  await waitForArrival('Fiat Argo')
  assert.equal((await settings()).car, 'argo')

  // Losing focus on re-render used to reverse the second Enter (PR #8).
  const previousCar = page.locator('[data-action="car-"]')
  await previousCar.focus()
  await press('Enter')
  await waitForArrival('Fiat Palio Morde Fronha')
  assert.ok(await previousCar.evaluate((button) => button === document.activeElement))
  await press('Enter')
  await waitForArrival('Fiat Palio Fire')
  assert.ok(await credits.isHidden())
  await click('songs')
  await screen('songs')
  await waitForTheme('menu.mp3')
  // One byte per road texel, with mipmaps for the distant markings.
  const grain = await page.evaluate(async () => {
    const { road } = await import('/src/scenery.ts')
    const texture = road().strip.material.uniforms.grain.value
    const { data, width, height } = texture.image
    return { bytes: data.byteLength, texels: width * height, mipmaps: texture.generateMipmaps }
  })
  assert.equal(grain.bytes, grain.texels)
  assert.equal(grain.mipmaps, true)
  await page.close()
  // An undecodable AVIF should recover both the race sky and the no-WebGL cover.
  const flat = await browser.newPage({ reducedMotion: 'reduce' })
  await flat.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type === 'webgl2' && !window.recovered ? null : get.call(this, type, ...args)
    }
  })
  await flat.route('**/images/*.avif', (r) => r.fulfill({ contentType: 'image/avif', body: 'bad' }))
  await flat.goto(server.resolvedUrls.local[0])
  await flat.waitForFunction(() => document.querySelector('.flat-menu #world img')?.naturalWidth > 0)
  assert.match(await flat.locator('#world img').evaluate((img) => img.currentSrc), /capa\.png$/)
  await flat.evaluate(() => (window.recovered = true))
  const fallback = flat.waitForResponse('**/images/rio.png')
  await flat.locator('.home nav [data-action=songs]').click()
  await flat.locator('[data-action=start0]').click()
  assert.equal((await fallback).status(), 200)
  await flat.waitForSelector('body[data-screen=race] #count:not(:empty)')
  await flat.close()

  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    reducedMotion: 'no-preference',
  })
  phone.on('pageerror', (error) => errors.push(error.message))
  await phone.goto(server.resolvedUrls.local[0])
  // The road and curb share their random sequence with the rest of the city.
  await phone.evaluate(async () => {
    const { addGrain } = await import('/src/city.ts')
    let seed = 103
    for (const power of [26, 19]) {
      const expected = Uint8ClampedArray.from({ length: 256 * 256 * 4 }, (_, i) => i & 255)
      const pixels = expected.slice()
      const next = addGrain(pixels, power, seed)
      for (let i = 0; i < expected.length; i += 4) {
        seed = (seed * 16807) % 2147483647
        const offset = power * (seed / 2147483647 - 0.5)
        for (let k = 0; k < 3; k++) expected[i + k] += offset
      }
      if (seed !== next || pixels.some((value, i) => value !== expected[i]))
        throw new Error('City grain or random sequence changed at power ' + power)
    }
  })
  await phone.locator('#start').tap()
  await phone.waitForSelector('body[data-screen=home]:not(.opening)')
  // These buttons follow the camera, so tap at their current positions.
  await phone.locator('.home [data-action=records]').tap({ force: true })
  await phone.waitForSelector('body[data-screen=records]')
  await phone.locator('[data-action=back]').tap()
  await phone.locator('.home [data-action=options]').tap({ force: true })
  await phone.locator('[data-action="reduced+"]').tap()
  const windRequests = []
  phone.on('request', (r) => {
    if (r.url().includes('/audio/wind.')) windRequests.push(r.url())
  })
  await phone.reload()
  await phone.waitForSelector('body.still[data-screen=home]')
  assert.equal(await phone.locator('#ui').evaluate((el) => el.inert), false)
  await phone.locator('.home [data-action=garage]').tap()
  const phoneWeekend = phone.waitForResponse('**/models/palio_weekend.glb')
  await phone.locator('[data-action="car-"]').tap()
  assert.ok((await phoneWeekend).ok())
  await phone.waitForSelector('body[data-screen=garage]:not(.loading-car)')
  assert.equal(await phone.locator('body.switching').count(), 0)
  await checkGarageCar(phone, 'Fiat Palio Weekend')
  // Identical traffic still needs distinct poses, even beyond the cache limit.
  const reuse = await phone.evaluate(async () => {
    const { World } = await import('/src/world.ts')
    const world = new World(null, null)
    const traffic = Array.from({ length: 7 }, (_, id) => ({ id, color: 0, model: 0, s: 20 * id, x: 0 }))
    world.track({ s: 0, traffic }, 0)
    const first = [...world.traffic.values()]
    const chunks = [...world.scenery.children]
    world.track({ s: 24, traffic: [] }, 0)
    const shifted = chunks.slice(1).every((o, i) => world.scenery.children[i] === o)
    world.reset()
    world.track({ s: 0, traffic }, 0)
    const cars = [...world.traffic.values()]
    return {
      shifted,
      tiles: world.scenery.children.length,
      distinct: new Set(cars).size,
      reused: cars.filter((car) => first.includes(car)).length,
      positions: cars.map((car) => car.position.z),
    }
  })
  assert.deepEqual(reuse, {
    shifted: true,
    tiles: 17,
    distinct: 7,
    reused: 5,
    positions: [0, -20, -40, -60, -80, -100, -120],
  })
  await phone.locator('[data-action="car+"]').tap()
  await phone.evaluate(() => new Promise(requestAnimationFrame))
  await phone.waitForSelector('body[data-screen=garage]:not(.loading-car)')
  await checkGarageCar(phone, 'Renault Fluence')
  // Hold left past the cached Weekend and the Creta, then release on the Golf.
  const downloads = []
  phone.on('request', (r) => {
    if (r.url().endsWith('.glb')) downloads.push(new URL(r.url()).pathname)
  })
  await phone.keyboard.down('ArrowLeft')
  await phone.keyboard.down('ArrowLeft')
  await phone.evaluate(() => new Promise(requestAnimationFrame))
  await phone.keyboard.down('ArrowLeft')
  await phone.keyboard.up('ArrowLeft')
  await phone.evaluate(() => new Promise(requestAnimationFrame))
  await phone.waitForSelector('body[data-screen=garage]:not(.loading-car)')
  await checkGarageCar(phone, 'VW Golf Reels')
  assert.deepEqual(downloads, ['/models/vw_golf.glb'])
  assert.equal(await phone.locator('body.switching').count(), 0)
  assert.deepEqual(windRequests, [])
  // Compare each traffic variant with the standalone geometry used by the opening.
  const traffic = await phone.evaluate(async () => {
    const { trafficPaints, trafficTemplates, vehicle } = await import('/src/models.ts')
    const meshes = (car) => {
      const list = []
      car.traverse((o) => {
        if (o.isMesh) list.push(o)
      })
      return list
    }
    const geometries = new Set()
    const templates = trafficTemplates(null)
    let originalBytes = 0
    const bytes = (g) => Object.values(g.attributes).reduce((sum, a) => sum + a.array.byteLength, 0)
    for (const [i, car] of templates.entries()) {
      const actual = meshes(car)
      const expected = meshes(vehicle(null, i % 3, trafficPaints[Math.floor(i / 3)]))
      if (actual.length !== expected.length) throw new Error('Missing traffic mesh ' + i)
      expected.forEach(({ geometry, material }, j) => {
        originalBytes += bytes(geometry)
        geometries.add(actual[j].geometry)
        if (!material.color.equals(actual[j].material.color)) throw new Error('Wrong paint ' + i)
        for (const [name, attr] of Object.entries(geometry.attributes)) {
          const array = actual[j].geometry.attributes[name].array
          if (array.length !== attr.array.length || !attr.array.every((v, k) => v === array[k]))
            throw new Error('Wrong traffic geometry ' + [i, j, name])
        }
      })
    }
    const bytesUsed = [...geometries].reduce((sum, g) => sum + bytes(g), 0)
    return { count: templates.length, bytesUsed, originalBytes }
  })
  assert.equal(traffic.count, 21)
  assert.ok(traffic.bytesUsed * 10 <= traffic.originalBytes)
  // Selecting one car must not build the other cars or rebuild it when revisited.
  const playerCache = await phone.evaluate(async () => {
    const { Players } = await import('/src/world.ts')
    const players = new Players()
    const initial = players.cache.size
    const first = players.get('fluence')
    const selected = [...players.cache.keys()]
    const other = players.get('palio')
    return { initial, selected, distinct: first !== other, reused: first === players.get('fluence') }
  })
  assert.deepEqual(playerCache, { initial: 0, selected: ['fluence'], distinct: true, reused: true })
  await phone.close()
  // A saved mute should still list hosted tracks without downloading them.
  const quiet = await browser.newPage({ reducedMotion: 'reduce' })
  await quiet.addInitScript(() => {
    localStorage.setItem('calix.settings', JSON.stringify({ mute: true }))
  })
  const tracks = []
  await quiet.route('**/music/', (r) => r.fulfill({ json: ['menu.mp3'] }))
  await quiet.route('**/music/menu.mp3', (r) => {
    tracks.push(r.request().url())
    return r.fulfill({ path: 'public/audio/engine.wav' })
  })
  await quiet.goto(server.resolvedUrls.local[0], { waitUntil: 'networkidle' })
  await quiet.locator('[data-action=options]').click()
  await quiet.locator('[data-action=files]').click()
  await quiet.locator('[data-action=file4]').getByText('Trocar').waitFor()
  assert.equal(tracks.length, 0)
  const firstTrack = quiet.waitForResponse('**/music/menu.mp3')
  await quiet.locator('[data-action=mute]').click()
  assert.equal((await firstTrack).status(), 200)
  await quiet.close()
  assert.deepEqual(errors, [])
  console.log(
    'Menu, local audio files, garage, race, pause, collision, restart, persistence and mobile controls OK',
  )
} finally {
  await browser.close()
  await server.close()
}
