import assert from 'node:assert/strict'
import test from 'node:test'
import worker from '../worker/index.js'

const tag = '"current"'
const metadata = { httpEtag: tag, size: 6, writeHttpMetadata() {} }
const range = 'bytes=4-5'

// Queue R2 results so tests can simulate an overwrite or deletion between reads.
async function fetchTrack(headers, ...results) {
  const reads = []
  const MUSIC = {
    async get(key, { range, onlyIf }) {
      assert.equal(key, 'demo.mp3')
      reads.push([range?.get('Range'), Object.fromEntries(onlyIf)])
      assert.ok(results.length, 'unexpected read')
      const result = results.shift()
      if (result instanceof Error) throw result
      return result
    },
    async head() {
      reads.push('head')
      return results.shift()
    },
  }
  const request = new Request('https://example.test/music/demo.mp3', { headers })
  const response = await worker.fetch(request, { MUSIC })
  return { response, reads }
}

test('a strong resume validator gates the range in one R2 read', async () => {
  const partial = { ...metadata, range: { offset: 4, length: 2 }, body: 'ef' }
  const { response, reads } = await fetchTrack({ Range: range, 'If-Range': tag }, partial)
  assert.deepEqual(reads, [[range, { 'if-match': tag }]])
  assert.equal(response.status, 206)
  assert.equal(response.headers.get('Content-Range'), 'bytes 4-5/6')
  assert.equal(await response.text(), 'ef')
})

test('a stale resume fetches the whole new version and preserves cache conditions', async () => {
  const headers = { Range: range, 'If-Range': '"old"', 'If-None-Match': '"cached"' }
  const latest = { ...metadata, httpEtag: '"new"', body: 'uvwxyz' }
  const { response, reads } = await fetchTrack(headers, metadata, latest)
  assert.deepEqual(reads, [
    [range, { 'if-match': '"old"', 'if-none-match': '"cached"' }],
    [undefined, { 'if-none-match': '"cached"' }],
  ])
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('ETag'), '"new"')
  assert.equal(response.headers.has('Content-Range'), false)
  assert.equal(await response.text(), 'uvwxyz')
  assert.equal((await fetchTrack(headers, metadata, null)).response.status, 404)
})

test('weak, date and malformed resume validators request a full response', async () => {
  for (const value of ['W/' + tag, 'Sun, 06 Nov 1994 08:49:37 GMT', '*', '', 'bad', tag + ', ' + tag]) {
    const { reads } = await fetchTrack(
      { Range: range, 'If-Range': value },
      { ...metadata, body: 'abcdef' },
    )
    assert.deepEqual(reads, [[undefined, {}]])
  }
})

test('a cache hit returns a bodyless 304 even when a range was requested', async () => {
  for (const value of [tag, '*', '"old", W/' + tag]) {
    const { response, reads } = await fetchTrack({ Range: range, 'If-None-Match': value }, metadata)
    assert.deepEqual(reads, [[range, { 'if-none-match': value }]])
    assert.equal(response.status, 304)
    assert.equal(response.body, null)
    assert.equal(response.headers.get('ETag'), tag)
    assert.equal(response.headers.get('Cache-Control'), 'public, max-age=3600')
    assert.equal(response.headers.has('Content-Range'), false)
  }
})

test('ordinary range errors still report 416 or 404 without forwarding malformed tags', async () => {
  const headers = { Range: 'bytes=9-', 'If-None-Match': '"unclosed' }
  const error = new Error('Invalid range (10039)')
  const { response, reads } = await fetchTrack(headers, error, metadata)
  assert.deepEqual(reads, [['bytes=9-', {}], 'head'])
  assert.equal(response.status, 416)
  assert.equal(response.headers.get('Content-Range'), 'bytes */6')
  assert.equal((await fetchTrack(headers, error, null)).response.status, 404)
  await assert.rejects(fetchTrack(headers, new Error('R2 unavailable')), /R2 unavailable/)
})
