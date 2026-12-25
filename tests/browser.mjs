import { chromium } from 'playwright'
import { createServer } from 'vite'
import assert from 'node:assert/strict'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const errors = []
try {
  const page = await browser.newPage({
    viewport: { width: 960, height: 540 },
    reducedMotion: 'no-preference',
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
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
        if (src === '/audio/wind.wav') window.wind = effect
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
  const skyline = page.waitForResponse('**/images/rio.avif')
  await page.goto(server.resolvedUrls.local[0])
  assert.equal((await skyline).status(), 200)
  const press = (k) => page.keyboard.press(k)
  const click = async (a) => {
    const target = page.locator('[data-action="' + a + '"]').first()
    // Home buttons move with the camera, so click at their current position.
    const moving = await target.evaluate((el) => !!el.closest('.home nav'))
    await target.click({ force: moving })
  }
  const screen = (name) => page.waitForSelector('body[data-screen=' + name + ']', { timeout: 15000 })
  const opening = page.locator('body.opening[data-screen=home]')
  const start = page.locator('#start')
  const menuReady = async () => {
    // Chromium may keep the permission to play after a reload, and then the opening starts by itself.
    await page.waitForSelector('body.gate, body[data-screen=home]:not(.opening)', { timeout: 15000 })
    if (await start.isVisible()) await start.click()
    await page.waitForSelector('body[data-screen=home]:not(.opening)', { timeout: 15000 })
  }
  await opening.waitFor({ timeout: 5000 })
  assert.equal(await page.locator('#skip-intro').count(), 0)
  assert.equal(await page.locator('#ui').evaluate((el) => el.inert), true)
  await start.waitFor({ timeout: 5000 })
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
  await press('Enter')
  assert.equal(await start.isVisible(), false)
  await press('Enter')
  assert.equal(await opening.count(), 1)
  await page.mouse.click(480, 270)
  assert.equal(await opening.count(), 1)
  assert.equal(await themePlaying(), false)
  await page.waitForFunction(() => !window.wind.paused && window.wind.currentTime > 0)
  assert.equal(await page.evaluate(() => window.wind.volume), 0.75)
  // The theme starts during the last 800 ms of the flight, before controls unlock.
  await page.waitForFunction(() => !window.theme.paused && document.getElementById('ui').inert)
  await menuReady()
  assert.equal(await page.evaluate(() => window.wind.paused), true)
  await waitForTheme('menu.mp3')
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
  await click('quality-')
  await press('Escape')
  await screen('home')
  assert.equal((await settings()).quality, 0)
  // Adjusting preferences before the first race must not write an empty scoreboard.
  assert.equal(await page.evaluate(() => localStorage.getItem('calix.records')), null)
  await page.reload()
  await screen('home')
  assert.equal(await page.evaluate(() => 'wind' in window), false)
  await checkTitle()
  const still = await projection()
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))),
      ),
  )
  assert.equal(await projection(), still)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(
    (last) => document.querySelector('.home nav').style.transform !== last,
    still,
  )
  await checkTitle()
  await page.setViewportSize({ width: 960, height: 540 })
  // Legacy saves retain their other preferences and discard obsolete vehicle styles.
  const previous = {
    car: 'gt34',
    quality: 2,
    styles: { gt34: { paint: 5, neon: 3, wing: false }, palio: { paint: 1, neon: 1, wing: true } },
  }
  await page.evaluate((value) => localStorage.setItem('calix.settings', JSON.stringify(value)), previous)
  await page.reload()
  await menuReady()
  await checkTitle()
  assert.equal(await title.locator('.active').getAttribute('data-action'), 'songs')
  const migrated = await settings()
  assert.equal(migrated.car, 'fluence')
  assert.equal(migrated.quality, 2)
  assert.equal('styles' in migrated, false)
  // Simulate a save made before a second car was available.
  await page.evaluate(() =>
    localStorage.setItem('calix.settings', JSON.stringify({ paint: 0, neon: 2, wing: true })),
  )
  await page.reload()
  await menuReady()
  await click('next')
  await click('options')
  await click('files')
  await page.locator('[data-action=file5]').getByText('Garagem').waitFor()
  for (const i of [1, 2, 4, 5]) {
    const chooser = page.waitForEvent('filechooser')
    await click('file' + i)
    await (await chooser).setFiles('public/audio/engine.wav')
    await page
      .locator('[data-action="file' + i + '"] b')
      .getByText('Trocar')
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
  const settled = 'body[data-screen=garage]:not(.loading-car):not(.switching) .workshop'
  const waitForArrival = async () => {
    // The new name appears before the next frame starts loading the model.
    await page.waitForSelector('body.switching')
    await page.waitForSelector(settled)
  }
  const garageCar = page.locator('.workshop [data-action=car] b')
  const credits = page.locator('.workshop .credits')
  const fluence = page.waitForResponse((r) => r.url().endsWith('/models/renault_fluence.glb'))
  await click('garage')
  assert.equal((await fluence).status(), 200)
  await waitForArrival()
  const garageUpload = await page.evaluate(() => window.theme.src)
  assert.match(garageUpload, /^blob:/)
  assert.notEqual(garageUpload, menuUpload)
  assert.ok(await themePlaying())
  await checkGarageTitle(page.locator('.workshop h1'))
  assert.equal(await page.locator('.workshop header small').count(), 0)
  assert.equal(await credits.getAttribute('href'), '/models/renault_fluence.txt')
  assert.equal(await garageCar.textContent(), 'Renault Fluence')
  assert.deepEqual(
    await page
      .locator('.workshop .choice')
      .evaluateAll((choices) => choices.map((choice) => choice.dataset.action)),
    ['car'],
  )
  const legacySettings = await settings()
  for (const key of ['paint', 'neon', 'wing']) assert.equal(key in legacySettings, false)
  const model = page.waitForResponse((r) => r.url().endsWith('/models/palio.glb'))
  await click('car+')
  assert.equal((await model).status(), 200)
  await waitForArrival()
  assert.equal(await garageCar.textContent(), 'Fiat Palio Fire')
  await click('car-')
  await page.waitForSelector('body.switching')
  assert.equal(await garageCar.textContent(), 'Renault Fluence')
  await press('ArrowRight')
  assert.equal(await garageCar.textContent(), 'Fiat Palio Fire')
  await press('ArrowRight')
  await waitForArrival()
  assert.equal(await garageCar.textContent(), 'Fiat Palio Morde Fronha')
  await press('Escape')
  await screen('home')
  assert.equal(await page.evaluate(() => window.theme.src), menuUpload)
  assert.equal(await page.locator('body.switching').count(), 0)
  await checkTitle()
  await press('ArrowUp')
  await press('Enter')
  await screen('songs')
  assert.equal(await page.locator('[data-action^=start]').count(), 4)
  await press('Enter')
  await screen('race')
  await press('Escape')
  await screen('pause')
  await click('options')
  await click('camera+')
  await press('Escape')
  await screen('pause')
  await click('resume')
  await screen('race')
  await page.waitForFunction(() => document.getElementById('dist')?.textContent !== '0 m')
  await press('KeyM')
  await page.locator('#track').getByText('Estilo cachorro').waitFor({ timeout: 4000 })
  await screen('over')
  await click('retry')
  await screen('race')
  await page.waitForFunction(() => parseInt(document.getElementById('dist').textContent) > 1)
  await page.keyboard.down('ArrowLeft')
  await page.waitForTimeout(410)
  await page.keyboard.up('ArrowLeft')
  await page.keyboard.down('Shift')
  await page.waitForSelector('#hud.boost')
  await page.keyboard.up('Shift')
  await press('Escape')
  await click('home')
  await page.reload()
  await menuReady()
  const prefs = await settings()
  assert.deepEqual([prefs.camera, prefs.song], [1, 2])
  assert.equal(prefs.car, 'palioMordeFronha')
  await click('records')
  assert.equal(await page.locator('.board div').count(), 1)
  await press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => new Promise(requestAnimationFrame))
  await checkTitle()
  const savedPalio = page.waitForResponse((r) => r.url().endsWith('/models/palio.glb'))
  await click('garage')
  assert.equal((await savedPalio).status(), 200)
  await waitForArrival()
  await waitForTheme('garagem.mp3')
  assert.equal(await garageCar.textContent(), 'Fiat Palio Morde Fronha')
  const palioBody = { x: 80, y: 385, width: 190, height: 64 }
  const whitePalio = await page.screenshot({ clip: palioBody })
  await click('car-')
  await waitForArrival()
  assert.equal(await garageCar.textContent(), 'Fiat Palio Fire')
  assert.notDeepEqual(await page.screenshot({ clip: palioBody }), whitePalio)
  await click('car+')
  await waitForArrival()
  assert.equal(await garageCar.textContent(), 'Fiat Palio Morde Fronha')
  const argo = page.waitForResponse((r) => r.url().endsWith('/models/fiat_argo.glb'))
  await click('car+')
  assert.equal((await argo).status(), 200)
  await waitForArrival()
  assert.equal(await garageCar.textContent(), 'Fiat Argo')
  assert.equal(await credits.getAttribute('href'), '/models/fiat_argo.txt')
  const hb20 = page.waitForResponse((r) => r.url().endsWith('/models/hyundai_hb20.glb'))
  await click('car+')
  assert.equal((await hb20).status(), 200)
  await waitForArrival()
  assert.equal(await garageCar.textContent(), 'Hyundai HB20')
  assert.equal(await credits.getAttribute('href'), '/models/hyundai_hb20.txt')
  const golf = page.waitForResponse((r) => r.url().endsWith('/models/vw_golf.glb'))
  await click('car+')
  assert.equal((await golf).status(), 200)
  await waitForArrival()
  assert.equal(await garageCar.textContent(), 'VW Golf Reels')
  assert.equal(await credits.getAttribute('href'), '/models/vw_golf.txt')
  const creta = page.waitForResponse((r) => r.url().endsWith('/models/hyundai_creta.glb'))
  await click('car+')
  assert.equal((await creta).status(), 200)
  await waitForArrival()
  assert.equal(await garageCar.textContent(), 'Hyundai Creta')
  assert.equal(await credits.getAttribute('href'), '/models/hyundai_creta.txt')
  const weekend = page.waitForResponse((r) => r.url().endsWith('/models/palio_weekend.glb'))
  await click('car+')
  assert.equal((await weekend).status(), 200)
  await waitForArrival()
  assert.equal(await garageCar.textContent(), 'Fiat Palio Weekend')
  assert.equal(await credits.getAttribute('href'), '/models/palio_weekend.txt')
  await click('car+')
  await waitForArrival()
  assert.equal(await garageCar.textContent(), 'Renault Fluence')
  await press('ArrowLeft')
  assert.equal(await garageCar.textContent(), 'Fiat Palio Weekend')
  await press('ArrowLeft')
  assert.equal(await garageCar.textContent(), 'Hyundai Creta')
  await press('ArrowLeft')
  assert.equal(await garageCar.textContent(), 'VW Golf Reels')
  await press('ArrowLeft')
  assert.equal(await garageCar.textContent(), 'Hyundai HB20')
  await press('ArrowLeft')
  assert.equal(await garageCar.textContent(), 'Fiat Argo')
  await page.reload()
  await menuReady()
  await checkTitle()
  const updated = await settings()
  assert.equal(updated.car, 'argo')
  await click('songs')
  await click('start0')
  await screen('race')
  await page.waitForSelector('body:not(.loading-car)')
  // Locate the controls during the countdown so the car can turn before the first obstacle.
  const dir = page.locator('[data-key=ArrowRight]')
  const pos = await dir.boundingBox()
  const pause = await page.locator('[data-action=pause]').boundingBox()
  await page.mouse.move(pos.x + 10, pos.y + 10)
  await page.waitForFunction(() => parseInt(document.getElementById('dist').textContent) > 1)
  assert.equal((await settings()).car, 'argo')
  await page.mouse.down()
  assert.ok((await dir.getAttribute('class')).includes('held'))
  await page.mouse.up()
  await page.keyboard.down('Shift')
  await page.waitForSelector('#hud.boost')
  await page.keyboard.up('Shift')
  await page.mouse.click(pause.x + pause.width / 2, pause.y + pause.height / 2)
  await screen('pause')
  await click('home')
  await click('garage')
  await waitForArrival()
  // Load the saved model directly into a race after a fresh page load.
  for (const [id, name, file] of [
    ['hb20', 'Hyundai HB20', 'hyundai_hb20.glb'],
    ['golf', 'VW Golf Reels', 'vw_golf.glb'],
    ['creta', 'Hyundai Creta', 'hyundai_creta.glb'],
    ['weekend', 'Fiat Palio Weekend', 'palio_weekend.glb'],
  ]) {
    await click('car+')
    await waitForArrival()
    assert.equal(await garageCar.textContent(), name)
    await page.reload()
    await menuReady()
    await checkTitle()
    assert.equal((await settings()).car, id)
    await click('songs')
    const startModel = page.waitForResponse((r) => r.url().endsWith('/models/' + file))
    await click('start0')
    assert.equal((await startModel).status(), 200)
    await screen('race')
    await page.waitForSelector('body:not(.loading-car)')
    await page.waitForFunction(() => parseInt(document.getElementById('dist').textContent) > 1)
    assert.equal((await settings()).car, id)
    await page.keyboard.down('Space')
    await page.keyboard.down('ArrowLeft')
    await page.locator('#cue').getByText('Drift').waitFor()
    await page.keyboard.up('ArrowLeft')
    await page.keyboard.up('Space')
    await page.keyboard.down('Shift')
    await page.waitForSelector('#hud.boost')
    await page.keyboard.up('Shift')
    await page.keyboard.down('ArrowDown')
    await page.waitForFunction(() => Number(document.getElementById('speed').textContent) < 95)
    await page.keyboard.up('ArrowDown')
    await press('Escape')
    await click('home')
    await click('garage')
    await waitForArrival()
    assert.equal(await garageCar.textContent(), name)
  }
  // Reopen through the main menu. A pending model must not blank the parked car.
  await click('back')
  await page.setViewportSize({ width: 960, height: 540 })
  await page.waitForFunction(() => document.querySelector('#world canvas').clientWidth === innerWidth)
  await click('garage')
  await page.waitForSelector('body.switching')
  const carArea = { x: 210, y: 155, width: 540, height: 235 }
  const entering = await page.screenshot({ clip: carArea })
  await page.waitForSelector(settled)
  assert.equal(await garageCar.textContent(), 'Fiat Palio Weekend')
  await checkGarageTitle(page.locator('h1'))
  assert.equal((await page.locator('[data-action=car]').textContent()).trim(), 'Fiat Palio Weekend')
  assert.doesNotMatch(await page.locator('.workshop').innerText(), /arraste/i)
  const parked = await page.screenshot({ clip: carArea })
  assert.notDeepEqual(entering, parked)
  await page.mouse.move(320, 270)
  await page.mouse.down()
  await page.mouse.move(610, 270, { steps: 3 })
  await page.mouse.up()
  assert.deepEqual(await page.screenshot({ clip: carArea }), parked)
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
  await page.waitForSelector(settled)
  assert.equal(await garageCar.textContent(), 'Fiat Argo')
  assert.equal((await settings()).car, 'argo')
  const previousCar = page.locator('[data-action="car-"]')
  await previousCar.focus()
  await press('Enter')
  await waitForArrival()
  assert.ok(await previousCar.evaluate((button) => button === document.activeElement))
  assert.equal(await garageCar.textContent(), 'Fiat Palio Morde Fronha')
  await press('Enter')
  await waitForArrival()
  assert.equal(await garageCar.textContent(), 'Fiat Palio Fire')
  assert.ok(await credits.isHidden())
  await click('songs')
  await waitForTheme('menu.mp3')
  await click('start0')
  await screen('race')
  await page.waitForSelector('body:not(.loading-car) #hud')
  assert.equal((await settings()).car, 'palio')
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
  const phoneOpening = phone.locator('body.opening[data-screen=home]')
  await phoneOpening.waitFor({ timeout: 5000 })
  await phone.locator('#start').tap()
  assert.equal(await phone.locator('#start').isVisible(), false)
  await phone.touchscreen.tap(195, 420)
  assert.equal(await phoneOpening.count(), 1)
  await phoneOpening.waitFor({ state: 'detached', timeout: 15000 })
  await phone.locator('.home [data-action=records]').tap({ force: true })
  await phone.waitForSelector('body[data-screen=records]')
  await phone.locator('[data-action=back]').tap()
  assert.equal(await phoneOpening.count(), 0)
  await phone.locator('.home [data-action=options]').tap({ force: true })
  await phone.locator('[data-action="reduced+"]').tap()
  const windRequests = []
  phone.on('request', (r) => {
    if (r.url().endsWith('/audio/wind.wav')) windRequests.push(r.url())
  })
  await phone.reload()
  await phone.waitForSelector('body.still[data-screen=home]', { timeout: 5000 })
  assert.equal(await phoneOpening.count(), 0)
  assert.equal(await phone.locator('#ui').evaluate((el) => el.inert), false)
  await phone.locator('.home [data-action=garage]').tap()
  const phoneWeekend = phone.waitForResponse((r) => r.url().endsWith('/models/palio_weekend.glb'))
  await phone.locator('[data-action="car-"]').tap()
  assert.equal((await phoneWeekend).status(), 200)
  await phone.waitForSelector('body[data-screen=garage]:not(.loading-car)')
  assert.equal(await phone.locator('[data-action=car] b').textContent(), 'Fiat Palio Weekend')
  await phone.locator('[data-action=back]').tap()
  await phone.locator('.home [data-action=garage]').tap()
  await phone.waitForSelector('body[data-screen=garage]:not(.loading-car) .workshop')
  assert.equal(await phone.locator('body.switching').count(), 0)
  assert.equal(await phone.locator('.workshop .choice b').textContent(), 'Fiat Palio Weekend')
  await phone.locator('[data-action="car+"]').tap()
  await phone.waitForSelector('body:not(.loading-car) [data-action=car] b:text("Renault Fluence")')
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
  await phone.close()
  assert.deepEqual(errors, [])
  console.log(
    'Menu, local audio files, garage, race, pause, collision, restart, persistence and mobile controls OK',
  )
} finally {
  await browser.close()
  await server.close()
}
