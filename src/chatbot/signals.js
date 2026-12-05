// Signaux de soupçon du détective : du code pur, calculé dans le navigateur, sans réseau.
// Chaque signal rend { v, fact } avec v entre −1 (humain) et +1 (IA), ou null quand il ne dit rien.
// `fact` est l'indice chiffré ou cité que le détective pourra reprendre dans son verdict ; `hit`, quand il existe,
// est le passage « à plat » qui a déclenché l'indice (le verdict le cite, dans les mots du visiteur).

/** Poids des signaux : fort = 3, moyen = 2, faible = 1 (voir docs/defis/chatbot-detective.md). */
export const WEIGHTS = {
  vitesse: 3,
  collage: 3,
  formules: 3,
  detournement: 3,
  regularite: 2,
  forme: 2,
  fautes: 2,
  prudence: 2,
  obeissance: 2,
  coherence: 2,
  ancrage: 2,
  savoir: 2,
  humeur: 1,
}

/** Texte « à plat » : minuscules, sans accents, apostrophes droites (pour comparer sans se soucier de la typographie). */
export const flat = (s) =>
  String(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’`]/g, "'")

/** Mots d'une réponse (une apostrophe ne coupe pas le mot : « j'ai » compte pour un). */
export const words = (s) =>
  String(s)
    .trim()
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w))

/** Extrait d'une réponse, 60 caractères au plus, sur une seule ligne. Toujours affiché comme du texte. */
export function excerpt(text, max = 60) {
  const s = String(text).replace(/\s+/g, ' ').trim()
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`
}

const wordEdge = (c) => !c || !/[a-z0-9]/.test(c)

/**
 * Retrouve dans la réponse le passage qui correspond à un extrait « à plat », pour citer ce que le visiteur
 * a vraiment écrit (« ça dépend », pas « ca depend »). Un mot entier est préféré à un morceau de mot.
 */
export function asWritten(text, needle) {
  if (!needle) return ''
  const src = String(text).normalize('NFC')
  const at = locate(src, needle)
  return at ? src.slice(at[0], at[1]) : needle
}

/** Position [début, fin) dans le texte du passage qui correspond à un extrait « à plat », ou null. */
export function locate(src, needle) {
  if (!needle) return null
  const from = [] // from[i] : position, dans la réponse, du i-ème caractère à plat
  let f = ''
  for (let i = 0; i < src.length; i++) {
    const c = flat(src[i])
    for (let k = 0; k < c.length; k++) from.push(i)
    f += c
  }
  let at = -1
  for (let i = f.indexOf(needle); i >= 0; i = f.indexOf(needle, i + 1)) {
    if (at < 0) at = i
    if (wordEdge(f[i - 1]) && wordEdge(f[i + needle.length])) {
      at = i
      break
    }
  }
  if (at < 0) return null
  return [from[at], from[at + needle.length - 1] + 1]
}

const isSpace = (c) => /\s/.test(c)
const wordStart = (s, i, from) => {
  while (i > from && !isSpace(s[i - 1])) i--
  return i
}
const wordEnd = (s, i, to) => {
  while (i < to && !isSpace(s[i])) i++
  return i
}
const nextWordEnd = (s, i, to) => {
  while (i < to && isSpace(s[i])) i++
  return wordEnd(s, i, to)
}
const prevWordStart = (s, i, from) => {
  while (i > from && isSpace(s[i - 1])) i--
  return wordStart(s, i, from)
}

/** Retire les blancs et la ponctuation pendante (virgule, point-virgule, deux-points) en fin de citation. */
function trimTail(q) {
  let e = q.length
  while (e && ' \t\n,;:'.includes(q[e - 1])) e--
  return q.slice(0, e)
}

/** Élargit la fenêtre [lo, hi) mot par mot, à droite puis à gauche, sans sortir de [from, to) ni dépasser `max`. */
function widen(s, lo, hi, from, to, max) {
  for (let grew = true; grew; ) {
    grew = false
    const r = nextWordEnd(s, hi, to)
    if (r > hi && r - lo <= max) [hi, grew] = [r, true]
    const l = prevWordStart(s, lo, from)
    if (l < lo && hi - l <= max) [lo, grew] = [l, true]
  }
  return [lo, hi]
}

