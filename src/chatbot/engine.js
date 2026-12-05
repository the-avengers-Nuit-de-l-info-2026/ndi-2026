// Machine à états de l'interrogatoire « Humain ou IA ? » : intro → 5 à 8 réponses → verdict argumenté.
// Tout tourne dans le navigateur. Rien n'est enregistré ni envoyé : l'état vit le temps de la partie.

import { EXIT_LINE, INTENTS, INTRO, STUBBORN, UNRELIABLE_NOTE, VERDICT_LABELS, chooseQuestion, pick } from './questions'
import { aside, isValidReply, leadObservation, localProvider, safeProvider } from './provider'
import { WEIGHTS, analyse, assess, quoteOf } from './signals'

export const MIN_REPLIES = 5
export const MAX_REPLIES = 8
export const MAX_CHARS = 500
/** Entre 5 et 7 réponses, le verdict tombe dès que la confiance atteint ce seuil (en %). */
export const CONFIDENCE_STOP = 80

const cleanMetrics = (m = {}) => ({
  ms: Number.isFinite(m.ms) && m.ms > 0 ? m.ms : 0,
  keys: Number.isFinite(m.keys) ? Math.max(0, m.keys) : undefined,
  fixes: Number.isFinite(m.fixes) ? Math.max(0, m.fixes) : 0,
  pasted: m.pasted === true,
  reliable: m.reliable !== false,
})

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)
const strength = (o) => Math.abs(o.v) * WEIGHTS[o.signal]

/** Choisit jusqu'à `max` indices, les plus forts d'abord, en variant les signaux puis les réponses. */
function spread(obs, max) {
  const sorted = [...obs].sort((a, b) => strength(b) - strength(a))
  const chosen = []
  const take = (ok) => {
    for (const o of sorted) {
      if (chosen.length >= max) return
      if (!chosen.includes(o) && ok(o)) chosen.push(o)
    }
  }
  take((o) => !chosen.some((c) => c.signal === o.signal || c.reply === o.reply))
  take((o) => !chosen.some((c) => c.signal === o.signal))
  take(() => true)
  return chosen
}

/**
 * Construit le verdict argumenté : verdict, confiance (jamais plus de 95), trois raisons qui citent
 * chacune une réponse du visiteur, et un doute avoué (l'indice le plus fort dans l'autre sens).
 */
export function buildVerdict(report, replies) {
  const { verdict, confiance } = report
  // citation : les mots de la réponse qui ont déclenché l'indice, sinon son début (toujours un passage exact)
  const quote = (n, hit) => quoteOf(replies[n - 1].text, hit)
  const side = verdict === 'ia' ? 1 : -1
  const leans = (o) => (o.v > 0 ? 'machine' : 'humain')
  const undecided = verdict === 'indecis'

  const reason = (o) => ({
    reponse: o.reply,
    citation: quote(o.reply, o.hit),
    indice: undecided ? `${cap(o.fact)} (penche ${leans(o)})` : cap(o.fact),
    signal: o.signal,
    hit: o.hit, // mots déclencheurs « à plat », que la citation contient
  })
  const pool = undecided ? report.obs : report.obs.filter((o) => o.v * side > 0)
  const raisons = spread(pool, 3).map(reason)
  // toujours trois raisons : à défaut d'indice, un constat chiffré sur une réponse pas encore citée
  for (const r of [...replies].reverse()) {
    if (raisons.length >= 3) break
    if (raisons.some((x) => x.reponse === r.n)) continue
    raisons.push({ reponse: r.n, citation: quote(r.n), indice: `${r.text.length} caractères, rien de décisif dans un sens ou dans l’autre`, signal: null })
  }

  const against = undecided ? [] : spread(report.obs.filter((o) => o.v * side < 0), 1)
  const left = 100 - confiance
  let doute
  if (undecided) {
    const ai = report.obs.filter((o) => o.v > 0).length
    const human = report.obs.filter((o) => o.v < 0).length
    doute = `Mes indices se contredisent : ${ai} penche${ai > 1 ? 'nt' : ''} côté machine, ${human} côté humain. Je préfère l’avouer que trancher au hasard.`
  } else if (against.length) {
    const o = against[0]
    doute = `Je peux me tromper, il me reste ${left} % de doute. Votre réponse ${o.reply} (« ${quote(o.reply, o.hit)} ») plaide pour l’autre camp : ${o.fact}.`
  } else {
    doute = `Je peux me tromper, il me reste ${left} % de doute. Je n’ai trouvé aucun indice contraire, et c’est ce qui me gêne : une enquête sans fausse note, ça n’existe pas.`
  }

  return { verdict, label: VERDICT_LABELS[verdict], confiance, raisons, doute, chute: '', reponses: replies.length }
}

