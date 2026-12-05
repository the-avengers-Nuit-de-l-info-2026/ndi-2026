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

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
const decimal = (x) => x.toFixed(1).replace('.', ',')
const camp = (lean) => (lean > 0 ? 'machine' : 'humain')

/**
 * Indices faibles, mesurés sur toute la partie et triés du plus net au moins net : la longueur de chaque
 * réponse et, quand la mesure est fiable, son rythme de frappe, comparés à la moyenne du visiteur.
 * Plus long ou plus rapide que d'habitude penche machine (lean +1), l'inverse penche humain (lean −1).
 */
export function weakClues(replies) {
  const clues = []
  const avgLen = mean(replies.map((r) => r.text.length))
  for (const r of replies) {
    const d = (r.text.length - avgLen) / avgLen
    const pct = Math.round(Math.abs(d) * 100)
    const more = d > 0 ? 'plus' : 'moins'
    const fact = pct ? `${r.text.length} caractères, ${pct} % de ${more} que la moyenne de vos réponses` : `${r.text.length} caractères, pile la longueur moyenne de vos réponses`
    clues.push({ reply: r.n, signal: 'longueur', lean: pct ? Math.sign(d) : 0, net: Math.abs(d), fact })
  }
  const timed = replies.filter((r) => r.metrics.reliable && r.metrics.ms > 0)
  if (timed.length < 2) return clues.sort((a, b) => b.net - a.net)
  const cps = (r) => r.text.length / (r.metrics.ms / 1000)
  const avgCps = mean(timed.map(cps))
  for (const r of timed) {
    const d = (cps(r) - avgCps) / avgCps
    const pct = Math.round(Math.abs(d) * 100)
    const pace = d > 0 ? 'plus vite' : 'moins vite'
    if (pct) clues.push({ reply: r.n, signal: 'rythme', lean: Math.sign(d), net: Math.abs(d), fact: `${decimal(cps(r))} caractères par seconde, ${pct} % ${pace} que votre moyenne` })
  }
  return clues.sort((a, b) => b.net - a.net)
}

const plural = (k, mark = 's') => (k > 1 ? mark : '')
/** Nombre d'indices qui penchent de chaque côté. */
const sides = (obs) => ({ ai: obs.filter((o) => o.v > 0).length, human: obs.filter((o) => o.v < 0).length })

/** Raison tirée d'un indice faible (longueur ou rythme d'une réponse). */
function weakReason(c, quote, undecided) {
  const tag = undecided && c.lean ? ` (penche ${camp(c.lean)})` : ''
  return { reponse: c.reply, citation: quote(c.reply), indice: `Indice faible : ${c.fact}${tag}`, signal: c.signal }
}

/** Raison « vue d'ensemble » : le décompte des indices, qui cite la réponse de l'indice le plus fort. */
function overview({ ai, human }, top, side, undecided, quote, last) {
  const n = top?.reply ?? last
  const k = side > 0 ? ai : human
  const indice = undecided
    ? `Vue d’ensemble : ${ai} indice${plural(ai)} côté machine, ${human} côté humain`
    : `Vue d’ensemble : ${k} indice${plural(k)} sur ${ai + human} penche${plural(k, 'nt')} côté ${camp(side)}`
  return { reponse: n, citation: quote(n, top?.hit), indice, signal: null }
}

/**
 * Complète les raisons jusqu'à trois, pour qu'elles argumentent toutes : l'indice faible le plus net du bon côté
 * (sur une réponse pas encore citée d'abord), puis une vue d'ensemble, et en dernier recours les indices faibles restants.
 */
function fillReasons(raisons, { replies, report, pool, side, undecided, quote }) {
  const lean = undecided ? 0 : side
  const fits = (c) => c.lean !== 0 && (lean === 0 || c.lean === lean)
  const cited = (c) => raisons.some((x) => x.reponse === c.reply)
  const clues = weakClues(replies)
  const add = (list) => list.slice(0, Math.max(0, 3 - raisons.length)).forEach((c) => raisons.push(weakReason(c, quote, undecided)))
  add([...clues.filter((c) => fits(c) && !cited(c)), ...clues.filter((c) => fits(c) && cited(c))])
  if (raisons.length < 3) raisons.push(overview(sides(report.obs), spread(undecided ? report.obs : pool, 1)[0], side, undecided, quote, replies.length))
  add(clues.filter((c) => !fits(c)))
  return raisons
}

/** Doute d'un verdict tranché : l'indice contraire le plus fort, ou l'aveu qu'il n'y en a pas. */
function decidedDoubt(report, side, quote) {
  const left = 100 - report.confiance
  const o = spread(report.obs.filter((x) => x.v * side < 0), 1)[0]
  if (!o) return `Je peux me tromper, il me reste ${left} % de doute. Je n’ai trouvé aucun indice contraire, et c’est ce qui me gêne : une enquête sans fausse note, ça n’existe pas.`
  return `Je peux me tromper, il me reste ${left} % de doute. Votre réponse ${o.reply} (« ${quote(o.reply, o.hit)} ») plaide pour l’autre camp : ${o.fact}.`
}

/**
 * Doute d'un verdict indécis : il dit de quel côté il penche à peine et cite l'indice contraire le plus fort ;
 * sans indice contraire, il le dit ; sans indice du tout, aussi.
 */
function undecidedDoubt(report, quote) {
  const { ai, human } = sides(report.obs)
  if (!ai && !human) return 'Je peux me tromper : je n’ai relevé aucun indice net, ni d’un côté ni de l’autre. Je préfère l’avouer que trancher au hasard.'
  if (!ai || !human) {
    const k = ai || human
    return `Je peux me tromper : ${k} indice${plural(k)} penche${plural(k, 'nt')} côté ${camp(ai ? 1 : -1)}, sans aucun indice contraire, mais c’est trop peu pour trancher.`
  }
  const head = `Mes indices se contredisent : ${ai} penche${plural(ai, 'nt')} côté machine, ${human} côté humain.`
  const tilt = Math.sign(report.score ?? report.obs.reduce((a, o) => a + o.v * WEIGHTS[o.signal], 0))
  if (!tilt) return `${head} Ils s’annulent exactement. Je préfère l’avouer que trancher au hasard.`
  const o = spread(report.obs.filter((x) => x.v * tilt < 0), 1)[0]
  return `${head} Je penche à peine côté ${camp(tilt)}, mais votre réponse ${o.reply} (« ${quote(o.reply, o.hit)} ») plaide pour l’autre camp : ${o.fact}. Je préfère l’avouer que trancher au hasard.`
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
  const undecided = verdict === 'indecis'
  const reason = (o) => ({
    reponse: o.reply,
    citation: quote(o.reply, o.hit),
    indice: undecided ? `${cap(o.fact)} (penche ${camp(o.v)})` : cap(o.fact),
    signal: o.signal,
    hit: o.hit, // mots déclencheurs « à plat », que la citation contient
  })
  const pool = undecided ? report.obs : report.obs.filter((o) => o.v * side > 0)
  const raisons = fillReasons(spread(pool, 3).map(reason), { replies, report, pool, side, undecided, quote })
  const doute = undecided ? undecidedDoubt(report, quote) : decidedDoubt(report, side, quote)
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
