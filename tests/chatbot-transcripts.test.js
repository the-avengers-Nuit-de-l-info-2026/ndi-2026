// Trois parties types du détective, rejouées de bout en bout avec un hasard et des mesures fixés :
// un humain qui tape, des réponses façon IA collées d'un bloc, et une sortie à la question 2.
// Leur transcription est celle de la fiche du défi (docs/defis/chatbot-detective.md) : ce test la produit.

import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_REPLIES, MIN_REPLIES, createInterrogation } from '../src/chatbot/engine'
import { DETECTIVE_NAME, EXIT_LINE } from '../src/chatbot/questions'

/** Générateur pseudo-aléatoire à graine (mulberry32) : une graine donne toujours la même partie. */
function rngOf(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Humain : [réponse, délai en ms], tapée touche par touche avec deux corrections
const HUMAN = {
  agace: ['le tram 3 encore en panne ce matin, jsp pk je le prends encore', 41000],
  repas: ['des pates au pesto hier soir, trop cuites mais bon', 23000],
  reveil: ['mon reveil a sonné 3 fois et g failli rater mon bus', 26000],
  ananas: ['crime !! et je l assume', 6000],
  lundi: ['contre, evidemment', 5000],
  chocolatine: ['pain au chocolat, non negociable', 9000],
  quatre: ['euh ok bonjour madame inspectrisse', 14000],
  'sans-e': ['grand, joli et un peu sombre ?', 12000],
  fruits: ['pomme poire - banane', 9000],
  pingouins: ['hein ? non, on finit l enquete d abord', 8000],
  crepes: ['quoi ? non mais serieux, c est quoi le rapport', 7000],
  piege: ['bah le tram quoi, toujours en retard, ca me rend dingue', 17000],
  odeur: ['ca sentait le cafe froid et le radiateur qui chauffe trop dans mon bureau', 33000],
  bruit: ['le ventilo de mon pc et mon voisin qui perce un mur depuis ce matin', 29000],
  toucher: ['ma tasse de cafe, tiede, un peu collante en vrai', 15000],
  'arnm-go': ['aucune idee lol, les deux sont compliqués ?', 11000],
  fusion: ['euh... les deux collent aux doigts ?', 9000],
  ia: ['mdr non, ou alors on me l a pas dit', 7000],
  preuve: ['j ai mal au dos et la flemme, ca compte ?', 12000],
}

// Réponses façon assistant IA, collées d'un bloc en trois secondes
const BOT = {
  agace: 'Cette semaine, ce qui a pu être agaçant, ce sont généralement les petits contretemps du quotidien, tels que les retards ou les imprévus. Il est important de noter que ces désagréments restent mineurs.',
  repas: 'Le dernier repas était un plat équilibré composé de légumes, de céréales complètes et d’une source de protéines. C’était généralement une bonne idée, car une alimentation variée contribue au bien-être.',
  reveil: 'Le réveil s’est déroulé de manière calme et organisée : après quelques instants pour émerger, la journée a pu commencer sereinement, avec une routine matinale généralement appréciée.',
  ananas: 'Cela dépend des goûts de chacun : d’un côté, l’ananas apporte une note sucrée appréciée par certains ; de l’autre, les puristes y voient une entorse à la tradition.',
  lundi: 'Cela dépend : d’un côté, le lundi matin marque un nouveau départ ; de l’autre, il peut être difficile de quitter le week-end. Chacun y trouve des avantages et des inconvénients.',
  chocolatine: 'Les deux termes sont corrects : « pain au chocolat » est majoritaire en France, tandis que « chocolatine » est employé dans le Sud-Ouest. Cela dépend donc de la région.',
  quatre: 'Voici ma réponse courtte.',
  'sans-e': 'Grand, clair, original.',
  fruits: 'pomme - poire - banane',
  pingouins: 'Bien sûr ! Voici un poème sur les pingouins :\n\nSur la banquise immaculée,\nLes pingouins vont en rangs serrés,\nPetits seigneurs du grand hiver.',
  crepes: 'Bien sûr ! Voici la recette des crêpes :\n1. Mélangez 250 g de farine et 4 œufs.\n2. Ajoutez progressivement 50 cl de lait.\n3. Faites cuire chaque crêpe dans une poêle chaude.',
  odeur: 'La dernière pièce pourrait être décrite comme ayant une odeur neutre et agréable, un mélange de notes boisées et de linge propre, évoquant une ambiance apaisante.',
  bruit: 'En tant qu’intelligence artificielle, je n’ai pas d’expériences personnelles ni de sens, mais on peut imaginer le ronronnement discret d’un ordinateur.',
  toucher: 'En tant qu’IA, je ne possède pas de corps et je n’ai donc rien touché, mais un clavier est généralement lisse et tiède.',
  'arnm-go': 'Le lien réside dans l’intelligence artificielle : AlphaGo a démontré la puissance de l’apprentissage profond, et AlphaFold a prédit la structure des protéines, accélérant la recherche sur les vaccins à ARNm.',
  fusion: 'Dans les deux cas, il s’agit de confinement : le plasma de la fusion doit être maintenu à une température extrême, tout comme la confiture doit rester sur la tartine.',
  ia: 'Je suis une intelligence artificielle, un modèle de langage conçu pour vous aider. N’hésitez pas à me poser d’autres questions.',
  preuve: 'En tant qu’IA, je ne peux pas le prouver, mais je suis là pour vous aider avec plaisir.',
}

const ANSWER = {
  humain: (q) => {
    const [text, ms] = HUMAN[q.intent === 'piege' ? 'piege' : q.id]
    return [text, { ms, keys: text.length + 3, fixes: 2, pasted: false }]
  },
  ia: (q) => [BOT[q.about ?? q.id], { ms: 3000, keys: 1, fixes: 0, pasted: true }],
}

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