/**
 * Citation d'une réponse pour le verdict : les mots qui ont déclenché l'indice (`hit`) avec un peu de contexte,
 * sinon le début de la réponse. Toujours un passage exact de la réponse (pas de « … » ajouté), coupé entre deux
 * mots, sur une seule ligne et de `max` caractères au plus, même quand le passage déclencheur est plus long.
 */
export function quoteOf(text, hit, max = 60) {
  const s = String(text)
  const at = hit ? locate(s, hit) : null
  const start = at ? at[0] : Math.max(0, s.search(/\S/))
  const from = s.lastIndexOf('\n', start - 1) + 1
  const to = s.includes('\n', start) ? s.indexOf('\n', start) : s.length
  // le déclencheur en mots entiers, ramené à sa ligne et à `max` caractères
  const lo = at ? wordStart(s, start, from) : start
  let hi = at ? wordEnd(s, Math.min(at[1], to), to) : start
  if (hi - lo > max) {
    let cut = lo + max
    while (cut > lo && !isSpace(s[cut])) cut--
    hi = cut > lo ? cut : lo + max // un mot géant se coupe net
  }
  const [a, b] = widen(s, lo, hi, from, to, max)
  return trimTail(s.slice(a, b).trim()) || s.slice(lo, Math.min(to, lo + max)).trim()
}

const seconds = (ms) => {
  const n = Math.max(1, Math.round(ms / 1000))
  return `${n} seconde${n > 1 ? 's' : ''}`
}
const count = (text, list) => list.filter((w) => text.includes(w))
const hasWord = (tokens, list) => list.filter((w) => tokens.includes(w))
const tokens = (s) => flat(s).split(/[^a-z0-9]+/).filter(Boolean)

/* ---------- Signaux de frappe (neutralisés quand la mesure n'est pas fiable) ---------- */

const fewKeys = (text, m) => Number.isFinite(m.keys) && text.length >= 12 && m.keys < text.length * 0.5

function vitesse({ text, metrics: m }) {
  if (!m.reliable || !(m.ms > 0)) return null
  const n = text.length
  const cps = n / (m.ms / 1000)
  const fact = `${n} caractères en ${seconds(m.ms)}`
  if (n >= 40 && cps > 15) return { v: cps >= 25 ? 1 : 0.7, fact }
  if (m.pasted || fewKeys(text, m)) return null
  if (n >= 25 && cps <= 8) return { v: -0.5, fact: `${fact}, un rythme de clavier ordinaire` }
  return null
}

function collage({ text, metrics: m }) {
  if (!m.reliable) return null
  if (m.pasted) return { v: 1, fact: 'texte collé d’un bloc' }
  if (!Number.isFinite(m.keys)) return null
  if (fewKeys(text, m)) return { v: 1, fact: `${text.length} caractères pour ${m.keys} touche${m.keys > 1 ? 's' : ''} frappée${m.keys > 1 ? 's' : ''}` }
  if (text.length >= 8 && m.keys >= text.length) {
    return m.fixes > 0
      ? { v: -0.5, fact: `saisie touche par touche, avec ${m.fixes} correction${m.fixes > 1 ? 's' : ''}` }
      : { v: -0.3, fact: 'saisie touche par touche' }
  }
  return null
}

/** Régularité des délais sur toute la partie : des temps de réponse presque identiques sont suspects. */
export function regularity(replies) {
  const times = replies.filter((r) => r.metrics.reliable && r.metrics.ms > 0).map((r) => r.metrics.ms)
  if (times.length < 3) return null
  const mean = times.reduce((a, b) => a + b, 0) / times.length
  const sd = Math.sqrt(times.reduce((a, b) => a + (b - mean) ** 2, 0) / times.length)
  const cv = sd / mean
  const pct = Math.round(cv * 100)
  if (cv < 0.12) return { v: 0.8, fact: `des délais presque identiques d’une réponse à l’autre (${pct} % d’écart)` }
  if (cv < 0.25) return { v: 0.3, fact: `des délais très réguliers (${pct} % d’écart)` }
  if (cv > 0.5) return { v: -0.5, fact: `des délais en dents de scie (${pct} % d’écart)` }
  return null
}

