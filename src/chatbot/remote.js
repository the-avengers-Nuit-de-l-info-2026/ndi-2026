// Fournisseur de répliques « modèle de langage ». Il ne parle jamais au fournisseur du modèle : il passe par
// le petit serveur local (/api/detective), qui garde la clé. Sur le site statique, il n'y a pas de serveur :
// le fournisseur se déclare indisponible et la partie se joue hors ligne, comme avant.
//
// Ce qui part vers le serveur : les questions et les réponses de la partie, l'indice dominant (un constat
// chiffré déjà calculé ici) et l'état du score. Jamais les touches frappées, jamais les mesures brutes.

/** Nom du service annoncé par le serveur : affiché tel quel, donc borné à des lettres, chiffres et ponctuation simple. */
const VIA = /^[\p{L}\p{N} .,’'()-]{1,60}$/u

/**
 * Dit par l'inspectrice avant la première question, dès que les réponses quittent le navigateur.
 * `via` nomme le service quand le serveur le connaît (« Claude, d’Anthropic », « Ollama, sur cet ordinateur »).
 */
export function remoteNotice(via) {
  const who = typeof via === 'string' && VIA.test(via) ? ` (${via.trim()})` : ''
  return `Précision avant de commencer : aujourd’hui, un modèle de langage${who} m’aide à tourner mes répliques. Vos réponses lui sont donc envoyées : n’y mettez rien de personnel. Le musée, lui, ne garde rien, et le verdict reste calculé dans votre navigateur.`
}

/** L'avertissement quand le service n'est pas nommé. */
export const REMOTE_NOTICE = remoteNotice()

/** Corps de la demande envoyée au serveur (voir server/detective.js pour les bornes). */
export function buildPayload(kind, { history, lead, reply, report, verdict }) {
  const payload = {
    kind,
    history,
    lead: lead ? { fact: lead.fact, v: lead.v } : null,
    order: reply.order === true,
    refused: reply.refused === true,
    report: { verdict: report.verdict, confiance: report.confiance },
  }
  if (kind === 'punchline') {
    payload.verdict = {
      verdict: verdict.verdict,
      confiance: verdict.confiance,
      raisons: verdict.raisons.map((r) => ({ reponse: r.reponse, citation: r.citation, indice: r.indice })),
      doute: verdict.doute,
    }
  }
  return payload
}

/**
 * Crée le fournisseur.
 * @param {object} [options]
 * @param {typeof fetch} [options.fetchImpl] remplaçant de fetch (tests)
 * @param {() => object | null} [options.known] état du serveur déjà connu ailleurs (évite une requête)
 * @param {number} [options.timeoutMs] délai au-delà duquel la demande est annulée
 */
export function createRemoteProvider({ fetchImpl, known = () => null, url = '/api/detective', statusUrl = '/api/status', timeoutMs = 6000 } = {}) {
  const doFetch = (...args) => (fetchImpl ?? globalThis.fetch)(...args)
  let ready = false
  let via = null
  let checking = null

  const check = async () => {
    try {
      const status = known() ?? (await (await doFetch(statusUrl)).json())
      ready = status?.detective === true
      via = status?.detectiveVia ?? null
    } catch {
      ready = false // pas de serveur (site statique) : on reste hors ligne
    }
    return ready
  }

  const ask = async (kind, ctx) => {
    if (!ready) return null
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), timeoutMs)
    try {
      const r = await doFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPayload(kind, ctx)),
        signal: abort.signal,
      })
      if (!r.ok) return null
      const data = await r.json()
      return typeof data?.text === 'string' ? data.text : null
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    name: 'llm',
    /** L'avertissement nomme le service dès que le serveur l'a annoncé. */
    get notice() {
      return remoteNotice(via)
    },
    /** Faux tant que le serveur n'a pas confirmé qu'un modèle est configuré. */
    get ready() {
      return ready
    },
    /** Interroge le serveur une seule fois par page. */
    prepare: () => (checking ??= check()),
    reaction: (ctx) => ask('reaction', ctx),
    punchline: (ctx) => ask('punchline', ctx),
  }
}