/** Le verdict en une seule réplique (fil de la conversation, lecteur d'écran, voix). */
export function verdictText(v) {
  const reasons = v.raisons.map((r) => `Réponse ${r.reponse}, « ${r.citation} » : ${r.indice.charAt(0).toLowerCase()}${r.indice.slice(1)}.`).join(' ')
  return `${v.chute} Confiance : ${v.confiance} %. Mes trois raisons. ${reasons} ${v.doute}`
}

/**
 * Crée une partie.
 * @param {object} [options]
 * @param {object} [options.replyProvider] fournisseur de répliques (voir provider.js) ; local par défaut
 * @param {() => number} [options.rng] générateur aléatoire (injecté dans les tests)
 * @param {number} [options.timeoutMs] délai accordé à un fournisseur distant avant le repli local
 */
export function createInterrogation({ replyProvider = localProvider, rng = Math.random, timeoutMs = 6000 } = {}) {
  const provider = safeProvider(replyProvider, { timeoutMs })
  const offline = safeProvider(localProvider)
  const used = new Set()
  const s = { phase: 'intro', replies: [], question: null, messages: [], verdict: null, busy: false, warned: false, remote: false }
  // un fournisseur distant vérifie pendant l'intro s'il est joignable ; sinon la partie se joue hors ligne
  const external = replyProvider !== localProvider
  if (external) Promise.resolve().then(() => replyProvider?.prepare?.()).catch(() => {})
  const voice = () => (s.remote ? provider : offline)

  const say = (from, text, kind) => s.messages.push({ id: s.messages.length, from, text, kind })
  say('bot', pick(INTRO, rng), 'intro')

  const ask = () => {
    s.question = chooseQuestion({ replies: s.replies, bySignal: assess(s.replies).bySignal, rng })
    say('bot', s.question.text, 'question')
  }

  const getState = () => ({
    phase: s.phase,
    messages: [...s.messages],
    count: s.replies.length,
    min: MIN_REPLIES,
    max: MAX_REPLIES,
    question: s.question,
    verdict: s.verdict,
    busy: s.busy,
    provider: provider.name,
    remote: s.remote,
  })

  return {
    getState,

    /** Le visiteur accepte : première question. */
    start() {
      if (s.phase !== 'intro') return getState()
      s.phase = 'question'
      // le choix se fait une fois, ici : une partie ne change pas de plume en cours de route
      s.remote = external && replyProvider?.ready !== false
      // si les réponses quittent le navigateur, l'inspectrice le dit avant la première question
      if (s.remote && isValidReply(replyProvider?.notice)) say('bot', replyProvider.notice.trim(), 'note')
      ask()
      return getState()
    },

    /**
     * Réponse du visiteur. Une réponse vide n'est pas comptée ; au-delà de 500 caractères, elle est coupée.
     * `metrics` = { ms, keys, fixes, pasted, reliable } : des nombres agrégés, jamais les touches.
     */
    async answer(raw, metrics) {
      const text = String(raw ?? '').trim().slice(0, MAX_CHARS)
      if (s.phase !== 'question' || s.busy || !text) return getState()

      const reply = { n: s.replies.length + 1, question: s.question, text, metrics: cleanMetrics(metrics) }
      Object.assign(reply, analyse(reply, s.replies))
      const previous = [...s.replies]
      s.replies.push(reply)
      say('visitor', text, 'reply')

      const report = assess(s.replies)
      const done = reply.n >= MAX_REPLIES || (reply.n >= MIN_REPLIES && report.confiance >= CONFIDENCE_STOP)
      const lead = leadObservation(reply, INTENTS.find((i) => i.id === s.question.intent)?.signal)
      const ctx = { reply, previous, lead, report, rng, used, history: s.replies.map((r) => ({ question: r.question.text, answer: r.text })) }

      s.busy = true
      const reaction = await voice().reaction(ctx)
      if (s.phase !== 'question') return getState() // le visiteur est parti pendant l'attente
      say('bot', reaction, 'reaction')
      if (!reply.metrics.reliable && !s.warned) {
        s.warned = true
        say('bot', UNRELIABLE_NOTE, 'note')
      }

      if (done) {
        const verdict = buildVerdict(report, s.replies)
        verdict.chute = await voice().punchline({ ...ctx, verdict })
        if (s.phase !== 'question') return getState()
        s.verdict = verdict
        s.question = null
        s.phase = 'verdict'
        say('bot', verdictText(verdict), 'verdict')
      } else {
        const stubborn = reply.n >= MIN_REPLIES
        if (reply.n === 3 || stubborn) say('bot', (stubborn ? STUBBORN + ' ' : '') + aside(report, rng), 'aside')
        ask()
      }
      s.busy = false
      return getState()
    },

    /** Quitter à tout moment : ligne de sortie, aucun verdict forcé, et rien n'est conservé. */
    quit() {
      s.phase = 'quit'
      s.replies = []
      s.question = null
      s.verdict = null
      s.busy = false
      s.messages = []
      say('bot', EXIT_LINE, 'exit')
      return EXIT_LINE
    },
  }
}
