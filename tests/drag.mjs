import { chromium } from 'playwright'
import { createServer } from 'vite'
import assert from 'node:assert/strict'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const errors = []

async function open({ reduced = true, ...options }) {
  const page = await browser.newPage({ reducedMotion: 'reduce', ...options })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.route('**/music/', (route) => route.fulfill({ json: [] }))
  await page.addInitScript((reduced) => {
    // The lightest settings keep software rendering close to real time.
    const settings = { car: 'golf', quality: 0, reduced, mute: false, fx: 40 }
    localStorage.setItem('calix.settings', JSON.stringify(settings))
  }, reduced)
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('.home [data-action=songs]').waitFor()
  // Expose the live race, without changing how it runs.
  await page.evaluate(async () => {
    const { DragRace } = await import('/src/drag.ts')
    for (const name of ['step', 'rev']) {
      const run = DragRace.prototype[name]
      DragRace.prototype[name] = function (...args) {
        window.race = this
        return run.apply(this, args)
      }
    }
    const { TowTruck } = await import('/src/tow.ts')
    const { stage } = TowTruck.prototype
    TowTruck.prototype.stage = function (scene, time, car) {
      window.tow = { time, sunk: scene.sunk }
      return stage.call(this, scene, time, car)
    }
    const { Chase } = await import('/src/chase.ts')
    const chase = Chase.prototype
    const { start, stage: follow } = chase
    chase.start = function (place, ...rest) {
      window.chase = { place }
      return start.call(this, place, ...rest)
    }
    chase.stage = function (map, time, car) {
      window.chase.time = time
      return follow.call(this, map, time, car)
    }
  })
  return page
}
const screen = (page, name) => page.waitForFunction((n) => document.body.dataset.screen === n, name)
const pressed = (page, mode) => page.locator(`[data-action=${mode}]`).getAttribute('aria-pressed')
const launched = (page) => page.waitForFunction(() => window.race?.launched, null, { timeout: 60000 })
// An open road, so each check depends only on the control under test.
const clear = (page) =>
  page.evaluate(() => {
    const { race } = window
    race.obstacles.length = race.near.length = 0
    race.bots.forEach((b) => (b.s = -400))
  })

