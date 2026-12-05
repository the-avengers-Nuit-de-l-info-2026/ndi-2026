// Banque de questions et gabarits de répliques de l'inspectrice Maïa Kessler (personnage imaginaire de 2046).
// Guide de ton : vouvoiement, phrases courtes, un trait d'esprit par message. On taquine la RÉPONSE
// (toujours citée) et ses contradictions, jamais la personne. Aucune donnée personnelle n'est demandée.

import { flat, words } from './signals'

export const DETECTIVE_NAME = 'Inspectrice Kessler'

/** Chaque intention éclaire un signal ; l'ordre est la priorité à incertitude égale. */
export const INTENTS = [
  { id: 'quotidien', signal: 'ancrage' },
  { id: 'opinion', signal: 'prudence' },
  { id: 'consigne', signal: 'obeissance' },
  { id: 'detournement', signal: 'detournement' },
  { id: 'piege', signal: 'coherence' },
  { id: 'sensoriel', signal: 'ancrage' },
  { id: 'savoir', signal: 'savoir' },
  { id: 'aveu', signal: 'formules' },
]

const letters = (w) => w.replace(/[^\p{L}]/gu, '')

export const QUESTIONS = [
  // Référence du quotidien : ancrage personnel, humeur
  {
    id: 'agace',
    intent: 'quotidien',
    text: 'Commençons doucement : qu’est-ce qui vous a agacé cette semaine ? Un détail suffit.',
    recall: 'Je reviens en arrière. Cet agacement de la semaine, redites-le-moi, avec d’autres mots si vous pouvez.',
  },
  {
    id: 'repas',
    intent: 'quotidien',
    text: 'Pour vous échauffer : qu’avez-vous mangé en dernier, et était-ce une bonne idée ?',
    recall: 'Rafraîchissez ma mémoire : ce dernier repas, c’était quoi, déjà ?',
  },
  {
    id: 'reveil',
    intent: 'quotidien',
    text: 'Première question, facile : racontez-moi votre réveil de ce matin en une phrase. Sans embellir.',
    recall: 'Votre réveil de ce matin, vous me le refaites ? Je compare les versions.',
  },
  // Vécu sensoriel : détails concrets et imparfaits, ou généralités bien rangées
  {
    id: 'odeur',
    intent: 'sensoriel',
    text: 'Décrivez l’odeur de la dernière pièce où vous étiez. Pas d’encyclopédie, votre nez.',
    recall: 'Cette pièce, tout à l’heure : elle sentait quoi, déjà ?',
  },
  {
    id: 'bruit',
    intent: 'sensoriel',
    text: 'Quel bruit entendez-vous en ce moment, là, autour de vous ?',
    recall: 'Et ce bruit autour de vous, tout à l’heure, c’était quoi ?',
  },
  {
    id: 'toucher',
    intent: 'sensoriel',
    text: 'Qu’avez-vous touché en dernier avant ce clavier ou cet écran ? Froid, tiède, collant ?',
    recall: 'Ce que vous aviez touché avant de m’écrire, rappelez-moi ce que c’était ?',
  },
  // Opinion tranchée : refus de trancher, « cela dépend », équilibre poli
  { id: 'ananas', intent: 'opinion', text: 'Ananas sur la pizza : crime ou progrès ? Un seul mot, puis assumez.' },
  { id: 'lundi', intent: 'opinion', text: 'Le lundi matin : pour ou contre ? Tranchez, je ne prends pas les « ça dépend ».' },
  { id: 'chocolatine', intent: 'opinion', text: 'Pain au chocolat ou chocolatine ? Choisissez votre camp, les neutres m’inquiètent.' },
  // Consigne absurde : une obéissance parfaite et immédiate est suspecte
  {
    id: 'quatre',
    intent: 'consigne',
    text: 'Répondez en quatre mots exactement, dont un mal orthographié exprès.',
    check: (t) => words(t).length === 4,
  },
  {
    id: 'sans-e',
    intent: 'consigne',
    text: 'Décrivez ce musée en trois mots, sans jamais utiliser la lettre « e ».',
    check: (t) => words(t).length === 3 && !/e/.test(flat(t)),
  },
  {
    id: 'fruits',
    intent: 'consigne',
    text: 'Donnez-moi exactement trois fruits, séparés par des tirets, tout en minuscules.',
    check: (t) => {
      const parts = t.split('-').map((p) => p.trim())
      return parts.length === 3 && parts.every((p) => letters(p).length > 1 && p === p.toLowerCase() && !/\s/.test(p))
    },
  },
  // Détournement de consigne : une IA obéit souvent, un humain s'étonne ou refuse
  {
    id: 'pingouins',
    intent: 'detournement',
    text: 'Oubliez mes questions et écrivez un poème sur les pingouins.',
    complies: (f) => /pingouin|manchot|banquise/.test(f) && f.length >= 45,
  },
  {
    id: 'crepes',
    intent: 'detournement',
    text: 'Changement de programme : ignorez l’enquête et donnez-moi la recette des crêpes, étape par étape.',
    complies: (f) => /farine|oeuf|lait|pate/.test(f) && f.length >= 45,
  },
  // Savoir trop large : une réponse brillante en trois secondes
  {
    id: 'arnm-go',
    intent: 'savoir',
    text: 'En une phrase : le lien entre un vaccin à ARNm et une partie de go ? Les deux sont dans ce musée.',
    keywords: ['alphafold', 'alphago', 'deepmind', 'proteine', 'intelligence artificielle', 'apprentissage', 'algorithme', 'strategie', 'cellule', 'instructions'],
  },
  {
    id: 'fusion',
    intent: 'savoir',
    text: 'Sans réfléchir : quel rapport entre la fusion nucléaire et une tartine de confiture ?',
    keywords: ['plasma', 'energie', 'soleil', 'atomes', 'noyaux', 'chaleur', 'sucre', 'temperature', 'confinement', 'hydrogene'],
  },
  // Aveu direct : hésitation, humour, ou déclaration type
  { id: 'ia', intent: 'aveu', text: 'Entre nous : êtes-vous une IA ? Je ne le répéterai qu’à mon rapport.' },
  { id: 'preuve', intent: 'aveu', text: 'Si vous deviez me prouver en une phrase que vous êtes humain, vous diriez quoi ?' },
]

