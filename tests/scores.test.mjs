import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanName, readResult } from '../worker/scores.js'

test('names are trimmed, shortened and stripped of invisible characters', () => {
  assert.equal(cleanName('  Calixtrão   da  Mãe '), 'Calixtrão da Mãe')
  assert.equal(cleanName('a\u202Eb\u0000c\u200B'), 'abc')
  assert.equal(cleanName('x'.repeat(40)).length, 16)
  assert.equal(cleanName('<b>Zé</b>'), '<b>Zé</b>')
  for (const empty of ['', '   ', '\u200B', '!!!', null, 7, {}]) assert.equal(cleanName(empty), '')
})

test('results the game cannot produce are rejected', () => {
  const result = { score: 4200, distance: 1300, passes: 6 }
  assert.deepEqual(readResult({ ...result, name: 'Zé', extra: 1 }), result)
  for (const change of [
    { score: 0 },
    { score: -5 },
    { score: 1.5 },
    { score: '4200' },
    { score: 999_999_999 },
    { distance: 2_000_000 },
    { passes: 5000 },
    { passes: undefined },
  ])
    assert.equal(readResult({ ...result, ...change }), null)
  assert.equal(readResult(null), null)
})