async function desktop() {
  const page = await open({ viewport: { width: 960, height: 540 } })
  const sounds = new Set()
  page.on('request', (r) => {
    const { pathname } = new URL(r.url())
    if (pathname.startsWith('/audio/')) sounds.add(pathname.slice(7))
  })
  await page.locator('.home [data-action=songs]').click()
  assert.equal(await pressed(page, 'endless'), 'true')
  await page.keyboard.press('ArrowRight')
  assert.equal(await pressed(page, 'street'), 'true')
  await page.keyboard.press('ArrowRight')
  assert.equal(await pressed(page, 'drag'), 'true')
  // The last mode stays selected instead of wrapping around.
  await page.keyboard.press('ArrowRight')
  assert.equal(await pressed(page, 'drag'), 'true')
  assert.match(await page.locator('[data-action=map0]').innerText(), /Rodovia Dom Pedro/i)
  assert.match(await page.locator('[data-action=map1]').innerText(), /Touge de Nazaré/i)
  // The text above the maps follows the highlighted one.
  assert.match(await page.locator('.rules').innerText(), /salto na ponte/i)
  await page.keyboard.press('ArrowDown')
  assert.match(await page.locator('.rules').innerText(), /16 curvas/i)
  const link = await page.locator('.link').boundingBox()
  assert.ok(link.y + link.height <= (await page.locator('.hints').boundingBox()).y)
  // On the song row the same arrows change the track.
  const song = page.locator('.choice[data-action=song] b')
  const before = await song.innerText()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowRight')
  assert.notEqual(await song.innerText(), before)
  assert.equal(sounds.has('blown.wav'), false)
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await screen(page, 'race')

  await page.keyboard.down('ArrowUp')
  await page.waitForFunction(() => window.race?.rpm > 3000, null, { timeout: 60000 })
  assert.equal(await page.locator('#gear').innerText(), 'N')
  await launched(page)
  assert.ok(sounds.has('blown.wav') && sounds.has('shift.wav') && sounds.has('spool.wav'))
  // The key held through the countdown must not shift by itself.
  assert.equal(await page.evaluate(() => window.race.gear), 0)
  await page.keyboard.up('ArrowUp')
  await clear(page)

  const gear = () => page.evaluate(() => window.race.gear)
  const engaged = () => page.waitForFunction(() => window.race.cut === 0)
  await page.keyboard.down('KeyE')
  await page.waitForFunction(() => window.race.gear === 1)
  // Key repeat must not run through the gears.
  await page.keyboard.down('KeyE')
  await engaged()
  assert.equal(await gear(), 1)
  await page.keyboard.up('KeyE')
  await page.keyboard.press('KeyQ')
  assert.equal(await gear(), 0)
  for (const [key, expected] of [
    ['Digit3', 2],
    ['Numpad2', 1],
    ['Digit1', 0],
  ]) {
    await engaged()
    await page.keyboard.press(key)
    assert.equal(await gear(), expected)
  }

  // The throttle is manual, and S brakes.
  await page.waitForFunction(() => window.race.speed < 1, null, { timeout: 60000 })
  await page.keyboard.down('KeyW')
  await page.waitForFunction(() => window.race.speed > 45, null, { timeout: 60000 })
  await page.keyboard.up('KeyW')
  await page.keyboard.down('KeyS')
  await page.waitForFunction(() => window.race.braking && window.race.speed < 20)
  await page.keyboard.up('KeyS')
  await page.keyboard.press('KeyA')
  assert.equal(await page.evaluate(() => window.race.lane), 1)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.evaluate(() => window.race.lane), 3)

  await page.keyboard.press('Escape')
  await screen(page, 'pause')
  const time = await page.evaluate(() => window.race.time)
  await page.waitForTimeout(250)
  assert.equal(await page.evaluate(() => window.race.time), time)
  await page.keyboard.press('Escape')
  await screen(page, 'race')
  await page.waitForFunction((t) => window.race.time > t, time)

  // Never shifting melts the engine. The call goes blue, green, red and then blinks.
  await page.evaluate(() => {
    const icon = document.getElementById('shift')
    window.calls = []
    new MutationObserver(() => {
      const { left, width } = icon.getBoundingClientRect()
      if (width) window.callAt = (left + width / 2) / innerWidth
      if (icon.className && window.calls.at(-1) !== icon.className) window.calls.push(icon.className)
    }).observe(icon, { attributeFilter: ['class'] })
  })
  // Third gear holds each colour long enough for slow software rendering.
  await page.evaluate(() => Object.assign(window.race, { gear: 2, speed: 120, heat: 0 }))
  await page.keyboard.down('KeyW')
  await page.waitForFunction(() => window.race.out === 'blown', null, { timeout: 60000 })
  assert.equal(await page.locator('#shout').innerText(), 'MOTOR FUNDIU')
  assert.deepEqual(await page.evaluate(() => window.calls), ['good', 'perfect', 'late', 'late blink'])
  assert.ok(Math.abs((await page.evaluate(() => window.callAt)) - 0.5) < 0.01)
  await page.keyboard.up('KeyW')
  await page.waitForFunction(() => document.body.dataset.screen === 'over', null, { timeout: 60000 })
  assert.match(await page.locator('.panel h1').innerText(), /Motor fundiu/i)
  // The tow truck shares the results screen. Reduced motion shows the car already loaded.
  await page.waitForFunction(() => window.tow?.time === 9 && document.body.matches('.epilogue'))
  assert.equal(await page.evaluate(() => localStorage.getItem('calix.drag')), null)

  // Restart, then take the bridge fast enough to finish.
  const old = await page.evaluateHandle(() => window.race)
  await page.locator('[data-action=retry]').click()
  await page.waitForFunction((r) => window.race !== r && window.race.launched, old, { timeout: 60000 })
  assert.equal(await gear(), 0)
  assert.equal(await page.locator('body.epilogue').count(), 0)
  await clear(page)
  await page.keyboard.down('KeyW')
  await page.evaluate(() => Object.assign(window.race, { s: 2050, speed: 280, gear: 5, split: 12 }))
  await page.waitForFunction(() => document.getElementById('need').textContent.includes('220 km/h'))
  assert.equal(await page.locator('#need').getAttribute('class'), 'ok')
  await page.waitForFunction(() => document.body.dataset.screen === 'over', null, { timeout: 60000 })
  await page.keyboard.up('KeyW')
  assert.match(await page.locator('.panel h1').innerText(), /Vitória!/i)
  // The winner gets the highway police. Reduced motion holds a still with everybody in view.
  await page.waitForFunction(() => window.chase?.time === 4.6 && document.body.matches('.epilogue'))
  assert.equal(await page.evaluate(() => window.chase.place), 1)
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('calix.drag')))
  assert.equal(saved['dom-pedro'].length, 1)
  assert.equal(await page.evaluate(() => localStorage.getItem('calix.records')), null)
  await page.locator('[data-action=home]').click()
  await screen(page, 'home')
  assert.equal(await page.locator('body.epilogue').count(), 0)
  await page.locator('.home [data-action=records]').click()
  assert.match(await page.locator('.panel').innerText(), /Rodovia Dom Pedro/i)

  // Records of the endless race still open the endless mode, which must run as before.
  await page.locator('.panel [data-action=songs]').click()
  assert.equal(await pressed(page, 'endless'), 'true')
  await page.locator('[data-action=start0]').click()
  await page.waitForFunction(() => parseInt(document.getElementById('dist')?.textContent) > 5, null, {
    timeout: 60000,
  })
  assert.equal(await page.locator('#tach').count(), 0)
  await page.close()
}

