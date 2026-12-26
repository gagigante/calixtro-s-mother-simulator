import { chromium } from 'playwright'
import { createServer } from 'vite'
import assert from 'node:assert/strict'

async function checkDrift(page, key) {
  const before = await page.locator('#fuel').evaluate((el) => el.getBoundingClientRect().width)
  await page.keyboard.down('Space')
  await page.keyboard.down(key)
  await page.waitForFunction(
    (width) => document.getElementById('fuel').getBoundingClientRect().width > width,
    before,
  )
  await page.keyboard.up(key)
  await page.keyboard.up('Space')
  assert.equal(await page.locator('#cue').count(), 0)
}

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const errors = []
try {
  // Even a silent click must not force media loading before the first unmute.
  const silent = await browser.newPage({ reducedMotion: 'reduce' })
  await silent.addInitScript(() => {
    localStorage.setItem('calix.settings', JSON.stringify({ mute: true, car: 'gt34' }))
  })
  await silent.route('**/music/', (r) => r.fulfill({ json: [] }))
  const effects = []
  silent.on('request', (r) => {
    if (r.url().includes('/audio/')) effects.push(r.url())
  })
  await silent.goto(server.resolvedUrls.local[0], { waitUntil: 'networkidle' })
  assert.equal(
    await silent.evaluate(() => JSON.parse(localStorage.getItem('calix.settings')).car),
    'fluence',
  )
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
  const checkSelectedCar = async (id, name) => {
    const car = page.locator('footer .selected-car')
    assert.equal(await car.locator('strong').textContent(), name)
    const thumbnail = car.locator('img')
    assert.equal(await thumbnail.getAttribute('src'), '/images/cars/' + id + '.webp')
    await thumbnail.evaluate((img) => img.decode())
    assert.ok(await thumbnail.isVisible())
  }
  await checkSelectedCar('fluence', 'Renault Fluence do Naldeco')
  assert.equal(await page.locator('footer button').count(), 0)
  await press('ArrowRight')
  assert.equal((await settings()).song, migrated.song)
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
  const garageCar = page.locator('.workshop [data-action=car] b')
  const credits = page.locator('.workshop .credits')
  const modelResponse = (model) => page.waitForResponse('**/models/' + model + '.glb')
  const waitForArrival = async (name) => {
    // The name changes synchronously. Loading and animation start in the next game frame.
    await page.evaluate(() => new Promise(requestAnimationFrame))
    await page.waitForSelector('body[data-screen=garage]:not(.loading-car):not(.switching) .workshop')
    assert.equal(await garageCar.textContent(), name)
  }
  const fluence = modelResponse('renault_fluence')
  await click('garage')
  assert.ok((await fluence).ok())
  await waitForArrival('Renault Fluence do Naldeco')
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
  await waitForArrival('Fiat Palio de manobras')
  await press('ArrowRight')
  await waitForArrival('Fiat Palio Morde Fronha')
  assert.equal(palioRequests, 1)
  assert.equal((await settings()).car, 'fluence')
  await press('Escape')
  await screen('home')
  await checkSelectedCar('fluence', 'Renault Fluence do Naldeco')
  await click('garage')
  await waitForArrival('Renault Fluence do Naldeco')
  await press('ArrowRight')
  await press('ArrowRight')
  await waitForArrival('Fiat Palio Morde Fronha')
  await press('Enter')
  await screen('home')
  assert.equal((await settings()).car, 'palioMordeFronha')
  assert.equal(await page.evaluate(() => window.theme.src), menuUpload)
  await checkSelectedCar('palioMordeFronha', 'Fiat Palio Morde Fronha')
  await click('garage')
  await waitForArrival('Fiat Palio Morde Fronha')
  await press('ArrowRight')
  await waitForArrival('Fiat Palio do Kaykó')
  assert.equal(palioRequests, 1)
  await press('Enter')
  await screen('home')
  await checkSelectedCar('palioKayko', 'Fiat Palio do Kaykó')
  await press('Enter')
  await screen('songs')
  assert.equal(await page.locator('[data-action^=start]').count(), 4)
  await press('ArrowDown')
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
  await checkDrift(page, 'ArrowLeft')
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
  assert.equal(prefs.car, 'palioKayko')
  await checkSelectedCar('palioKayko', 'Fiat Palio do Kaykó')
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
  await waitForArrival('Fiat Palio do Kaykó')
  await waitForTheme('garagem.mp3')
  const palioBody = { x: 80, y: 385, width: 190, height: 64 }
  const greenPalio = await page.screenshot({ clip: palioBody })
  await click('car-')
  await waitForArrival('Fiat Palio Morde Fronha')
  const whitePalio = await page.screenshot({ clip: palioBody })
  await click('car-')
  await waitForArrival('Fiat Palio de manobras')
  const silverPalio = await page.screenshot({ clip: palioBody })
  assert.notDeepEqual(silverPalio, whitePalio)
  assert.notDeepEqual(greenPalio, whitePalio)
  assert.notDeepEqual(greenPalio, silverPalio)
  assert.equal(palioRequests, 1)
  await click('car+')
  await waitForArrival('Fiat Palio Morde Fronha')
  await click('car+')
  await waitForArrival('Fiat Palio do Kaykó')
  for (const [name, model] of [
    ['Fiat Argo com avarias', 'fiat_argo'],
    ['Hyundai HB20 roedores', 'hyundai_hb20'],
    ['VW Golf Reels', 'vw_golf'],
    ['Hyundai Creta da tia Carla', 'hyundai_creta'],
    ['Fiat Palio Weekend nicotinado', 'palio_weekend'],
    ['GM Cruze do pmminho', 'chevrolet_cruze'],
  ]) {
    const response = modelResponse(model)
    await click('car+')
    assert.ok((await response).ok(), model)
    await waitForArrival(name)
    assert.equal(await credits.getAttribute('href'), '/models/' + model + '.txt')
  }

  await click('car-')
  await waitForArrival('Fiat Palio Weekend nicotinado')
  await click('car+')
  await waitForArrival('GM Cruze do pmminho')
  const gol = modelResponse('vw_gol')
  await click('car+')
  assert.ok((await gol).ok())
  await waitForArrival('VW Gol G2 baixo')
  assert.equal(await credits.getAttribute('href'), '/models/vw_gol.txt')
  // Compare the shells in game units, excluding shadows, antennae and camera perspective.
  const dimensions = await page.evaluate(async () => {
    const { gol, palio } = await import('/src/player-cars.ts')
    const { Box3, Vector3 } = await import('/@id/three')
    const { chassis } = await import('/src/contact.ts')
    async function measure(car, model) {
      const pending = car.prepare()
      await new Promise((resolve) => pending.addEventListener('settled', resolve, { once: true }))
      const paint = car.node.getObjectByName('body').children.find((o) => o.material.name === 'paint')
      car.node.updateMatrixWorld(true)
      const size = new Box3().setFromObject(paint, true).getSize(new Vector3())
      return {
        length: size.z,
        width: size.x,
        height: size.y,
        collisionLength: 2 * chassis[model].halfLength,
        paint: paint.material.color.getHexString(),
      }
    }
    return Promise.all([
      measure(gol(), 'gol'),
      measure(palio(), 'palio'),
      measure(palio('palioKayko'), 'palioKayko'),
    ])
  })
  const [golSize, palioSize, kaykoSize] = dimensions
  assert.equal(palioSize.paint, 'b9bdc3')
  assert.deepEqual(kaykoSize, { ...palioSize, paint: 'a7bdae' })
  assert.equal(golSize.paint, 'ffffff')
  assert.ok(Math.abs(golSize.length - golSize.collisionLength) < 0.02)
  for (const axis of ['length', 'width']) assert.ok(Math.abs(golSize[axis] / palioSize[axis] - 1) < 0.04)
  assert.ok(golSize.height < palioSize.height)
  await click('car-')
  await waitForArrival('GM Cruze do pmminho')
  await click('car+')
  await waitForArrival('VW Gol G2 baixo')
  await page.getByRole('button', { name: 'Selecionar carro' }).click()
  await screen('home')
  assert.equal((await settings()).car, 'gol')

  // Enter a race with the saved model before the garage has loaded it.
  await page.reload()
  await screen('home')
  await checkSelectedCar('gol', 'VW Gol G2 baixo')
  await click('songs')
  const startModel = modelResponse('vw_gol')
  await click('start0')
  assert.ok((await startModel).ok())
  await waitForDrive()
  assert.equal((await settings()).car, 'gol')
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
  await waitForArrival('VW Gol G2 baixo')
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
  await press('ArrowRight')
  await waitForArrival('Fiat Argo com avarias')
  assert.equal((await settings()).car, 'gol')

  // Losing focus on re-render used to reverse the second Enter (PR #8).
  const previousCar = page.locator('[data-action="car-"]')
  await previousCar.focus()
  await press('Enter')
  await waitForArrival('Fiat Palio do Kaykó')
  await press('Enter')
  await waitForArrival('Fiat Palio Morde Fronha')
  assert.ok(await previousCar.evaluate((button) => button === document.activeElement))
  await press('Enter')
  await waitForArrival('Fiat Palio de manobras')
  assert.ok(await credits.isHidden())
  await click('back')
  await checkSelectedCar('gol', 'VW Gol G2 baixo')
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
  // Start just outside the last gate. Stagger the arrivals on either side of
  // the camera cut and let the normal clock, physics and audio run throughout.
  await page.evaluate(async () => {
    const { StreetRace } = await import('/src/street.ts')
    const { StreetScene } = await import('/src/street-scene.ts')
    const { pose, checkpoints } = await import('/src/course.ts')
    const { lane } = await import('/src/simulation.ts')
    const update = StreetScene.prototype.update
    let vehicle
    window.civilTraffic = {}
    window.rivalAtFinish = {}
    StreetScene.prototype.update = function (r, ...args) {
      update.call(this, r, ...args)
      if (r.cars.length !== 1) return
      const rival = r.bots[0]
      if (rival.turn) {
        const mesh = this.rivals[0].node
        if (
          !mesh.visible ||
          mesh.position.x !== rival.pos.x ||
          mesh.position.z !== rival.pos.z ||
          mesh.rotation.y !== -rival.pos.angle
        )
          throw Error('Camera moved the rival')
        if (!this.lights.visible) window.rivalAtFinish.turn = true
        else if (rival.speed === 0) window.rivalAtFinish.parked = true
      }
      const car = r.cars[0]
      const node = this.traffic.get(car)
      vehicle ??= node
      if (!node?.visible || node !== vehicle) throw Error('Civilian vanished at the finish')
      const distance = Math.hypot(car.pos.x - r.pos.x, car.pos.z - r.pos.z)
      if (!r.finished) window.civilTraffic.before = node.position.z
      else if (this.lights.visible) window.civilTraffic.results = node.position.z
      else if (distance < 15) window.civilTraffic.turn = node.position.z
    }
    const step = StreetRace.prototype.step
    StreetRace.prototype.step = function (input, dt) {
      StreetRace.prototype.step = step
      this.time = 125
      this.cars.length = 1
      const civil = this.cars[0]
      civil.path = { next: checkpoints.at(-1), dir: 0, turn: 0, left: 15 }
      civil.x = civil.target = lane(2)
      civil.pos = pose(civil.path, civil.x)
      for (const [i, d] of [this, this.bots[0], this.bots[1]].entries()) {
        d.path = { next: checkpoints.at(-1), dir: 0, turn: 0, left: [28, 64, 325][i] }
        if (d !== this) d.x = lane(i)
        d.pos = pose(d.path, lane(i))
        d.speed = 220
        d.gates = checkpoints.length - 1
      }
      step.call(this, input, dt)
    }
  })
  await click('street')
  await click('start0')
  await screen('finish')
  assert.match(await page.locator('.finish-place').innerText(), /1º LUGAR/i)
  assert.equal(await themePlaying(), false)
  await screen('over')
  const arrivals = page.locator('#finishers li')
  assert.equal(await arrivals.count(), 2)
  const myTime = await page.locator('#finishers .mine time').textContent()
  assert.match(myTime, /^02:05,/)
  await press('ArrowDown')
  await waitForTheme('menu.mp3')
  await arrivals.nth(2).waitFor()
  assert.deepEqual(await page.evaluate(() => window.rivalAtFinish), { turn: true, parked: true })
  const trafficAtFinish = await page.evaluate(() => window.civilTraffic)
  assert.ok(
    trafficAtFinish.before > trafficAtFinish.turn && trafficAtFinish.turn > trafficAtFinish.results,
  )
  assert.deepEqual(await arrivals.locator('strong').allTextContents(), ['Você', 'Nina', 'Beto'])
  assert.equal(await page.locator('#finished-count').textContent(), '3 / 10')
  assert.equal(await page.locator('#finishers .mine time').textContent(), myTime)
  assert.equal(await page.locator('.street-results .active').getAttribute('data-action'), 'songs')
  await press('Enter')
  await screen('songs')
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
  const rivalLoads = []
  phone.on('response', (response) => {
    if (response.url().includes('/models/rivals/')) rivalLoads.push(response.url().split('/').at(-1))
  })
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
  const phoneGol = phone.waitForResponse('**/models/vw_gol.glb')
  await phone.locator('[data-action="car-"]').tap()
  assert.ok((await phoneGol).ok())
  await phone.waitForSelector('body[data-screen=garage]:not(.loading-car)')
  assert.equal(await phone.locator('body.switching').count(), 0)
  assert.equal(await phone.locator('[data-action=car] b').textContent(), 'VW Gol G2 baixo')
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
  assert.equal(await phone.locator('[data-action=car] b').textContent(), 'Renault Fluence do Naldeco')
  // Hold left past the cached Gol, the Cruze, the Weekend and the Creta, then release on the Golf.
  const downloads = []
  phone.on('request', (r) => {
    if (r.url().endsWith('.glb')) downloads.push(new URL(r.url()).pathname)
  })
  await phone.keyboard.down('ArrowLeft')
  await phone.keyboard.down('ArrowLeft')
  await phone.evaluate(() => new Promise(requestAnimationFrame))
  await phone.keyboard.down('ArrowLeft')
  await phone.keyboard.down('ArrowLeft')
  await phone.keyboard.down('ArrowLeft')
  await phone.keyboard.up('ArrowLeft')
  await phone.evaluate(() => new Promise(requestAnimationFrame))
  await phone.waitForSelector('body[data-screen=garage]:not(.loading-car)')
  assert.equal(await phone.locator('[data-action=car] b').textContent(), 'VW Golf Reels')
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
  for (let i = 0; i < 5; i++) await phone.locator('[data-action="car+"]').tap()
  await phone.waitForSelector(
    'body:not(.loading-car) [data-action=car] b:text("Renault Fluence do Naldeco")',
  )
  // Check real steering, drift and reverse before testing a full race.
  await phone.getByRole('button', { name: 'Selecionar carro' }).tap()
  await phone.locator('.home [data-action=songs]').tap()
  await phone.locator('[data-action=street]').tap()
  const street = phone.locator('[data-action=street]')
  assert.equal(await street.getAttribute('aria-pressed'), 'true')
  assert.match(await phone.locator('.rules').textContent(), /9 rivais · 7 checkpoints/)
  assert.deepEqual(rivalLoads, [])
  const beforeStreet = await phone.evaluate(() => localStorage.getItem('calix.records'))
  await phone.locator('[data-action=start0]').tap()
  await phone.waitForSelector('body:not(.loading-car) #place:not(:empty)')
  assert.equal(await phone.locator('#place').textContent(), '10º / 10')
  assert.deepEqual(rivalLoads.sort(), [
    'argo.glb',
    'creta.glb',
    'cruze.glb',
    'gol.glb',
    'golf.glb',
    'hb20.glb',
    'palio.glb',
    'weekend.glb',
  ])
  await phone.waitForSelector('#map')
  assert.equal(await phone.locator('[data-turn]').count(), 0)
  assert.match(await phone.locator('.controls').textContent(), /W Acelerar A D Virar S Frear \/ Ré/)
  // From (2, 5), CP 1 is two blocks east and CP 2 is three east and three north.
  const bearings = await phone.locator('#map').evaluate(async (map) => {
    const { drawMap } = await import('/src/street-hud.ts')
    const { StreetRace } = await import('/src/street.ts')
    const { locate, span } = await import('/src/course.ts')
    const race = new StreetRace()
    const ctx = map.cloneNode().getContext('2d')
    const center = map.width / 2
    const pixel = (x, y) => Array.from(ctx.getImageData(center + x, center + y, 1, 1).data)
    const block = (center - 20) / Math.hypot(3, 3)
    return [0, Math.PI / 4, Math.PI / 2, Math.PI].map((angle) => {
      race.pos = { x: 2 * span, z: 5 * span, angle }
      race.path = locate(race.pos)
      drawMap(ctx, race)
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      const at = (x, z) => pixel(x * cos + z * sin, z * cos - x * sin)
      return {
        arrow: pixel(0, -10),
        route: at(block, 0),
        current: at(2 * block + 14, 0),
        following: at(3 * block + 11, -3 * block),
        centers: [at(2 * block, 0)[3], at(3 * block, -3 * block)[3]],
      }
    })
  })
  for (const pixels of bearings) {
    assert.deepEqual(pixels, {
      arrow: [255, 255, 255, 255],
      route: [92, 244, 255, 255],
      current: [255, 227, 95, 255],
      following: [166, 237, 255, 255],
      centers: [0, 0],
    })
  }
  await phone.waitForFunction(() => {
    const timer = document.getElementById('timer')?.textContent
    return timer && timer !== '00:00,00'
  })
  assert.equal(await phone.locator('#count').textContent(), '')
  assert.equal(await phone.locator('#speed').textContent(), '0')
  const gas = await phone.locator('[data-key=ArrowUp]').boundingBox()
  await phone.mouse.move(gas.x + gas.width / 2, gas.y + gas.height / 2)
  await phone.mouse.down()
  await phone.waitForFunction(() => Number(document.getElementById('speed')?.textContent) > 110)
  await checkDrift(phone, 'd')
  await phone.mouse.up()
  const brake = phone.locator('[data-key=ArrowDown]')
  const rect = await brake.boundingBox()
  await phone.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await phone.mouse.down()
  await phone.waitForFunction(() => document.getElementById('speed')?.textContent.startsWith('R '))
  await phone.mouse.up()
  await phone.waitForFunction(() => document.getElementById('speed')?.textContent === '0')
  await phone.keyboard.down('w')
  await phone.waitForFunction(() => Number(document.getElementById('speed')?.textContent) > 0)
  await phone.keyboard.up('w')
  await phone.keyboard.down('s')
  await phone.waitForFunction(() => document.getElementById('speed')?.textContent.startsWith('R '))
  await phone.keyboard.up('s')
  await phone.locator('[data-action=pause]').tap()
  await phone.locator('[data-action=resume]').tap()
  await phone.locator('[data-action=pause]').tap()
  // Run extra ticks between frames. The test driver can only press the regular controls.
  await phone.evaluate(async () => {
    const { StreetRace } = await import('/src/street.ts')
    // Check the same meshes at the bumpers, alongside and behind the
    // player. The chase camera still sees road well beyond the rear axle.
    const { StreetScene } = await import('/src/street-scene.ts')
    const update = StreetScene.prototype.update
    StreetScene.prototype.update = function (race, fog, angle, quality) {
      StreetScene.prototype.update = update
      update.call(this, race, fog, angle, quality)
      const probe = new StreetRace(() => 0.5)
      probe.cars.length = 1
      const car = probe.cars[0],
        bot = probe.bots[0]
      const paints = {
        golf: 'bfc2c6',
        gol: 'ffffff',
        hb20: 'f7f7f7',
        palio: 'b9bdc3',
        palioMordeFronha: 'ffffff',
        argo: '151515',
        creta: '0b0c11',
        weekend: 'b10d17',
        cruze: 'f8f8f6',
      }
      const generic = ['coupe', 'suv', 'hatch']
      window.rivalModels = this.rivals.map(({ node }, i) => {
        const model = probe.bots[i].model
        if (typeof model === 'number') {
          if (node.name !== generic[model]) throw Error('Wrong generic rival')
          if (node.children[0].visible || !node.children[1].visible) throw Error('Wrong grid detail')
        } else {
          if (node.name !== model || !node.getObjectByName('wheel_frontL'))
            throw Error('Wrong rival model')
          for (const level of ['near', 'far']) {
            let color
            node.getObjectByName(level).traverse((o) => {
              if (o.material?.name === 'paint') color = o.material.color.getHexString()
            })
            if (color !== paints[model]) throw Error('Wrong paint for ' + model)
          }
        }
        return node.name
      })
      const palio = this.models.get('palio').node
      const white = this.models.get('palioMordeFronha').node
      const leftWheel = (car) => car.getObjectByName('wheel_frontL')
      if (leftWheel(palio) === leftWheel(white)) throw Error('Palios share a wheel transform')
      if (leftWheel(palio).geometry !== leftWheel(white).geometry)
        throw Error('Duplicated Palio geometry')
      const first = this.rivals[0].node
      const near = first.getObjectByName('near')
      const far = first.getObjectByName('far')
      let vehicle
      window.nearCars = []
      for (const z of [-4.6, 0, 3.2, 5.5]) {
        car.pos = { x: probe.pos.x - 2.2, z: probe.pos.z + z, angle: 0 }
        bot.pos = { x: probe.pos.x + 2.2, z: probe.pos.z + z, angle: 0 }
        if (z === 5.5) bot.finish = 1
        update.call(this, probe, fog, 0)
        vehicle ??= this.traffic.get(car)
        window.nearCars.push(
          vehicle === this.traffic.get(car) &&
            vehicle.visible &&
            first.visible &&
            near.visible &&
            !far.visible,
        )
      }
      bot.pos.z = probe.pos.z - 80
      update.call(this, probe, fog, 0, quality)
      if (!first.visible || near.visible || !far.visible) throw Error('Distant rival still detailed')
      bot.pos.z = probe.pos.z - 350
      update.call(this, probe, fog, 0, quality)
      if (first.visible) throw Error('Out-of-range rival still visible')
      this.reset()
      update.call(this, race, fog, angle, quality)
    }
    const { testDriver } = await import('/scripts/street-driver.mjs')
    const step = StreetRace.prototype.step
    const drive = testDriver()
    StreetRace.prototype.step = function (input, dt) {
      for (let i = 0; i < 90 && !this.finished; i++) step.call(this, drive(this), dt)
      if (this.finished) StreetRace.prototype.step = step
    }
  })
  await phone.locator('[data-action=retry]').tap()
  await phone.waitForSelector('body[data-screen=over]', { timeout: 45000 })
  const grid = await phone.evaluate(() => window.rivalModels)
  assert.equal(new Set(grid).size, 9)
  assert.ok(!grid.includes('fluence'))
  assert.ok(grid.includes('palio') && grid.includes('palioMordeFronha'))
  assert.deepEqual(await phone.evaluate(() => window.nearCars), [true, true, true, true])
  assert.match(await phone.locator('.result').innerText(), /7 \/ 7/)
  assert.equal(await phone.locator('#finishers .mine').count(), 1)
  assert.ok(
    await phone
      .locator('#finishers')
      .evaluate(
        (list) =>
          list.getBoundingClientRect().bottom <= innerHeight && list.scrollWidth <= list.clientWidth,
      ),
  )
  assert.equal(await phone.evaluate(() => localStorage.getItem('calix.records')), beforeStreet)
  await phone.locator('[data-action=retry]').tap()
  await phone.locator('#map').waitFor()
  await phone.locator('[data-action=pause]').tap()
  await phone.locator('[data-action=home]').tap()
  assert.equal(rivalLoads.length, 8)
  // All three paints use the same lightweight rival model across races.
  for (const [name, driver, opponents] of [
    ['Fiat Palio de manobras', 'palio', ['fluence', 'palioMordeFronha']],
    ['Fiat Palio Morde Fronha', 'palioMordeFronha', ['fluence', 'palio']],
    ['Fiat Palio do Kaykó', 'palioKayko', ['palio', 'palioMordeFronha']],
  ]) {
    await phone.locator('.home [data-action=garage]').tap()
    await phone.waitForSelector('body[data-screen=garage]:not(.loading-car) .workshop')
    await phone.locator('[data-action="car+"]').tap()
    await phone.waitForSelector('body:not(.loading-car) [data-action=car] b:text("' + name + '")')
    await phone.getByRole('button', { name: 'Selecionar carro' }).tap()
    await phone.locator('.home [data-action=songs]').tap()
    await phone.locator('[data-action=street]').tap()
    await phone.evaluate(async () => {
      const { StreetScene } = await import('/src/street-scene.ts')
      const update = StreetScene.prototype.update
      StreetScene.prototype.update = function (race, ...args) {
        StreetScene.prototype.update = update
        update.call(this, race, ...args)
        window.swapped = {
          player: race.model,
          rivals: this.root.children
            .map((o) => o.name)
            .filter((id) => ['palio', 'palioMordeFronha', 'palioKayko', 'fluence'].includes(id))
            .sort(),
        }
      }
    })
    await phone.locator('[data-action=start0]').tap()
    await phone.waitForSelector('body:not(.loading-car) #place:not(:empty)')
    assert.deepEqual(await phone.evaluate(() => window.swapped), {
      player: driver,
      rivals: opponents,
    })
    assert.equal(rivalLoads.at(-1), 'fluence.glb')
    assert.equal(rivalLoads.length, 9)
    await phone.locator('[data-action=pause]').tap()
    await phone.locator('[data-action=home]').tap()
  }
  await phone.locator('.home [data-action=songs]').tap()
  await phone.locator('[data-action=endless]').tap()
  await phone.locator('[data-action=start0]').tap()
  await phone.locator('#score').waitFor()
  assert.equal(await phone.locator('#map').count(), 0)
  assert.equal(rivalLoads.length, 9)
  await phone.close()
  // A saved mute should still list hosted tracks without downloading them.
  const quiet = await browser.newPage({ reducedMotion: 'reduce' })
  await quiet.addInitScript(() => {
    localStorage.setItem('calix.settings', JSON.stringify({ mute: true, car: 'weekend' }))
  })
  const tracks = []
  await quiet.route('**/music/', (r) => r.fulfill({ json: ['menu.mp3'] }))
  await quiet.route('**/music/menu.mp3', (r) => {
    tracks.push(r.request().url())
    return r.fulfill({ path: 'public/audio/engine.wav' })
  })
  await quiet.goto(server.resolvedUrls.local[0], { waitUntil: 'networkidle' })
  assert.equal(
    await quiet.evaluate(() => JSON.parse(localStorage.getItem('calix.settings')).car),
    'weekend',
  )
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
    'Menu, local audio files, garage, race, pause, collision, restart, persistence, mobile controls and street race OK',
  )
} finally {
  await browser.close()
  await server.close()
}
