// Serves the soundtrack from R2. Everything else is a static asset and never reaches this code.
const PREFIX = '/music/'

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (!pathname.startsWith(PREFIX)) return new Response('Not Found', { status: 404 })
    if (request.method !== 'GET')
      return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET' } })

    const key = pathname.slice(PREFIX.length)
    if (!key) {
      const { objects } = await env.MUSIC.list()
      return Response.json(
        objects.map((o) => o.key),
        { headers: { 'Cache-Control': 'public, max-age=60' } },
      )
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
