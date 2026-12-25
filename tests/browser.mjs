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
  await page.goto(server.resolvedUrls.local[0])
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
  await page.reload()
  await screen('home')
  assert.equal(await page.evaluate(() => window.wind.played.length), 0)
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
  assert.equal(prefs.car, 'palio')
  await click('records')
  assert.equal(await page.locator('.board div').count(), 1)
  await press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => new Promise(requestAnimationFrame))
  await checkTitle()
  await click('garage')
  await waitForArrival()
  await waitForTheme('garagem.mp3')
  assert.equal(await garageCar.textContent(), 'Fiat Palio Fire')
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
  await click('car+')
  await waitForArrival()
  assert.equal(await garageCar.textContent(), 'Renault Fluence')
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
    await checkDrift(page, 'a')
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
  assert.equal(await garageCar.textContent(), 'VW Golf Reels')
  await checkGarageTitle(page.locator('h1'))
  assert.equal((await page.locator('[data-action=car]').textContent()).trim(), 'VW Golf Reels')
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
  await page.waitForSelector(settled)
  assert.equal(await garageCar.textContent(), 'Fiat Argo')
  assert.equal((await settings()).car, 'argo')
  const previousCar = page.locator('[data-action="car-"]')
  await previousCar.focus()
  await press('Enter')
  await waitForArrival()
  assert.ok(await previousCar.evaluate((button) => button === document.activeElement))
  assert.equal(await garageCar.textContent(), 'Fiat Palio Fire')
  assert.ok(await credits.isHidden())
  await click('songs')
  await waitForTheme('menu.mp3')
  await click('start0')
  await screen('race')
  await page.waitForSelector('body:not(.loading-car) #hud')
  assert.equal((await settings()).car, 'palio')
  await page.close()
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
  await phone.reload()
  await phone.waitForSelector('body.still[data-screen=home]', { timeout: 5000 })
  assert.equal(await phoneOpening.count(), 0)
  assert.equal(await phone.locator('#ui').evaluate((el) => el.inert), false)
  await phone.locator('.home [data-action=garage]').tap()
  const phoneGolf = phone.waitForResponse((r) => r.url().endsWith('/models/vw_golf.glb'))
  await phone.locator('[data-action="car-"]').tap()
  assert.equal((await phoneGolf).status(), 200)
  await phone.waitForSelector('body[data-screen=garage]:not(.loading-car)')
  assert.equal(await phone.locator('[data-action=car] b').textContent(), 'VW Golf Reels')
  await phone.locator('[data-action=back]').tap()
  await phone.locator('.home [data-action=garage]').tap()
  await phone.waitForSelector('body[data-screen=garage]:not(.loading-car) .workshop')
  assert.equal(await phone.locator('body.switching').count(), 0)
  assert.equal(await phone.locator('.workshop .choice b').textContent(), 'VW Golf Reels')
  await phone.locator('[data-action="car+"]').tap()
  await phone.waitForSelector('body:not(.loading-car) [data-action=car] b:text("Renault Fluence")')
  assert.equal(await phone.locator('body.switching').count(), 0)
  // Check real steering, drift and reverse before testing a full race.
  await phone.locator('.launch').tap()
  await phone.locator('[data-action=street]').tap()
  const street = phone.locator('[data-action=street]')
  assert.equal(await street.getAttribute('aria-pressed'), 'true')
  assert.match(await phone.locator('.rules').textContent(), /9 rivais · 7 checkpoints/)
  assert.deepEqual(rivalLoads, [])
  const beforeStreet = await phone.evaluate(() => localStorage.getItem('calix.records'))
  await phone.locator('[data-action=start0]').tap()
  await phone.waitForSelector('body:not(.loading-car) #place:not(:empty)')
  assert.equal(await phone.locator('#place').textContent(), '10º / 10')
  assert.deepEqual(rivalLoads.sort(), ['argo.glb', 'golf.glb', 'hb20.glb', 'palio.glb'])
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
      const paints = { golf: 'bfc2c6', hb20: 'f7f7f7', palio: 'b9bdc3', argo: '151515' }
      const generic = ['coupe', 'suv', 'hatch', 'pickup', 'van']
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
    }
  })
  await phone.locator('[data-action=retry]').tap()
  await phone.waitForSelector('body[data-screen=over]', { timeout: 45000 })
  const grid = await phone.evaluate(() => window.rivalModels)
  assert.equal(new Set(grid).size, 9)
  assert.ok(!grid.includes('fluence'))
  assert.deepEqual(await phone.evaluate(() => window.nearCars), [true, true, true, true])
  assert.match(await phone.locator('.result').innerText(), /7 \/ 7/)
  assert.equal(await phone.evaluate(() => localStorage.getItem('calix.records')), beforeStreet)
  await phone.locator('[data-action=retry]').tap()
  await phone.locator('#map').waitFor()
  await phone.locator('[data-action=pause]').tap()
  await phone.locator('[data-action=home]').tap()
  assert.equal(rivalLoads.length, 4)
  // Change the player's car after a retry. Only the newly free garage car
  // needs a rival GLB, and the previous Golf must leave the scene.
  await phone.locator('.home [data-action=garage]').tap()
  await phone.waitForSelector('body[data-screen=garage]:not(.loading-car) .workshop')
  await phone.locator('[data-action="car-"]').tap()
  await phone.waitForSelector('body:not(.loading-car) [data-action=car] b:text("VW Golf Reels")')
  await phone.locator('.launch').tap()
  await phone.locator('[data-action=street]').tap()
  await phone.evaluate(async () => {
    const { StreetScene } = await import('/src/street-scene.ts')
    const update = StreetScene.prototype.update
    StreetScene.prototype.update = function (...args) {
      StreetScene.prototype.update = update
      update.apply(this, args)
      window.swapped = this.root.children
        .filter((o) => o.name === 'golf' || o.name === 'fluence')
        .map((o) => o.name)
    }
  })
  await phone.locator('[data-action=start0]').tap()
  await phone.waitForSelector('body:not(.loading-car) #place:not(:empty)')
  assert.deepEqual(await phone.evaluate(() => window.swapped), ['fluence'])
  assert.equal(rivalLoads.at(-1), 'fluence.glb')
  await phone.locator('[data-action=pause]').tap()
  await phone.locator('[data-action=home]').tap()
  await phone.locator('.home [data-action=songs]').tap()
  await phone.locator('[data-action=endless]').tap()
  await phone.locator('[data-action=start0]').tap()
  await phone.locator('#score').waitFor()
  assert.equal(await phone.locator('#map').count(), 0)
  assert.equal(rivalLoads.length, 5)
  await phone.close()
  assert.deepEqual(errors, [])
  console.log(
    'Menu, local audio files, garage, race, pause, collision, restart, persistence, mobile controls and street race OK',
  )
} finally {
  await browser.close()
  await server.close()
}
