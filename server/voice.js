// Logique du serveur de voix, sans effet de bord : testable sans réseau ni disque.
import crypto from 'node:crypto'

export const MAX_CHARS = 1200
export const FALLBACK_VOICE = 'pNInz6obpgDQGcFmaJgB' // Adam : voix d'homme posée

/** Note une voix ElevenLabs pour le guide (homme, français, ton de narrateur). -1 : à écarter. */
export function scoreVoice(v) {
  const l = v.labels || {}
  if ((l.gender || '').toLowerCase() !== 'male') return -1
  const langs = (v.verified_languages || []).map((x) => (x.language || '').toLowerCase())
  let n = 0
  if (langs.includes('fr')) n += 6
  if (/fran|french/i.test(l.accent || '')) n += 4
  if (/narrat|conversation|audiobook/i.test(l.use_case || l.usecase || '')) n += 2
  if (/middle|mature|old/i.test(l.age || '')) n += 2
  if (/warm|calm|deep|smooth|authorit|natural/i.test(`${l.descriptive || ''} ${l.description || ''}`)) n += 1
  return n
}

/** Meilleure voix d'une liste, ou null. */
export function bestVoice(voices = []) {
  let best = null
  let top = -1
  for (const v of voices) {
    const n = scoreVoice(v)
    if (n > top) {
      top = n
      best = v
    }
  }
  return best
}

/** Nom du fichier de cache d'une réplique : dépend de la voix, du modèle et du texte. */
export const cacheKey = (voice, model, text) =>
  crypto.createHash('sha256').update(`${voice}|${model}|${text}`).digest('hex')

/** Texte à synthétiser, ou null s'il est invalide. */
export function parseTtsText(body) {
  let data
  try {
    data = JSON.parse(body || '{}')
  } catch {
    return null
  }
  const text = data?.text
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_CHARS) return null
  return text.trim()
}

/** Lit le corps d'une requête en refusant au-delà de `limit` octets. */
export function readBody(req, limit = 16_000) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > limit) {
        reject(new Error('too large'))
        req.destroy()
      } else chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

export function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))
}

/**
 * Gestionnaire HTTP : /api/status et /api/tts.
 * deps : { hasKey, status(), synthesize(text), log }
 */
export function createHandler({ hasKey, status, synthesize, log = console.error }) {
  return async (req, res) => {
    try {
      if (req.method === 'GET' && req.url === '/api/status') return send(res, 200, status())
      if (req.method === 'POST' && req.url === '/api/tts') {
        if (!hasKey) return send(res, 503, { error: 'ELEVENLABS_API_KEY manquante' })
        const text = parseTtsText(await readBody(req))
        if (!text) return send(res, 400, { error: `texte invalide (1 à ${MAX_CHARS} caractères)` })
        return send(res, 200, await synthesize(text), 'audio/mpeg')
      }
      return send(res, 404, { error: 'not found' })
    } catch (e) {
      log('[voix]', e.message)
      return send(res, e.status === 401 ? 401 : 502, { error: 'synthèse vocale impossible' })
    }
  }
}
