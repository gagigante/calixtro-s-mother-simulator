// Serves the soundtrack from R2. Everything else is a static asset and never reaches this code.
const PREFIX = '/music/'

// One completed listing per isolate. Concurrent misses each own their R2 request.
let manifest
let sequence = 0

async function getManifest(bucket) {
  const now = Date.now()
  if (manifest?.bucket === bucket && now < manifest.expiresAt) return manifest

  const version = ++sequence
  const { objects } = await bucket.list()
  const entry = { bucket, version, expiresAt: now + 60_000, keys: objects.map((o) => o.key) }
  const completedAt = Date.now()
  // A slower list must not replace a newer successful listing.
  if (manifest && manifest.version > version) {
    return manifest.bucket === bucket && completedAt < manifest.expiresAt ? manifest : entry
  }
  if (completedAt < entry.expiresAt) manifest = entry
  return entry
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (!pathname.startsWith(PREFIX)) return new Response('Not Found', { status: 404 })
    if (request.method !== 'GET')
      return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET' } })

    const key = pathname.slice(PREFIX.length)
    if (!key) {
      const { keys, expiresAt } = await getManifest(env.MUSIC)
      const maxAge = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000))
      return Response.json(keys, { headers: { 'Cache-Control': `public, max-age=${maxAge}` } })
    }

    // R2 rejects malformed validators. Pass only the conditions handled here.
    const onlyIf = new Headers()
    const noneMatch = request.headers.get('If-None-Match')
    if (noneMatch === '*' || /^(?:W\/)?"[^"]*"(?:\s*,\s*(?:W\/)?"[^"]*")*$/.test(noneMatch))
      onlyIf.set('If-None-Match', noneMatch)

    // Only a strong ETag can validate a resume. We don't serve Last-Modified.
    const ifRange = request.headers.has('Range') ? request.headers.get('If-Range') : null
    const resume = /^"[^"]*"$/.test(ifRange)
    if (resume) onlyIf.set('If-Match', ifRange)
    const range = ifRange === null || resume ? request.headers : undefined
    let object
    try {
      object = await env.MUSIC.get(key, { range, onlyIf })
      // A failed condition returns metadata only. For a changed track, fetch
      // the full current version and recheck any cache validator atomically.
      if (resume && object && !object.body && object.httpEtag !== ifRange) {
        onlyIf.delete('If-Match')
        object = await env.MUSIC.get(key, { onlyIf })
      }
    } catch (e) {
      if (!(e instanceof Error && e.message.endsWith('(10039)'))) throw e
      const head = await env.MUSIC.head(key)
      if (!head) return new Response('Not Found', { status: 404 })
      return new Response('Range Not Satisfiable', {
        status: 416,
        headers: { 'Content-Range': `bytes */${head.size}` },
      })
    }
    if (!object) return new Response('Not Found', { status: 404 })

    const headers = new Headers({ 'Content-Type': 'audio/mpeg' })
    object.writeHttpMetadata(headers)
    headers.set('ETag', object.httpEtag)
    headers.set('Accept-Ranges', 'bytes')
    headers.set('Cache-Control', 'public, max-age=3600')
    if (!object.body) return new Response(null, { status: 304, headers })
    const { offset = 0, length = object.size } = object.range ?? {}
    if (length < object.size) {
      headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${object.size}`)
      return new Response(object.body, { status: 206, headers })
    }
    return new Response(object.body, { headers })
  },
}