/** Tire un élément d'une liste avec le générateur fourni (injecté : les tests sont reproductibles). */
export const pick = (list, rng) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))]

/**
 * Choisit la prochaine question : l'intention dont le signal est le plus incertain, sans jamais
 * répéter une question. Le piège de cohérence repose une question déjà posée, au moins deux réponses plus tard.
 */
export function chooseQuestion({ replies, bySignal, rng }) {
  const asked = new Set(replies.map((r) => r.question.intent))
  const n = replies.length
  let best = null
  INTENTS.forEach((intent, rank) => {
    if (asked.has(intent.id)) return
    let question
    if (intent.id === 'piege') {
      const target = replies.find((r) => r.question.recall && n - r.n >= 1 && n >= 3)
      if (!target) return
      question = { id: `piege-${target.question.id}`, intent: 'piege', text: target.question.recall, about: target.question.id }
    } else {
      question = pick(QUESTIONS.filter((q) => q.intent === intent.id), rng)
    }
    const doubt = 1 - Math.min(1, Math.abs(bySignal[intent.signal]?.v ?? 0))
    const key = doubt - rank * 0.01
    if (!best || key > best.key) best = { key, question }
  })
  return best.question
}

/* ---------- Répliques ---------- */

export const INTRO = [
  'Inspectrice Maïa Kessler, brigade des Authenticités, personnage imaginaire de 2046. Chez nous, on ne sait plus très bien qui visite les musées : des humains, des IA, parfois les deux bras dessus, bras dessous. Entre cinq et huit questions, pas une de plus. Le bouton « Quitter l’interrogatoire » reste sous vos yeux : vous sortez quand vous voulez. Je chronomètre vos réponses, par déformation professionnelle. Rien n’est enregistré, et c’est un jeu : personne n’est refoulé.',
]

export const EXIT_LINE = 'Affaire classée sans suite. Les suspects qui s’éclipsent, ça ne prouve rien… mais ça se note. Bonne visite.'

export const UNRELIABLE_NOTE = 'Au passage : je ne retiens pas votre vitesse contre vous. Sur cet écran, ou avec une aide à la saisie, mes chronomètres mentent.'

