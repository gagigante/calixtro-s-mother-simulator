import assert from 'node:assert/strict'
import test from 'node:test'
import { AudioDeck } from '../src/audio.ts'

test('opening wind plays without seeking until its duration is known', (t) => {
  globalThis.document = { hidden: false }
  t.after(() => delete globalThis.document)
  const wind = { duration: Infinity, currentTime: 0, play: t.mock.fn(async () => {}) }
  const deck = Object.assign(Object.create(AudioDeck.prototype), { effects: { wind }, fx: 0.75 })

  deck.syncWind(4.02, true)
  assert.equal(wind.currentTime, 0)
  assert.equal(wind.play.mock.callCount(), 1)
  wind.duration = NaN
  deck.syncWind(3)
  assert.equal(wind.currentTime, 0)
  wind.duration = 4.02
  deck.syncWind(2)
  assert.equal(wind.currentTime, wind.duration - 2)
})

test('failed loops stay quiet until reloaded, but a gesture can retry blocked playback', (t) => {
  const loop = () => ({
    paused: true,
    error: { code: 4 },
    play: t.mock.fn(async () => {}),
  })
  const engine = loop()
  const skid = loop()
  // Isolate frame updates from the browser-only audio and track discovery in the constructor.
  const deck = Object.assign(Object.create(AudioDeck.prototype), { effects: { engine, skid }, fx: 1 })
  const race = { speed: 100, drifting: true }
  for (let i = 0; i < 120; i++) deck.update(race)
  for (const effect of [engine, skid]) {
    assert.equal(effect.play.mock.callCount(), 0)
    effect.error = null
    effect.play.mock.mockImplementationOnce(async () => {
      throw new DOMException('Gesture required', 'NotAllowedError')
    })
  }
  deck.update(race)
  deck.update(race)
  assert.equal(engine.play.mock.callCount(), 2)
  assert.equal(skid.play.mock.callCount(), 2)
})
