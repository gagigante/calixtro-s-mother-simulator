const json = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })

export function cleanName(value) {
  if (typeof value !== 'string') return ''
  // Drop invisible and direction-changing characters, then cut by letter instead of by UTF-16 unit.
  const text = value.normalize('NFC').replace(/\p{C}/gu, '').replace(/\s+/g, ' ').trim()
  const name = [...text].slice(0, 16).join('').trim()
  return /[\p{L}\p{N}]/u.test(name) ? name : ''
}

// The race runs in the browser, so this only rejects results the game could not produce.
// Drifting at the 8x multiplier is the best rate per metre; close passes pay up to 2,000 each.
export function readResult(body) {
  const { score, distance, passes } = body ?? {}
  if (![score, distance, passes].every((n) => Number.isSafeInteger(n) && n >= 0)) return null
  if (!score || distance > 1_000_000 || passes > distance / 5 + 5) return null
  if (score > distance * 80 + passes * 2000 + 5000) return null
  return { score, distance, passes }
}

export async function scores(request, env) {
  if (request.method === 'GET') {
    const { results } = await env.DB.prepare(
      'SELECT id, name, score, distance FROM scores ORDER BY score DESC, id LIMIT 10',
    ).all()
    return json(results)
  }
  if (request.method !== 'POST')
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, POST' } })

  const origin = request.headers.get('Origin')
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'origin' }, 403)
  const key = request.headers.get('CF-Connecting-IP') ?? 'local'
  if (!(await env.SCORE_LIMIT.limit({ key })).success) return json({ error: 'limit' }, 429)

  const text = await request.text()
  let body = null
  try {
    if (text.length <= 1000) body = JSON.parse(text)
  } catch {
    // Handled below with the other invalid results.
  }
  const name = cleanName(body?.name)
  const result = readResult(body)
  if (!name || !result) return json({ error: name ? 'result' : 'name' }, 400)

  const { meta } = await env.DB.prepare(
    'INSERT INTO scores (name, score, distance, passes) VALUES (?, ?, ?, ?)',
  )
    .bind(name, result.score, result.distance, result.passes)
    .run()
  const id = meta.last_row_id
  // Ties keep the order of arrival, as in the list above.
  const rank = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM scores WHERE score > ?1 OR (score = ?1 AND id <= ?2)',
  )
    .bind(result.score, id)
    .first('n')
  return json({ id, rank }, 201)
}