// Each place brings somebody else, down to the old lady who overtakes the last one.
async function endings() {
  const page = await open({ viewport: { width: 480, height: 270 } })
  await page.locator('.home [data-action=songs]').click()
  await page.locator('[data-action=drag]').click()
  await page.locator('[data-action=map0]').click()
  for (const place of [2, 3, 4]) {
    await launched(page)
    await clear(page)
    const race = await page.evaluateHandle((ahead) => {
      const { race } = window
      race.bots.slice(0, ahead).forEach((b) => Object.assign(b, { s: 2398, speed: 280, gear: 5 }))
      return Object.assign(race, { s: 2330, speed: 280, gear: 5, split: 12 })
    }, place - 1)
    await page.waitForFunction((p) => window.chase?.place === p && window.chase.time, place, {
      timeout: 60000,
    })
    assert.match(await page.locator('.panel h1').innerText(), new RegExp(place + 'º lugar', 'i'))
    await page.locator('[data-action=retry]').click()
    await page.waitForFunction((r) => window.race !== r, race, { timeout: 60000 })
  }
  await page.close()
}

async function mobile() {
  const page = await open({
    reduced: false,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  await page.locator('.home [data-action=songs]').tap()
  await page.locator('[data-action=drag]').tap()
  for (const map of await page.locator('.mapcard').all()) {
    const card = await map.boundingBox()
    assert.ok(card.x >= 0 && card.x + card.width <= 390)
  }
  await page.locator('[data-action=map0]').tap()
  await launched(page)
  await clear(page)
  await page.locator('[data-key=KeyE]').tap()
  assert.equal(await page.evaluate(() => window.race.gear), 1)
  await page.locator('[data-key=ArrowLeft]').tap()
  assert.equal(await page.evaluate(() => window.race.lane), 1)
  const dial = await page.locator('#tach').boundingBox()
  const cluster = await page.locator('.cluster').boundingBox()
  assert.ok(cluster.y + cluster.height < (await page.locator('.course').boundingBox()).y)
  for (const key of await page.locator('.touch button').all()) {
    const button = await key.boundingBox()
    assert.ok(button.y > dial.y + dial.height && button.x >= 0 && button.x + button.width <= 390)
  }
  // Too slow for the gap.
  await page.evaluate(() => Object.assign(window.race, { s: 2200, speed: 120, gear: 2 }))
  await page.waitForFunction(() => document.body.dataset.screen === 'over', null, { timeout: 60000 })
  assert.match(await page.locator('.panel h1').innerText(), /Caiu na represa/i)
  // The recovery keeps playing behind the results, and leaving the screen ends it.
  await page.waitForFunction(() => window.tow?.sunk && window.tow.time > 1, null, { timeout: 60000 })
  const menu = await page.locator('[data-action=home]').boundingBox()
  assert.ok(menu.y + menu.height <= 844)
  await page.locator('[data-action=home]').tap()
  await screen(page, 'home')
  assert.equal(await page.locator('body.epilogue').count(), 0)
  await page.close()
}

// The mountain road: the bend notice, the brake button, a clean bend and the ravine.
async function mountain() {
  const page = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await page.locator('.home [data-action=songs]').tap()
  await page.locator('[data-action=drag]').tap()
  await page.locator('[data-action=map1]').tap()
  await launched(page)
  assert.equal(await page.evaluate(() => window.race.map.id), 'touge-nazare')
  await clear(page)
  const need = page.locator('#need')
  const before = (metres, speed, bend = 3) =>
    page.evaluate(
      ([metres, speed, bend]) => {
        const { race } = window
        const [from] = race.map.bends[bend]
        Object.assign(race, { s: from - metres, speed, gear: speed > 170 ? 4 : 2, lane: 2, x: 1.925 })
      },
      [metres, speed, bend],
    )
  await before(65, 90)
  await page.waitForFunction(() => /120° à esquerda em \d+ m$/.test(need.textContent))
  assert.equal(await need.getAttribute('class'), 'ok')
  const notice = await need.boundingBox()
  assert.ok(notice.x >= 0 && notice.x + notice.width <= 390 && notice.height < 30)

  // The brake button slows the car, which then takes the bend in its lane.
  await before(70, 180)
  await page.waitForFunction(() => need.className !== 'ok')
  await page.locator('[data-key=ArrowDown]').dispatchEvent('pointerdown', { pointerId: 1 })
  await page.waitForFunction(() => window.race.braking && window.race.speed < 110)
  await page.locator('[data-key=ArrowDown]').dispatchEvent('pointerup', { pointerId: 1 })
  assert.equal(await page.evaluate(() => window.race.out), undefined)
  assert.equal(await page.evaluate(() => window.race.lane), 2)

  // At speed the car runs into the next lane by itself, and steering inwards brings it back.
  await page.keyboard.down('KeyW')
  await before(0, 215, 5)
  await page.waitForFunction(() => /vai abrir \d faixa/.test(need.textContent))
  // Pressed in the same frame, because software rendering may take a whole bend to deliver a tap.
  await page.waitForFunction(() => {
    if (window.race.lane !== 1) return false
    const button = document.querySelector('[data-key=ArrowRight]')
    for (const type of ['pointerdown', 'pointerup'])
      button.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1 }))
    return true
  })
  await page.waitForFunction(() => window.race.lane === 2 && window.race.x > 1)
  await page.keyboard.up('KeyW')
  assert.equal(await page.evaluate(() => window.race.out), undefined)

  // Far too fast, the notice blinks and the car ends in the ravine.
  await before(-10, 260)
  await page.waitForFunction(() => need.className === 'low blink' || window.race.out)
  await page.waitForFunction(() => window.race.out === 'ravine', null, { timeout: 60000 })
  await screen(page, 'over')
  assert.match(await page.locator('.panel h1').innerText(), /Caiu no barranco/i)
  await page.waitForFunction(() => window.tow?.time && document.body.matches('.epilogue'))
  const menu = await page.locator('[data-action=home]').boundingBox()
  assert.ok(menu.y + menu.height <= 844)

  // The next race on this road can be won, and its record is kept apart.
  const old = await page.evaluateHandle(() => window.race)
  await page.locator('[data-action=retry]').tap()
  await page.waitForFunction((r) => window.race !== r && window.race.launched, old, { timeout: 60000 })
  await clear(page)
  await page.evaluate(() => {
    const { race } = window
    Object.assign(race, { s: race.map.length - 40, speed: 170, gear: 3, split: 12 })
  })
  await page.waitForFunction(() => window.chase?.place === 1 && window.chase.time, null, {
    timeout: 60000,
  })
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('calix.drag')))
  assert.deepEqual(Object.keys(saved), ['touge-nazare'])
  await page.close()
}

try {
  await Promise.all([desktop(), mobile(), endings(), mountain()])
  assert.deepEqual(errors, [])
  console.log(
    'Quarter mile: map, launch, shifting, lanes, pause, blown engine, tow truck, jump, bends, ravine, chases, records and touch OK',
  )
} finally {
  await browser.close()
  await server.close()
}
