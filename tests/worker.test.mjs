import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../worker/index.js'

function request(bucket, path = '/music/', init) {
  return worker.fetch(new Request('https://example.test' + path, init), { MUSIC: bucket })
}

function listing(...keys) {
  return { objects: keys.map((key) => ({ key })) }
}

test('manifest hits reuse keys with decreasing freshness until the exact expiry', async (t) => {
  let now = 0
  t.mock.method(Date, 'now', () => now)
  const bucket = { list: t.mock.fn(async () => listing('b.mp3', 'a.mp3')) }

  for (const [time, age] of [
    [0, 60],
    [12_001, 47],
    [59_999, 0],
  ]) {
    now = time
    const response = await request(bucket)
    assert.equal(response.headers.get('Cache-Control'), `public, max-age=${age}`)
    assert.deepEqual(await response.json(), ['b.mp3', 'a.mp3'])
  }
  assert.equal(bucket.list.mock.callCount(), 1)

  now = 60_000
  bucket.list.mock.mockImplementation(async () => listing())
  const refreshed = await request(bucket)
  assert.equal(refreshed.headers.get('Cache-Control'), 'public, max-age=60')
  assert.deepEqual(await refreshed.json(), [])
  assert.deepEqual(await (await request(bucket)).json(), [])
  assert.equal(bucket.list.mock.callCount(), 2)
})

test('only GET /music/ uses the manifest, scoped to the bucket', async (t) => {
  const a = { list: t.mock.fn(async () => listing('a.mp3')) }
  const b = { list: t.mock.fn(async () => listing('b.mp3')) }
  assert.deepEqual(await (await request(a)).json(), ['a.mp3'])
  assert.equal((await request(a, '/music/', { method: 'POST' })).status, 405)
  assert.equal((await request(a, '/music')).status, 404)
  assert.deepEqual(await (await request(b)).json(), ['b.mp3'])
  assert.equal(a.list.mock.callCount(), 1)
  assert.equal(b.list.mock.callCount(), 1)
})

test('failed refresh does not extend expired data or prevent immediate retry', async (t) => {
  let now = 0
  t.mock.method(Date, 'now', () => now)
  const bucket = { list: t.mock.fn(async () => listing('new.mp3')) }
  bucket.list.mock.mockImplementationOnce(async () => listing('old.mp3'), 0)
  bucket.list.mock.mockImplementationOnce(async () => {
    throw new Error('list failed')
  }, 1)
  await request(bucket)
  now = 60_000
  await assert.rejects(request(bucket), /list failed/)
  assert.deepEqual(await (await request(bucket)).json(), ['new.mp3'])
  assert.equal(bucket.list.mock.callCount(), 3)
})

test('concurrent misses list independently and late completion cannot overwrite newer keys', async (t) => {
  t.mock.method(Date, 'now', () => 0)
  const slow = Promise.withResolvers()
  const bucket = { list: t.mock.fn(async () => listing('new.mp3')) }
  bucket.list.mock.mockImplementationOnce(() => slow.promise)
  const first = request(bucket)
  const second = request(bucket)
  assert.equal(bucket.list.mock.callCount(), 2)
  assert.deepEqual(await (await second).json(), ['new.mp3'])
  slow.resolve(listing('old.mp3'))
  assert.deepEqual(await (await first).json(), ['new.mp3'])
  assert.deepEqual(await (await request(bucket)).json(), ['new.mp3'])
  assert.equal(bucket.list.mock.callCount(), 2)
})

test('a list that takes over a minute has no remaining freshness', async (t) => {
  let now = 0
  t.mock.method(Date, 'now', () => now)
  const bucket = { list: t.mock.fn(async () => listing()) }
  const pending = request(bucket)
  now = 61_000
  assert.equal((await pending).headers.get('Cache-Control'), 'public, max-age=0')
  await request(bucket)
  assert.equal(bucket.list.mock.callCount(), 2)
})

test('a warm manifest leaves media range requests uncached', async (t) => {
  const bucket = {
    list: t.mock.fn(async () => listing('a.mp3')),
    get: t.mock.fn(async (key, { range }) => {
      assert.equal(key, 'a.mp3')
      assert.equal(range.get('Range'), 'bytes=1-2')
      return {
        size: 5,
        range: { offset: 1, length: 2 },
        body: 'bc',
        httpEtag: '"test"',
        writeHttpMetadata() {},
      }
    }),
  }
  await request(bucket)
  for (let i = 0; i < 2; i++) {
    const response = await request(bucket, '/music/a.mp3', { headers: { Range: 'bytes=1-2' } })
    assert.equal(response.status, 206)
    assert.equal(response.headers.get('Content-Range'), 'bytes 1-2/5')
    assert.equal(response.headers.get('Cache-Control'), 'public, max-age=3600')
    assert.equal(await response.text(), 'bc')
  }
  assert.equal(bucket.list.mock.callCount(), 1)
  assert.equal(bucket.get.mock.callCount(), 2)
})
