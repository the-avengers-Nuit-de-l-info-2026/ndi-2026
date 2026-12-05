// npm run voix : enregistre dans public/voice/ les répliques du guide qui manquent (Piper puis ffmpeg).
// npm run voix:check : dit seulement ce qui manque, sans rien écrire (code de sortie 1 s'il manque quelque chose).
// Prérequis : ffmpeg et `pip install piper-tts`. PIPER_PYTHON désigne le Python où Piper est installé.
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { runnerImport } from 'vite'

const run = promisify(execFile)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'public/voice')
const MODELS = path.join(ROOT, 'server/.cache/piper')
const PYTHON = process.env.PIPER_PYTHON || 'python3'

// Le contenu du musée s'importe sans extension (résolution de Vite) : on le charge donc par Vite.
const load = async (file) => (await runnerImport(path.join(ROOT, file), { root: ROOT, logLevel: 'error' })).module
const { voiceLines } = await load('src/data/voice.js')
const { VOICE, record } = await load('server/record.js')

const model = path.join(MODELS, `${VOICE.id}.onnx`)
const check = process.argv.includes('--check')

async function synth(text, file) {
  const wav = path.join(os.tmpdir(), `${file}.wav`)
  await run(PYTHON, ['-m', 'piper', '-m', model, '-s', String(VOICE.speaker), '--sentence-silence', '0.25', '-f', wav, '--', text])
  // mp3 mono 32 kbit/s : lisible partout (Safari compris), environ 4 ko par seconde de voix
  await run('ffmpeg', ['-v', 'error', '-y', '-i', wav, '-ac', '1', '-codec:a', 'libmp3lame', '-b:a', '32k', path.join(OUT, file)])
  await fs.rm(wav)
}

if (!check) {
  await fs.mkdir(OUT, { recursive: true })
  await fs.mkdir(MODELS, { recursive: true })
  const ready = await fs.access(model).then(() => true, () => false)
  if (!ready) await run(PYTHON, ['-m', 'piper.download_voices', VOICE.id, '--data-dir', MODELS])
}

const { ok } = await record(
  voiceLines(),
  {
    list: () => fs.readdir(OUT).catch(() => []),
    synth,
    remove: (file) => fs.rm(path.join(OUT, file)),
    write: (catalog) => fs.writeFile(path.join(OUT, 'index.json'), `${JSON.stringify(catalog, null, 1)}\n`),
    jobs: os.availableParallelism(),
  },
  { check },
)
if (!ok) process.exitCode = 1
