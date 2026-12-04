// Petit serveur local qui garde les clés côté serveur : ElevenLabs (voix) et le modèle de langage du détective.
// Le navigateur appelle /api/tts et /api/detective ; les clés ne quittent jamais cette machine.
// Chaque phrase est mise en cache sur disque : une réplique n'est facturée qu'une fois.
import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Anthropic from '@anthropic-ai/sdk'
import { TIMEOUT_MS, anthropicWriter, chatWriter, createDetectiveHandler, resolveProvider } from './detective.js'
import { FALLBACK_VOICE, bestVoice, cacheKey, createHandler } from './voice.js'

const PORT = Number(process.env.VOICE_PORT || 8787)
const KEY = process.env.ELEVENLABS_API_KEY?.trim()
const FORCED_VOICE = process.env.ELEVENLABS_VOICE_ID?.trim()
let VOICE = FORCED_VOICE || FALLBACK_VOICE
let voiceName = FORCED_VOICE ? 'voix choisie dans .env' : 'Adam (par défaut)'
const MODEL = process.env.ELEVENLABS_MODEL_ID?.trim() || 'eleven_multilingual_v2'
const API = 'https://api.elevenlabs.io/v1'
const CACHE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '.cache')

await fs.mkdir(CACHE_DIR, { recursive: true })

/** Le guide est un homme : sans voix imposée, on prend dans le compte la voix masculine qui parle le mieux français. */
async function chooseVoice() {
  if (FORCED_VOICE || !KEY) return
  try {
    const r = await fetch(`${API}/voices`, { headers: { 'xi-api-key': KEY } })
    if (!r.ok) return
    const { voices = [] } = await r.json()
    const best = bestVoice(voices)
    if (best) {
      VOICE = best.voice_id
      voiceName = best.name
    }
  } catch (e) {
    console.error('[voix] choix de la voix impossible :', e.message)
  }
}
await chooseVoice()

async function synthesize(text) {
  const file = path.join(CACHE_DIR, `${cacheKey(VOICE, MODEL, text)}.mp3`)
  try {
    return await fs.readFile(file)
  } catch {
    /* pas encore en cache */
  }
  const r = await fetch(`${API}/text-to-speech/${encodeURIComponent(VOICE)}?output_format=mp3_44100_128`, {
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
    const err = new Error(`ElevenLabs ${r.status}`)
    err.status = r.status
    throw err
  }
  const audio = Buffer.from(await r.arrayBuffer())
  await fs.writeFile(file, audio)
  return audio
}

// Détective « Humain ou IA ? » : le modèle de langage n'écrit que les répliques, et seulement s'il est réglé
// dans .env. Sinon, /api/status répond detective: false et le navigateur garde son moteur hors ligne.
const llm = resolveProvider(process.env)
const LLM_ON = llm.kind !== 'off'

function detectiveWriter() {
  if (llm.kind === 'chat') return chatWriter(llm)
  if (llm.kind !== 'anthropic') return null
  // le client lit lui-même ANTHROPIC_API_KEY (ou la connexion « ant auth login » de cette machine)
  const anthropic = new Anthropic()
  return anthropicWriter({ model: llm.model, create: (params) => anthropic.beta.messages.create(params, { timeout: TIMEOUT_MS, maxRetries: 0 }) })
}

const voice = createHandler({
  hasKey: Boolean(KEY),
  status: () => ({ elevenlabs: Boolean(KEY), voice: VOICE, voiceName, model: MODEL, detective: LLM_ON, detectiveModel: llm.model ?? null, detectiveVia: llm.via ?? null }),
  synthesize,
})
const handler = createDetectiveHandler({ enabled: LLM_ON, write: detectiveWriter(), next: voice })

// 127.0.0.1 uniquement : personne d'autre sur le réseau ne peut utiliser votre clé.
http.createServer(handler).listen(PORT, '127.0.0.1', () => {
  console.log(
    KEY
      ? `[voix] ElevenLabs actif (voix ${voiceName} ${VOICE}, modèle ${MODEL}) sur http://127.0.0.1:${PORT}`
      : `[voix] Pas de clé ELEVENLABS_API_KEY : voix du navigateur utilisée en secours (voir .env.example)`,
  )
  console.log(
    LLM_ON
      ? `[détective] répliques écrites par ${llm.model} (${llm.via}) ; score et verdict restent calculés dans le navigateur`
      : `[détective] ${llm.problem ?? 'Aucun modèle de langage réglé'} : moteur hors ligne du navigateur (voir .env.example)`,
  )
})
