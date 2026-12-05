// Trois parties types du détective, rejouées de bout en bout avec un hasard et des mesures fixés :
// un humain qui tape, des réponses façon IA collées d'un bloc, et une sortie à la question 2.
// Leur transcription est celle de la fiche du défi (docs/defis/chatbot-detective.md) : ce test la produit.

import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_REPLIES, MIN_REPLIES, createInterrogation } from '../src/chatbot/engine'
import { DETECTIVE_NAME, EXIT_LINE } from '../src/chatbot/questions'
import { answerOf, rngOf } from './fixtures/chatbot'

const ANSWER = { humain: answerOf.human, ia: answerOf.bot }

/** Joue une partie ; `quitAt` = numéro de la question à laquelle le visiteur clique sur Quitter. */
async function play(profile, seed, quitAt = Infinity) {
  const game = createInterrogation({ rng: rngOf(seed) })
  let st = game.start()
  while (st.phase === 'question') {
    if (st.count + 1 === quitAt) {
      const before = st.messages
      game.quit()
      return { st: game.getState(), messages: [...before, { from: 'visitor', text: '(clique sur « Quitter »)', kind: 'quit' }, ...game.getState().messages] }
    }
    const [text, m] = ANSWER[profile](st.question)
    st = await game.answer(text, m)
  }
  return { st, messages: st.messages }
}

/** Transcription en Markdown, avec les noms affichés dans le fil (« Inspectrice Kessler », « Vous »). */
function render(messages) {
  return messages
    .map((m) => {
      const who = m.from === 'bot' ? DETECTIVE_NAME : 'Vous'
      const text = m.kind === 'quit' ? `*${m.text}*` : m.text.replace(/\n+/g, ' / ')
      return `> **${who}** : ${text}`
    })
    .join('\n>\n')
}

/** Les trois parties de la fiche : graines fixées une fois pour toutes. */
async function transcripts() {
  const humain = await play('humain', 2026)
  const ia = await play('ia', 2026)
  const sortie = await play('humain', 46, 2)
  return { humain, ia, sortie }
}

const DOC = resolve(process.cwd(), 'docs/defis/chatbot-detective.md') // vitest tourne à la racine du dépôt
const block = (k) => new RegExp(`(<!-- transcription:${k} -->\\n)([\\s\\S]*?)(<!-- /transcription -->)`)

afterEach(() => vi.unstubAllGlobals())

describe('détective : trois parties types rejouées de bout en bout', () => {
  it('humain : verdict HUMAIN, argumenté, entre 5 et 8 réponses', async () => {
    const { humain } = await transcripts()
    const v = humain.st.verdict
    expect(humain.st.phase).toBe('verdict')
    expect(v.verdict).toBe('humain')
    expect(v.confiance).toBeGreaterThan(70)
    expect(humain.st.count).toBeGreaterThanOrEqual(MIN_REPLIES)
    expect(humain.st.count).toBeLessThanOrEqual(MAX_REPLIES)
    expect(v.raisons).toHaveLength(3)
    expect(humain.messages.at(-1).kind).toBe('verdict')
  })

  it('réponses façon IA collées : verdict IA, collage ou vitesse cités', async () => {
    const { ia } = await transcripts()
    const v = ia.st.verdict
    expect(v.verdict).toBe('ia')
    expect(v.confiance).toBeGreaterThan(80)
    expect(v.raisons.some((r) => ['collage', 'vitesse'].includes(r.signal))).toBe(true)
  })

  it('sortie à la question 2 : ligne de sortie, aucun verdict, rien de conservé', async () => {
    const { sortie } = await transcripts()
    expect(sortie.st.phase).toBe('quit')
    expect(sortie.st.verdict).toBeNull()
    expect(sortie.st.count).toBe(0)
    expect(sortie.messages.filter((m) => m.kind === 'reply')).toHaveLength(1)
    expect(sortie.messages.at(-1).text).toBe(EXIT_LINE)
  })

  it('une partie est reproductible, et hors ligne elle n’appelle jamais le réseau', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const a = await transcripts()
    const b = await transcripts()
    for (const k of ['humain', 'ia', 'sortie']) expect(render(a[k].messages)).toBe(render(b[k].messages))
    expect(fetch).not.toHaveBeenCalled()
  })

  it('la fiche du défi contient exactement ces trois transcriptions', async () => {
    const parts = await transcripts()
    let doc = readFileSync(DOC, 'utf8')
    // régénération volontaire après un changement de gabarit : TRANSCRIPTS=write npx vitest run tests/chatbot-transcripts.test.js
    if (process.env.TRANSCRIPTS === 'write') {
      for (const k of ['humain', 'ia', 'sortie']) doc = doc.replace(block(k), (_, open, _old, close) => `${open}${render(parts[k].messages)}\n${close}`)
      writeFileSync(DOC, doc)
    }
    for (const k of ['humain', 'ia', 'sortie']) {
      const found = doc.match(block(k))
      expect(found, `bloc « ${k} » absent de la fiche`).not.toBeNull()
      expect(found[2]).toBe(`${render(parts[k].messages)}\n`)
    }
  })

  it('la transcription garde les noms du fil et met chaque réplique sur une ligne', () => {
    const md = render([
      { from: 'bot', text: 'Bonjour', kind: 'intro' },
      { from: 'visitor', text: 'Un\n\ndeux', kind: 'reply' },
      { from: 'visitor', text: '(clique sur « Quitter »)', kind: 'quit' },
    ])
    expect(md).toBe(`> **${DETECTIVE_NAME}** : Bonjour\n>\n> **Vous** : Un / deux\n>\n> **Vous** : *(clique sur « Quitter »)*`)
  })
})
