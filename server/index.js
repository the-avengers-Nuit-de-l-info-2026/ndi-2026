// Petit serveur local qui garde la clé ElevenLabs côté serveur.
// Le navigateur appelle /api/tts ; la clé ne quitte jamais cette machine.
// Chaque phrase est mise en cache sur disque : une réplique n'est facturée qu'une fois.
import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PORT = Number(process.env.VOICE_PORT || 8787)
const KEY = process.env.ELEVENLABS_API_KEY?.trim()
const FORCED_VOICE = process.env.ELEVENLABS_VOICE_ID?.trim()
const FALLBACK_VOICE = 'pNInz6obpgDQGcFmaJgB' // Adam : voix d'homme posée
let VOICE = FORCED_VOICE || FALLBACK_VOICE
let voiceName = FORCED_VOICE ? 'voix choisie dans .env' : 'Adam (par défaut)'
const MODEL = process.env.ELEVENLABS_MODEL_ID?.trim() || 'eleven_multilingual_v2'
const MAX_CHARS = 1200
const CACHE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '.cache')

await fs.mkdir(CACHE_DIR, { recursive: true })

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' })
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))
}

function readBody(req, limit = 16_000) {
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

/** Le guide est un homme : sans voix imposée, on prend dans le compte la voix masculine qui parle le mieux français. */
async function chooseVoice() {
  if (FORCED_VOICE || !KEY) return
  try {
    const r = await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': KEY } })
    if (!r.ok) return
    const { voices = [] } = await r.json()
    const score = (v) => {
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
    const best = voices.map((v) => [score(v), v]).filter(([n]) => n >= 0).sort((a, b) => b[0] - a[0])[0]
    if (best) {
      VOICE = best[1].voice_id
      voiceName = best[1].name
    }
  } catch (e) {
    console.error('[voix] choix de la voix impossible :', e.message)
  }
}
await chooseVoice()

async function synthesize(text) {
  const hash = crypto.createHash('sha256').update(`${VOICE}|${MODEL}|${text}`).digest('hex')
  const file = path.join(CACHE_DIR, `${hash}.mp3`)
  try {
    return await fs.readFile(file)
  } catch {
    /* pas encore en cache */
  }
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': KEY, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({
      text,
      model_id: MODEL,
      // stabilité moyenne-basse et un peu de style : plus d'intonation, moins d'effet « lecteur automatique »
      voice_settings: { stability: 0.4, similarity_boost: 0.8, style: 0.3, use_speaker_boost: true, speed: 0.97 },
    }),
  })
  if (!r.ok) {
    const detail = (await r.text()).slice(0, 300)
    const err = new Error(`ElevenLabs ${r.status}: ${detail}`)
    err.status = r.status
    throw err
  }
  const audio = Buffer.from(await r.arrayBuffer())
  await fs.writeFile(file, audio)
  return audio
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/api/status') {
      return send(res, 200, { elevenlabs: Boolean(KEY), voice: VOICE, voiceName, model: MODEL })
    }
    if (req.method === 'POST' && req.url === '/api/tts') {
      if (!KEY) return send(res, 503, { error: 'ELEVENLABS_API_KEY manquante' })
      const { text } = JSON.parse((await readBody(req)) || '{}')
      if (typeof text !== 'string' || !text.trim() || text.length > MAX_CHARS) {
        return send(res, 400, { error: `texte invalide (1 à ${MAX_CHARS} caractères)` })
      }
      const audio = await synthesize(text.trim())
      return send(res, 200, audio, 'audio/mpeg')
    }
    send(res, 404, { error: 'not found' })
  } catch (e) {
    console.error('[voix]', e.message)
    send(res, e.status === 401 ? 401 : 502, { error: 'synthèse vocale impossible' })
  }
})

// 127.0.0.1 uniquement : personne d'autre sur le réseau ne peut utiliser votre clé.
server.listen(PORT, '127.0.0.1', () => {
  console.log(
    KEY
      ? `[voix] ElevenLabs actif (voix ${voiceName} ${VOICE}, modèle ${MODEL}) sur http://127.0.0.1:${PORT}`
      : `[voix] Pas de clé ELEVENLABS_API_KEY : voix du navigateur utilisée en secours (voir .env.example)`,
  )
})
