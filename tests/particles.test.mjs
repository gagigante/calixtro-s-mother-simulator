import assert from 'node:assert/strict'
import test from 'node:test'
import { GroundSparks } from '../src/particles.ts'

test('the Gol only scrapes in brief, separated bursts at high speed', () => {
  const sparks = new GroundSparks()
  const visible = (speed, time) => {
    sparks.update(speed, time)
    return sparks.visible
  }
  for (let i = 0; i < 180; i++) assert.equal(visible(139, i / 60), false)

  let bursts = 0
  let start = 0
  let end = 0
  for (let i = 180; i < 780; i++) {
    const time = i / 60
    const wasVisible = sparks.visible
    if (!visible(140, time)) {
      if (wasVisible) end = time
      continue
    }
    if (!wasVisible) {
      assert.ok(time - end > 1)
      start = time
      bursts++
    }
    assert.ok(time - start <= 0.4)
    const { attributes, drawRange } = sparks.geometry
    assert.ok(drawRange.count > 0)
    for (let v = 0; v < drawRange.count; v++) {
      assert.ok(attributes.position.getY(v) >= 0)
      assert.ok(attributes.position.getZ(v) > 1.7)
    }
    // A paused frame must keep the same sparks.
    const positions = attributes.position.array.slice()
    sparks.update(140, time)
    assert.deepEqual(attributes.position.array, positions)
  }
  assert.ok(bursts >= 3)
  assert.equal(visible(230, 0), false)
  for (let i = 0; i < 90 && !sparks.visible; i++) sparks.update(230, i / 60)
  assert.ok(sparks.visible)
  // No clock is passed in the garage, in mid-air or with reduced motion.
  assert.equal(visible(230, undefined), false)
})