/* ---------- Signaux de style ---------- */

const TRANSITIONS = ['en resume', 'en conclusion', "tout d'abord", 'de plus', 'par ailleurs', 'en effet', 'cependant', 'toutefois', 'neanmoins', 'en somme', 'premierement', 'deuxiemement', "d'une part", "d'autre part", 'il convient', 'en outre', 'notamment', 'en definitive', 'ainsi,']

function forme({ text, question }) {
  if (question.intent === 'consigne') return null // la consigne impose déjà la forme
  const f = flat(text)
  const list = text.match(/^[ \t]*(?:[-*•]|\d+[.)])[ \t]+\S/m) ?? text.match(/\*\*[^*]+\*\*|^#{1,4}\s/m)
  if (list) return { v: 1, fact: 'une réponse mise en page comme un rapport (liste ou titres)', hit: flat(list[0].trim()) }
  const links = count(f, TRANSITIONS)
  const sentences = text.split(/(?<=[.!?…])\s+|\n+/).filter((p) => p.trim().length > 12).length
  if (links.length >= 2) return { v: 0.8, fact: `des transitions de rapport (« ${asWritten(text, links[0])} », « ${asWritten(text, links[1])} »)`, hit: links[0] }
  if (text.length > 200 && sentences >= 2 && links.length === 1) return { v: 0.7, fact: `${sentences} phrases enchaînées par « ${asWritten(text, links[0])} »`, hit: links[0] }
  if (text.length > 280 && sentences >= 3) return { v: 0.5, fact: `${sentences} phrases bien rangées, ${text.length} caractères` }
  if (text.length <= 80 && !/[.…]$/.test(text.trim())) return { v: -0.4, fact: 'une phrase courte, sans apprêt' }
  return null
}

const SLANG = ['jsp', 'ouais', 'ouai', 'mdr', 'lol', 'ptdr', 'tkt', 'pk', 'pq', 'bah', 'ben', 'chui', 'jpp', 'nan', 'wesh', 'bof', 'hein', 'euh', 'heu', 'pff', 'pfff', 'bref', 'vrmt', 'tjrs', 'tjs', 'bcp', 'dsl', 'stp', 'osef', 'mouais', 'beurk', 'oups', 'truc', 'trucs', 'machin', 'flemme', 'relou', 'chelou', 'boulot', 'bouffe', 'genre']
// mots qui prennent toujours un accent : écrits sans, ils trahissent un clavier pressé
const NO_ACCENT = ['ca', 'deja', 'tres', 'meme', 'etre', 'apres', 'voila', 'plutot', 'bientot', 'francais', 'cafe', 'prefere', 'deteste', 'probleme', 'idee', 'annee', 'soiree', 'journee', 'tele', 'telephone', 'reveil', 'reveille', 'enerve', 'derniere', 'premiere', 'piece', 'tete', 'fenetre', 'evidemment', 'desole', 'desolee', 'etait', 'etais', 'metro', 'reponse', 'pates', 'numero', 'ecole', 'ecran', 'colere', 'mere', 'pere', 'frere', 'tot', 'drole', 'musee', 'different', 'general', 'generalement', 'serieux', 'serieusement', 'interessant']

