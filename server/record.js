// Enregistrement des répliques du guide (npm run voix) : logique sans effet de bord, testable sans Piper ni disque.
// Le câblage (Piper, ffmpeg, fichiers) est dans server/record-cli.js.
import crypto from 'node:crypto'
import { voiceKey } from '../src/data/script.js'

/** Voix Piper du guide : un homme, français, sous licence libre (CC BY-SA 4.0, créditée dans l'interface). */
export const VOICE = { id: 'fr_FR-upmc-medium', speaker: 1, name: 'Pierre' }

const NUMBERS = { I: 'un', II: 'deux', III: 'trois', IV: 'quatre', V: 'cinq', VI: 'six', VII: 'sept', VIII: 'huit', IX: 'neuf', X: 'dix' }

/**
 * Ce que la synthèse lit mal, et comment le lui écrire. Seul le son change : le texte affiché reste intact.
 * Chaque ligne a été vérifiée sur les phonèmes produits par Piper (sigles épelés à tort, symboles ignorés).
 */
export const LEXICON = [
  [/^Salle ([IVX]+)\./, (_, n) => `Salle ${NUMBERS[n] ?? n}.`],
  [/…\s*/g, ', '], // sans cela, les deux mots autour des points de suspension sont collés
  [/\bIA\b/g, 'i a'], // en minuscules : « L’I A » en début de phrase serait lu « L apostrophe I A »
  [/\bARN\b/g, 'A R N'],
  [/\bEPFL\b/g, 'E.P.F.L.'],
  [/\bITER\b/g, 'Itèr'],
  [/\bTED\b/g, 'Ted'],
  [/\bLED\b/g, 'led'],
  [/\bCRISPR-Cas9\b/g, 'crispeur cass 9'],
  [/\bCRISPR\b/g, 'crispeur'],
  [/\b37ᵉ/g, 'trente-septième'],
  [/\bkm\/h\b/g, 'kilomètres à l’heure'],
  // noms propres que la voix française écorche le plus
  [/\bKatalin\b/g, 'Katalinn'],
  [/\bKoller\b/g, 'Kolèr'],
  [/\bJumper\b/g, 'Djeumpeur'],
  [/\bSutskever\b/g, 'Soutskévère'],
  [/\bGert-Jan\b/g, 'Guèrt-Yann'],
]

/** Texte confié à la synthèse pour une réplique. */
export const sayable = (text) => LEXICON.reduce((t, [from, to]) => t.replace(from, to), text)

/** Nom du fichier d'une réplique : change avec la voix ou la prononciation, donc jamais de cache périmé. */
export function fileOf(text, voice = VOICE) {
  const hash = crypto.createHash('sha256').update(`${voice.id}#${voice.speaker}|${sayable(text)}`).digest('hex')
  return `${hash.slice(0, 16)}.mp3`
}

/**
 * Compare les répliques aux fichiers présents.
 * Retourne le catalogue (clé → fichier), les enregistrements à faire et les fichiers devenus inutiles.
 */
export function plan(lines, files, voice = VOICE) {
  const have = new Set(files)
  const catalog = {}
  const todo = []
  for (const text of lines) {
    const file = fileOf(text, voice)
    const key = voiceKey(text)
    if (catalog[key] && catalog[key] !== file) throw new Error(`deux répliques ont la même clé ${key}`)
    if (!catalog[key] && !have.has(file)) todo.push({ text, file })
    catalog[key] = file
  }
  const used = new Set(Object.values(catalog))
  const stale = files.filter((f) => f.endsWith('.mp3') && !used.has(f))
  return { catalog, todo, stale }
}

/** Lance `job` sur chaque élément, `limit` à la fois. */
export async function pool(items, limit, job) {
  let next = 0
  const worker = async () => {
    while (next < items.length) await job(items[next++])
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

/**
 * Enregistre ce qui manque, retire ce qui ne sert plus, puis écrit le catalogue.
 * deps : { list(), synth(texte, fichier), remove(fichier), write(catalogue), log, jobs }
 * check : ne touche à rien et signale seulement ce qu'il faudrait faire.
 */
export async function record(lines, { list, synth, remove, write, log = console.log, jobs = 4 }, { check = false } = {}) {
  const { catalog, todo, stale } = plan(lines, await list())
  log(`[voix] ${lines.length} répliques : ${todo.length} à enregistrer, ${stale.length} fichier(s) à retirer`)
  if (check) return { ok: !todo.length && !stale.length, todo, stale }
  let done = 0
  await pool(todo, jobs, async ({ text, file }) => {
    await synth(sayable(text), file)
    log(`[voix] ${++done}/${todo.length} ${file} « ${text.slice(0, 48)}… »`)
  })
  for (const file of stale) await remove(file)
  await write({ voice: `${VOICE.id}#${VOICE.name}`, lines: catalog })
  return { ok: true, todo, stale }
}
