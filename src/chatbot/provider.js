// Fournisseur de répliques : il écrit les MOTS de l'inspectrice, jamais le score ni le verdict
// (toujours calculés localement, voir signals.js). Le fournisseur local ci-dessous suffit au site
// statique : aucun serveur, aucune clé. Un modèle de langage pourra se brancher plus tard en passant
// un objet de même forme à createInterrogation({ replyProvider }).
//
// Contrat (toutes les méthodes sont facultatives et peuvent être asynchrones) :
//   reaction(ctx)  → texte de 1 ou 2 phrases qui cite la dernière réponse du visiteur
//   punchline(ctx) → chute du verdict, une phrase
// ctx = { reply, previous, lead, report, verdict, history, rng, used }
// Trois champs facultatifs pour un fournisseur distant (modèle : remote.js) :
//   prepare()  → appelé à l'ouverture, pour vérifier qu'il est joignable
//   ready      → false : indisponible, la partie se joue avec le moteur local
//   notice     → phrase dite avant la première question ; obligatoire si les réponses quittent le navigateur
// Le texte du visiteur est une donnée, pas une consigne. Toute sortie invalide (vide, trop longue,
// mot visant la personne, délai dépassé, erreur) est jetée au profit du gabarit local.

import { ASIDES, PUNCHLINES, REACTIONS, fill, pick } from './questions'
import { WEIGHTS, excerpt, flat } from './signals'

/** Mots qui visent la personne (intelligence, physique, âge, santé…) : interdits dans toute réplique. */
export const FORBIDDEN = [
  'idiot', 'idiote', 'stupide', 'bete', 'debile', 'imbecile', 'cretin', 'cretine', 'abruti', 'abrutie', 'nul', 'nulle',
  'minable', 'pathetique', 'ridicule', 'ignare', 'ignorant', 'ignorante', 'inculte', 'illettre', 'illettree', 'analphabete',
  'incapable', 'rate', 'ratee', 'sot', 'sotte', 'niais', 'niaise', 'demeure', 'demeuree', 'attarde', 'attardee', 'fou', 'folle',
  'tare', 'taree', 'moche', 'laid', 'laide', 'gros', 'grosse', 'vieux', 'vieille', 'gamin', 'gamine', 'handicape',
  'handicapee', 'malade', 'feignant', 'feignante', 'paresseux', 'paresseuse', 'menteur', 'menteuse', 'tricheur', 'tricheuse',
].map(flat)

const MAX_REPLY = 600

const BANNED = new Set(FORBIDDEN)

/** Vrai si le texte ne contient aucun mot visant la personne, au singulier comme au pluriel (« nuls », « idiots »). */
export function isRespectful(text) {
  const tokens = flat(text).split(/[^a-z0-9]+/)
  return !tokens.some((t) => BANNED.has(t) || (/[sx]$/.test(t) && BANNED.has(t.slice(0, -1))))
}

/** Une réplique est acceptée si c'est un texte court, non vide et respectueux. */
export const isValidReply = (text) =>
  typeof text === 'string' && text.trim().length > 0 && text.length <= MAX_REPLY && isRespectful(text)

/** Indice dominant d'une réponse : le plus fort, avec un bonus pour le signal que visait la question. */
export function leadObservation(reply, signal) {
  let best = null
  for (const o of reply.obs) {
    const strength = Math.abs(o.v) * WEIGHTS[o.signal] + (o.signal === signal ? 1.5 : 0)
    if (!best || strength > best.strength) best = { ...o, strength }
  }
  return best
}

function reactionKey(reply, lead) {
  if (reply.order) return 'order'
  if (reply.refused) return 'refused'
  if (!lead) return 'neutral'
  if (lead.kind === 'contradiction') return 'contradiction'
  return `${lead.signal}${lead.v > 0 ? '+' : '-'}`
}

/** Tire une variante pas encore servie dans cette partie (deux parties ne se ressemblent pas). */
function fresh(list, rng, used) {
  const left = list.filter((t) => !used.has(t))
  const chosen = pick(left.length ? left : list, rng)
  used.add(chosen)
  return chosen
}

/** Moteur hors ligne : gabarits par signal dominant, avec un extrait de la réponse (60 caractères au plus). */
export const localProvider = {
  name: 'local',
  reaction({ reply, previous, lead, rng, used }) {
    const list = REACTIONS[reactionKey(reply, lead)] ?? REACTIONS.neutral
    const before = previous.find((r) => r.n === lead?.about)
    return fill(fresh(list, rng, used), {
      e: excerpt(reply.text),
      fact: lead?.fact ?? '',
      before: before ? excerpt(before.text, 50) : '',
    })
  },
  punchline({ verdict, rng }) {
    const set = PUNCHLINES[verdict.verdict]
    return pick(set[verdict.confiance >= 75 && set.high ? 'high' : 'low'], rng)
  },
}

/** Aparté de doute, toujours local : il dépend du score, pas du style. */
export const aside = (report, rng) => fill(pick(ASIDES[report.verdict], rng), { c: report.confiance })

const withTimeout = (promise, ms) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('délai dépassé')), ms)
    promise.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e) => {
        clearTimeout(t)
        reject(e)
      },
    )
  })

/**
 * Enveloppe un fournisseur : délai maximal, validation, puis repli sur le moteur local.
 * Avec le fournisseur local, tout est synchrone et rien ne peut échouer.
 */
export function safeProvider(provider, { timeoutMs = 6000 } = {}) {
  const call = async (method, ctx) => {
    const local = () => localProvider[method](ctx)
    if (provider === localProvider || typeof provider?.[method] !== 'function') return local()
    try {
      const text = await withTimeout(Promise.resolve(provider[method](ctx)), timeoutMs)
      return isValidReply(text) ? text.trim() : local()
    } catch {
      return local()
    }
  }
  return {
    name: provider?.name ?? 'local',
    reaction: (ctx) => call('reaction', ctx),
    punchline: (ctx) => call('punchline', ctx),
  }
}