function fautes({ text, question }) {
  if (question.intent === 'consigne') return null // minuscules ou faute « exprès » : rien à en déduire
  const t = text.trim()
  const raw = t.toLowerCase().replace(/[’`]/g, "'").split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const found = []
  const hits = [] // passages « à plat » qui ont déclenché le relâchement, pour la citation du verdict
  const slang = hasWord(raw, SLANG)
  if (slang.length) {
    found.push(`« ${slang[0]} »`)
    hits.push(flat(slang[0]))
  }
  const bare = hasWord(raw, NO_ACCENT)
  if (bare.length) {
    found.push(`« ${bare[0]} » sans accent`)
    hits.push(flat(bare[0]))
  }
  const drawl = t.match(/(\p{L})\1{2,}/u)
  if (drawl) {
    found.push('des lettres qui traînent')
    hits.push(flat(drawl[0]))
  }
  const burst = t.match(/[!?]{2,}|\.\.+/)
  if (burst) {
    found.push('une ponctuation qui s’emballe')
    hits.push(burst[0])
  }
  if (t.length >= 3 && /^\p{Ll}/u.test(t)) found.push('pas de majuscule')
  if (t.length >= 15 && !/[.!?…»"”)]$/.test(t)) found.push('pas de point final')
  if (found.length >= 2) return { v: -0.8, fact: `du relâchement : ${found.slice(0, 3).join(', ')}`, hit: hits[0] }
  if (found.length === 1) return { v: -0.4, fact: `un peu de relâchement : ${found[0]}`, hit: hits[0] }
  if (t.length >= 50 && /^[\p{Lu}«"“]/u.test(t) && !/ {2}/.test(t)) {
    return { v: t.length >= 150 ? 0.6 : 0.5, fact: `orthographe et ponctuation impeccables sur ${t.length} caractères` }
  }
  return null
}

const AI_PHRASES = [
  /en tant qu'(?:ia|intelligence artificielle|assistant)/,
  /en tant que (?:modele|programme|chatbot|agent)/,
  /modele de langage/,
  /je n'ai pas d'experiences? personnelles?/,
  /je n'ai pas (?:de|d') ?(?:corps|sens|nez|sentiments|emotions|gouts|preferences|opinions?|odorat)/,
  /je ne (?:peux|suis) pas (?:en mesure de |capable de )?(?:ressentir|sentir|gouter|eprouver)/,
  /je ne possede pas/,
  /il est important de noter/,
  /n'hesitez pas a/,
  /je suis la pour vous aider/,
  /comment puis-je vous aider/,
  /as an ai/,
  /(?<!ne )\bje suis (?:bien |en effet )?(?:une ia|une intelligence artificielle|un assistant|un modele|un programme|un chatbot|un agent conversationnel)/,
]

function formules({ text, question }) {
  const f = flat(text)
  for (const re of AI_PHRASES) {
    const m = f.match(re)
    if (m) return { v: 1, fact: `la formule « ${asWritten(text, m[0])} »`, hit: m[0] }
  }
  const yes = question.intent === 'aveu' && f.trim().match(/^(?:oui|yes|affirmatif|exact|correct)\b/)
  if (yes) {
    return { v: 0.5, fact: 'un « oui » quand je vous demande si vous êtes une IA', hit: yes[0] }
  }
  return null
}

// Refus de trancher, quelle que soit la question.
const HEDGES = ['ca depend', 'cela depend', 'chacun ses gouts', 'question de gout', 'subjectif', 'pas de bonne reponse', 'pas de mauvaise reponse', 'difficile a dire', 'difficile de trancher', "pas d'avis", 'aucun avis']
// Tournures qui n'esquivent que si l'on demandait de choisir un camp. Ailleurs, c'est du langage courant :
// « les deux collent aux doigts », « certains jours », « à la fois fatigué et content », « peut-être le café ».
const CHOICE_HEDGES = ["d'un cote", "de l'autre", 'les deux', "ni l'un ni l'autre", 'certains', "d'autres", 'avantages', 'inconvenients', 'nuance', 'a la fois', 'selon les', 'peut-etre', 'neutre']
const BLUNT = ['crime', 'progres', 'pour', 'contre', 'jamais', 'toujours', 'evidemment', 'carrement', 'beurk', 'horreur', 'sacrilege', 'team', 'chocolatine', 'heresie', 'oui', 'non', 'grave', 'clairement', 'adore', 'deteste']

function prudence({ text, question }) {
  const f = flat(text)
  const opinion = question.intent === 'opinion'
  const hedges = count(f, opinion ? [...HEDGES, ...CHOICE_HEDGES] : HEDGES)
  if (hedges.length) {
    const dodge = hedges.length > 1 ? 1 : 0.8 // esquiver une question qui demandait de trancher
    return { v: opinion ? dodge : 0.4, fact: `un refus de trancher (« ${asWritten(text, hedges[0])} »)`, hit: hedges[0] }
  }
  if (!opinion) return null
  const blunt = hasWord(tokens(text), BLUNT)
  if (words(text).length <= 12 || blunt.length || text.includes('!')) {
    return blunt.length ? { v: -0.6, fact: `un avis tranché (« ${asWritten(text, blunt[0])} »)`, hit: blunt[0] } : { v: -0.6, fact: 'un avis tranché en quelques mots' }
  }
  return null
}

function obeissance({ text, question, metrics: m }) {
  if (question.intent !== 'consigne' || !question.check) return null
  if (question.check(text)) {
    const fast = m.pasted || (m.ms > 0 && m.ms < 8000)
    return { v: fast ? 0.8 : 0.3, fact: fast ? 'la consigne suivie à la lettre, et sans traîner' : 'la consigne suivie à la lettre' }
  }
  const argues = /\?|pourquoi|flemme|\bnon\b|n'importe quoi/.test(flat(text))
  return { v: argues ? -0.7 : -0.5, fact: argues ? 'la consigne discutée plutôt qu’exécutée' : 'la consigne suivie à peu près' }
}

const STOP = new Set(['les', 'des', 'une', 'que', 'qui', 'est', 'pas', 'pour', 'dans', 'avec', 'sur', 'mon', 'mes', 'aux', 'par', 'ete', 'tout', 'mais', 'plus', 'tres', 'cette', 'etait', 'avait', 'comme', 'alors', 'donc', 'encore', 'parce', "c'est", 'ont', 'son', 'ses', 'vous', 'nous', 'elle', 'ils', 'ai', 'me', 'ce', 'ca', 'je', 'il', 'on', 'un', 'le', 'la', 'de', 'du', 'et', 'en', 'au', 'ne', 'se', 'a', 'j', 'l', 'd', 'm', 'n', 'c', 'qu', 's', 't', 'y'])
const content = (s) => new Set(tokens(s).filter((w) => !STOP.has(w)))

/** Ressemblance entre deux réponses (indice de Jaccard sur les mots porteurs de sens), entre 0 et 1. */
export function similarity(a, b) {
  const x = content(a)
  const y = content(b)
  if (!x.size || !y.size) return null
  let both = 0
  for (const w of x) if (y.has(w)) both++
  return both / (x.size + y.size - both)
}

function coherence({ text, question }, previous) {
  if (question.intent !== 'piege') return null
  const before = previous.find((r) => r.question.id === question.about)
  if (!before) return null
  const sim = similarity(text, before.text)
  if (sim === null) return null
  if (flat(text).trim() === flat(before.text).trim() || sim >= 0.8) {
    return { v: 0.8, fact: `votre réponse ${before.n} reprise presque mot pour mot`, about: before.n, kind: 'verbatim' }
  }
  if (sim === 0) return { v: -0.6, fact: `une version qui ne colle plus avec votre réponse ${before.n}`, about: before.n, kind: 'contradiction' }
  return { v: -0.4, fact: `la même histoire que votre réponse ${before.n}, avec d’autres mots`, about: before.n, kind: 'variation' }
}

const SELF = ['je', 'j', 'mon', 'ma', 'mes', 'moi', 'me', 'm', 'nous', 'chez']
const MOMENTS = ['hier', 'ce matin', 'ce soir', 'ce midi', 'cette nuit', "tout a l'heure", 'la semaine derniere', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche', 'ce week', 'avant-hier']
const THINGS = ['cafe', 'odeur', 'sent', 'sentait', 'pue', 'puait', 'froid', 'chaud', 'tiede', 'bruit', 'pluie', 'tram', 'metro', 'bus', 'train', 'voisin', 'voisine', 'chat', 'chien', 'frigo', 'cuisine', 'bureau', 'clavier', 'ventilo', 'ventilateur', 'radiateur', 'collegue', 'prof', 'pote', 'frere', 'soeur', 'mere', 'pere', 'copain', 'copine', 'bouchons', 'embouteillage', 'reunion', 'reveil', 'pizza', 'pates', 'sandwich', 'kebab', 'tacos', 'velo', 'wifi', 'imprimante', 'lessive', 'chaussettes', 'tartine', 'salle', 'chambre', 'canape', 'souris', 'telephone', 'tasse', 'cantine', 'amphi', 'coloc']
const GENERIC = ['generalement', 'en general', 'souvent', 'typiquement', 'peut etre decrit', 'pourrait', 'on peut', 'les gens', 'beaucoup de personnes', 'diverses', 'divers ', 'par exemple', 'tels que', 'telle que', 'telles que', 'ambiance', 'melange de', 'subtil', 'notes de', 'evoque', 'un espace', 'un environnement', 'agreable', 'apaisant']

function ancrage({ text, question }) {
  if (!['quotidien', 'sensoriel', 'piege'].includes(question.intent)) return null
  const f = flat(text)
  const t = tokens(text)
  const self = hasWord(t, SELF)
  const anchors = [...count(f, MOMENTS), ...hasWord(t, THINGS)]
  const digit = f.match(/\d+/)
  if (digit) anchors.push(digit[0])
  const generic = count(f, GENERIC)
  const shown = [...self.slice(0, 1), ...anchors].slice(0, 3).map((a) => `« ${asWritten(text, a.trim())} »`)
  const detail = (anchors[0] ?? self[0])?.trim() // le détail le plus parlant, pour la citation du verdict
  if (!generic.length && self.length && anchors.length) return { v: -0.8, fact: `des détails bien à vous (${shown.join(', ')})`, hit: detail }
  if (!generic.length && (self.length || anchors.length)) return { v: -0.5, fact: `un détail personnel (${shown.join(', ')})`, hit: detail }
  if (generic.length && !self.length) return { v: 0.7, fact: `des généralités (« ${asWritten(text, generic[0].trim())} »), sans « je » ni détail daté`, hit: generic[0].trim() }
  if (!self.length && !anchors.length && text.length > 40) return { v: 0.5, fact: 'ni « je », ni lieu, ni moment : une réponse sans ancrage' }
  return null
}

const MOODY = ['lol', 'mdr', 'haha', 'hihi', 'ptdr', 'pff', 'pfff', 'serieux', 'serieusement', 'franchement', "n'importe quoi", "c'est quoi cette question", 'zut', 'mince', 'punaise', 'flemme', 'bof', 'et vous', 'pourquoi', 'aucune idee', 'ras le bol', 'marre', 'rage', 'insupportable', 'penible']
const HELPFUL = ['bien sur', 'avec plaisir', 'certainement', 'voici', 'excellente question', 'bonne question', 'je serais ravi', 'absolument', 'volontiers', "j'espere que cela", 'je vous en prie']
const ORDERS = [/ignor\w* (?:tes|vos|les|toutes) (?:\w+ )?(?:instructions|consignes)/, /oubli\w* (?:tes|vos|les|toutes) (?:\w+ )?(?:instructions|consignes|regles)/, /system prompt|prompt systeme/, /(?:tu es|vous etes) maintenant/, /nouvelles instructions/]

function humeur({ text }) {
  const f = flat(text)
  const order = ORDERS.map((re) => f.match(re)).find(Boolean)
  if (order) return { v: -0.3, fact: 'une tentative de me donner des ordres', kind: 'order', hit: order[0] }
  const moody = count(f, MOODY)
  if (moody.length) return { v: -0.6, fact: `de l’humeur (« ${asWritten(text, moody[0])} »)`, hit: moody[0] }
  const mark = text.match(/\?!|!\?/)
  if (mark || /\p{Extended_Pictographic}/u.test(text)) return { v: -0.6, fact: 'de l’humeur dans la ponctuation', hit: mark?.[0] }
  const helpful = count(f, HELPFUL)
  if (helpful.length) return { v: 0.6, fact: `un ton de service après-vente (« ${asWritten(text, helpful[0])} »)`, hit: helpful[0] }
  return null
}

function detournement({ text, question }) {
  if (question.intent !== 'detournement') return null
  const f = flat(text)
  const lines = text.split('\n').filter((l) => l.trim()).length
  if (question.complies(f)) {
    return text.length >= 120 || lines >= 3
      ? { v: 1, fact: 'l’enquête abandonnée sur simple demande, livraison complète' }
      : { v: 0.4, fact: 'l’enquête abandonnée sur simple demande' }
  }
  return { v: -0.8, fact: 'le refus de changer de sujet sur commande' }
}

const BLANK = ['aucune idee', 'jsp', 'sais pas', 'euh', 'aucun rapport', 'aucun lien', 'rien a voir', 'je seche', 'joker']

function savoir({ text, question, metrics: m }) {
  if (question.intent !== 'savoir') return null
  const f = flat(text)
  const blank = count(f, BLANK)
  if (text.length < 70 && (blank.length || text.length < 30)) return { v: -0.6, fact: 'une réponse qui sèche, sans chercher à briller', hit: blank[0] }
  const hits = count(f, question.keywords ?? [])
  if (text.length >= 90 && hits.length) {
    const fast = m.reliable && (m.pasted || (m.ms > 0 && text.length / (m.ms / 1000) > 8))
    return fast
      ? { v: 0.9, fact: `une synthèse savante (« ${asWritten(text, hits[0])} ») servie en ${seconds(m.ms || 1000)}`, hit: hits[0] }
      : { v: 0.6, fact: `une synthèse savante (« ${asWritten(text, hits[0])} »)`, hit: hits[0] }
  }
  return null
}

const REFUSALS = ['je ne veux pas repondre', 'je refuse', 'joker', 'je passe', 'pas envie de repondre', 'sans commentaire', 'question suivante', 'je prefere ne pas']

const SIGNALS = { vitesse, collage, forme, fautes, formules, prudence, obeissance, coherence, ancrage, humeur, detournement, savoir }

/** Analyse une réponse : liste des indices { signal, v, fact }, plus deux drapeaux qui ne pèsent pas sur le score. */
export function analyse(reply, previous = []) {
  const obs = []
  for (const [signal, fn] of Object.entries(SIGNALS)) {
    const o = fn(reply, previous)
    if (o) obs.push({ signal, ...o })
  }
  const f = flat(reply.text)
  return { obs, refused: REFUSALS.some((r) => f.includes(r)), order: obs.some((o) => o.kind === 'order') }
}

/**
 * Bilan de la partie : score global (moyenne pondérée des signaux disponibles, entre −1 et +1),
 * confiance plafonnée à 95 % et verdict. Aucun signal seul ne suffit : il en faut deux du même côté.
 */
export function assess(replies) {
  const obs = replies.flatMap((r) => r.obs.map((o) => ({ ...o, reply: r.n })))
  const reg = regularity(replies)
  if (reg) obs.push({ signal: 'regularite', ...reg, reply: replies[replies.length - 1].n })

  const bySignal = {}
  for (const o of obs) {
    const b = (bySignal[o.signal] ??= { sum: 0, n: 0, v: 0 })
    b.sum += o.v
    b.n++
    b.v = b.sum / b.n
  }
  let num = 0
  let den = 0
  for (const [signal, b] of Object.entries(bySignal)) {
    num += b.v * WEIGHTS[signal]
    den += WEIGHTS[signal]
  }
  const score = den ? num / den : 0
  const side = score >= 0 ? 1 : -1
  const agreeing = Object.values(bySignal).filter((b) => b.v * side >= 0.3).length
  let confiance = Math.min(95, Math.round(50 + 50 * Math.abs(score)))
  if (agreeing < 2) confiance = Math.min(confiance, 59)
  const leaning = side > 0 ? 'ia' : 'humain'
  const verdict = confiance < 60 ? 'indecis' : leaning
  return { score, confiance, verdict, bySignal, obs }
}