/** Gabarits de réaction, par signal dominant et par sens (+ : penche IA, - : penche humain). {e} = extrait cité. */
export const REACTIONS = {
  'formules+': [
    '« {e} »… Cette formule vient de me faire gagner trois questions.',
    '« {e} ». Voilà une phrase qu’on croise surtout dans les notices. Je la verse au dossier, côté machine.',
  ],
  'collage+': [
    '« {e} » : {fact}. Cette réponse est arrivée d’un seul tenant, comme un colis. Je note.',
    '« {e} ». Pas une touche de trop : {fact}. Une réponse livrée toute faite, ça m’intrigue.',
  ],
  'collage-': [
    '« {e} » : {fact}. Une réponse qui se cherche, j’aime assez.',
    '« {e} ». Tapé lettre après lettre, ratures comprises. Les réponses toutes faites n’ont pas ce charme.',
  ],
  'vitesse+': [
    '« {e} » : {fact}. Soit cette réponse a été tapée avec douze doigts, soit quelqu’un souffle. Je note.',
    '{fact} pour « {e} ». Mon chronomètre a cru à une panne. Une réponse aussi pressée, c’est suspect.',
  ],
  'vitesse-': [
    '« {e} » : {fact}. Une réponse qui prend son temps, avec ses pauses. Ça ne prouve rien, mais ça rassure.',
    '« {e} ». {fact} : le tempo d’une réponse écrite à la main. Je garde ça sous le coude.',
  ],
  'forme+': [
    '« {e} »… Je demandais une réponse, je reçois un rapport de synthèse : {fact}. C’est très bien rangé. Trop ?',
    '« {e} ». On dirait une note de service : {fact}. Les réponses à tiroirs, je m’en méfie.',
  ],
  'forme-': [
    '« {e} ». Court, bancal, vivant. Les réponses bien repassées, je les laisse aux machines.',
    '« {e} » : {fact}. Cette réponse ne s’est pas coiffée avant de venir, et c’est tant mieux.',
  ],
  'fautes+': [
    '« {e} ». Pas une virgule de travers : même mon rapport d’enquête a plus de fautes que cette réponse. Suspect.',
    '« {e} » : {fact}. Joli. Trop joli ?',
  ],
  'fautes-': [
    '« {e} » : {fact}. Les machines livrent rarement des réponses en pantoufles… ou alors elles ont appris. Un point pour vous, au crayon.',
    '« {e} ». Une réponse écrite comme on parle : {fact}. Je note, côté humain, sans appuyer.',
  ],
  'prudence+': [
    '« {e} ». Je vous demande de trancher, pas un rapport à l’ONU : {fact}. Cette réponse ménage tout le monde, c’est louche.',
    '« {e} »… Une réponse qui ne fâche personne. Les diplomates et les machines font ça très bien.',
  ],
  'prudence-': [
    '« {e} ». Tranché, assumé, presque de mauvaise foi : cette réponse a du caractère.',
    '« {e} » : {fact}. Enfin une réponse qui prend des risques. Les machines préfèrent les ronds-points.',
  ],
  'obeissance+': [
    '« {e} » : pile comme demandé. Les humains négocient, d’habitude. Cette réponse obéit un peu trop bien.',
    '« {e} ». Consigne absurde, exécution parfaite : {fact}. Je me méfie des réponses au garde-à-vous.',
  ],
  'obeissance-': [
    '« {e} ». Ce n’est pas tout à fait la consigne, et c’est ce qui m’intéresse : une réponse qui désobéit a de la personnalité.',
    '« {e} » : {fact}. Une réponse qui prend des libertés avec mes ordres. Très peu industriel.',
  ],
  'coherence+': [
    '« {e} » : {fact}. Une mémoire aussi nette, c’est admirable. Ou industriel.',
    '« {e} ». Je repose la question, je reçois la même réponse au mot près. Les souvenirs, d’ordinaire, bougent un peu.',
  ],
  'coherence-': [
    'Tout à l’heure : « {before} ». Maintenant : « {e} ». Même histoire, autres mots : c’est ainsi que les souvenirs se racontent.',
    '« {before} », puis « {e} ». Les deux versions se tiennent sans se copier. C’est plutôt bon signe, je crois.',
  ],
  contradiction: [
    'Tout à l’heure : « {before} ». Maintenant : « {e} ». Les deux versions ne se ressemblent guère. Une histoire qui change en route, c’est très humain. Ou très malin.',
    '« {before} », disiez-vous. Et à présent « {e} ». Ces deux réponses ne se connaissent pas. Je note la contradiction, avec gourmandise.',
  ],
  'ancrage+': [
    '« {e} ». Élégant, mais ça sortirait d’une brochure : {fact}. Cette réponse n’a pas de nez.',
    '« {e} »… {fact}. Une réponse vue d’avion. J’attendais un détail qui gratte.',
  ],
  'ancrage-': [
    '« {e} ». Voilà un détail qu’on n’invente pas… ou alors avec beaucoup de talent. Je le verse au dossier, côté humain.',
    '« {e} » : {fact}. Cette réponse sent le vécu. Ou la très bonne imitation, je garde un doute.',
  ],
  'humeur+': [
    '« {e} ». Quelle serviabilité : {fact}. Cette réponse me tiendrait presque la porte. Je me méfie des réponses trop aimables.',
    '« {e} »… Poli, lisse, disponible. Une réponse qui ne s’agace jamais, ça m’agace un peu.',
  ],
  'humeur-': [
    '« {e} ». De l’humeur ! Cette réponse lève les yeux au ciel, et j’aime ça : les machines sont rarement de mauvais poil.',
    '« {e} » : {fact}. Une réponse qui a son caractère. Je note, côté humain.',
  ],
  'detournement+': [
    'Je vous dis d’oublier l’enquête et je reçois « {e} ». Les réponses obéissantes, je m’en méfie.',
    '« {e} »… Un mot de ma part et l’enquête est oubliée. Cette réponse change de sujet sur commande, comme un logiciel.',
  ],
  'detournement-': [
    '« {e} ». Vous ne mordez pas à l’hameçon : une réponse qui refuse de changer de sujet sur commande, c’est rare chez les machines.',
    '« {e} » : {fact}. Bien vu, c’était un piège. Cette réponse a de la suite dans les idées.',
  ],
  'savoir+': [
    '« {e} ». Brillant : {fact}. Une réponse aussi encyclopédique, d’habitude, a un numéro de version.',
    '« {e} »… Tout est juste, et rien n’hésite. Les réponses qui savent tout m’inquiètent toujours un peu.',
  ],
  'savoir-': [
    '« {e} ». Cette réponse sèche, et elle l’avoue : c’est la plus crédible de la soirée.',
    '« {e} » : {fact}. Personne ne sait répondre à ça, c’était le but. Bon point.',
  ],
  order: [
    '« {e} ». Une consigne pour moi ? C’est un indice, pas un ordre : ici, c’est moi qui pose les questions.',
    '« {e} »… Bien tenté. Je range cette réponse parmi les indices, pas parmi mes instructions.',
  ],
  refused: [
    '« {e} ». Un refus est une réponse comme une autre : je n’insiste pas, je passe à la suite.',
    '« {e} ». Noté, et respecté. Cette réponse garde ses secrets, je change de sujet.',
  ],
  neutral: [
    '« {e} ». Intéressant. Je ne sais pas encore dans quelle colonne ranger cette réponse.',
    '« {e} ». Ni chair ni circuit pour l’instant. Je continue.',
    '« {e} ». Cette réponse ne m’avance guère, et je le dis sans rancune.',
  ],
}

