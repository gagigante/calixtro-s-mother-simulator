import { scores } from './scores.js'

// Serves the global scores from D1 and the soundtrack from R2. Everything else is a static asset.
const PREFIX = '/music/'

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (pathname === '/api/scores') return scores(request, env)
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

    // Safari only plays media from servers that answer byte ranges.
    const range = request.headers.has('If-Range') ? undefined : request.headers
    let object
    try {
      object = await env.MUSIC.get(key, { range })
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
    const { offset = 0, length = object.size } = object.range ?? {}
    if (length < object.size) {
      headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${object.size}`)
      return new Response(object.body, { status: 206, headers })
    }
    return new Response(object.body, { headers })
  },
}