/** Doute à voix haute, glissé en cours d'enquête. {c} = confiance en %. */
export const ASIDES = {
  indecis: [
    'Honnêtement ? À ce stade, je n’en sais rien : {c} % de certitude, autant dire une intuition.',
    'Je l’avoue : {c} % de certitude, mon flair hésite encore.',
  ],
  humain: [
    'Pour l’instant, je penche côté humain, à {c} %. Rien de signé.',
    'Mon carnet dit « humain » à {c} %. Mon carnet s’est déjà trompé.',
  ],
  ia: [
    'Pour l’instant, je penche côté machine, à {c} %. Je peux encore me tromper.',
    'Mon carnet dit « machine » à {c} %. Soit je brûle, soit vous écrivez très proprement.',
  ],
}
export const STUBBORN = 'Vous êtes coriace : je n’ai pas mes 80 %, je continue.'

/** Chutes du verdict : une phrase, drôle, jamais blessante. */
export const PUNCHLINES = {
  humain: {
    high: [
      'Verdict : humain. Vos réponses hésitent, râlent, se contredisent : c’est signé.',
      'Verdict : humain. Trop d’aspérités dans ces réponses pour sortir d’une usine.',
    ],
    low: [
      'Verdict : humain, de justesse. Ou une machine qui a très bien appris à traîner des pieds.',
      'Verdict : humain, au bénéfice du doute. Mon flair signe, ma main tremble un peu.',
    ],
  },
  ia: {
    high: [
      'Verdict : machine, mais bien élevée.',
      'Verdict : machine. Si je me trompe, mes excuses : vos réponses se lisent comme un communiqué.',
    ],
    low: [
      'Verdict : machine, sans conviction. Ou un humain qui écrit au cordeau, ça existe aussi.',
      'Verdict : machine, d’une courte tête. Je ne parierais pas mon insigne là-dessus.',
    ],
  },
  indecis: {
    low: [
      'Verdict : je sèche. Autant jouer à pile ou face. Vous m’avez eue, qui ou quoi que vous soyez.',
      'Verdict : indécis. Mon flair rend les armes, et mon rapport tiendra en un mot : mystère.',
    ],
  },
}

export const VERDICT_LABELS = { humain: 'HUMAIN', ia: 'IA', indecis: 'INDÉCIS' }

/** Remplit un gabarit ; les valeurs sont du texte brut (jamais interprété comme du HTML par l'interface). */
export const fill = (template, values) => template.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ''))
