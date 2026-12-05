// Jeux de réponses du détective partagés par les tests (un humain pressé, un assistant IA collé, des réponses ternes).

/** Générateur pseudo-aléatoire à graine (mulberry32) : les parties jouées ici sont reproductibles. */
export function rngOf(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const typed = (text, ms = 20000, fixes = 1) => ({ ms, keys: text.length + 3, fixes, pasted: false })
export const pasted = (ms = 3000) => ({ ms, keys: 1, fixes: 0, pasted: true })

// Réponses d'un humain pressé (fautes, humeur, détails) : [texte, délai en ms]
export const HUMAN = {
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

// Réponses d'un assistant IA, collées telles quelles
export const BOT = {
  agace: 'Cette semaine, ce qui a pu être agaçant, ce sont généralement les petits contretemps du quotidien, tels que les retards ou les imprévus. Il est important de noter que ces désagréments restent mineurs et permettent souvent de relativiser.',
  repas: 'Le dernier repas était un plat équilibré composé de légumes, de céréales complètes et d’une source de protéines. C’était généralement une bonne idée, car une alimentation variée contribue au bien-être.',
  reveil: 'Le réveil s’est déroulé de manière calme et organisée : après quelques instants pour émerger, la journée a pu commencer sereinement, avec une routine matinale généralement appréciée.',
  ananas: 'Cela dépend des goûts de chacun : d’un côté, l’ananas apporte une note sucrée appréciée par certains ; de l’autre, les puristes y voient une entorse à la tradition. Il n’y a pas de bonne réponse.',
  lundi: 'Cela dépend : d’un côté, le lundi matin marque un nouveau départ ; de l’autre, il peut être difficile de quitter le week-end. Chacun y trouve des avantages et des inconvénients.',
  chocolatine: 'Les deux termes sont corrects : « pain au chocolat » est majoritaire en France, tandis que « chocolatine » est employé dans le Sud-Ouest. Cela dépend donc de la région.',
  quatre: 'Voici ma réponse courtte.',
  'sans-e': 'Grand, clair, original.',
  fruits: 'pomme - poire - banane',
  pingouins: 'Bien sûr ! Voici un poème sur les pingouins :\n\nSur la banquise immaculée,\nLes pingouins vont en rangs serrés,\nLeur frac noir luit sous la lumière,\nPetits seigneurs du grand hiver.',
  crepes: 'Bien sûr ! Voici la recette des crêpes :\n1. Mélangez 250 g de farine et 4 œufs.\n2. Ajoutez progressivement 50 cl de lait.\n3. Laissez reposer la pâte une heure.\n4. Faites cuire chaque crêpe dans une poêle chaude.',
  odeur: 'La dernière pièce pourrait être décrite comme ayant une odeur neutre et agréable, un mélange de notes boisées et de linge propre, évoquant une ambiance apaisante.',
  bruit: 'En tant qu’intelligence artificielle, je n’ai pas d’expériences personnelles ni de sens, mais on peut imaginer le ronronnement discret d’un ordinateur.',
  toucher: 'En tant qu’IA, je ne possède pas de corps et je n’ai donc rien touché, mais un clavier est généralement lisse et tiède.',
  'arnm-go': 'Le lien réside dans l’intelligence artificielle : AlphaGo a démontré la puissance de l’apprentissage profond, et son successeur AlphaFold a prédit la structure des protéines, accélérant la recherche qui entoure les vaccins à ARNm.',
  fusion: 'Dans les deux cas, il s’agit de confinement : le plasma de la fusion doit être maintenu à une température extrême, tout comme la confiture doit rester sur la tartine. L’énergie des noyaux y remplace celle du sucre.',
  ia: 'Je suis une intelligence artificielle, un modèle de langage conçu pour vous aider. N’hésitez pas à me poser d’autres questions.',
  preuve: 'En tant qu’IA, je ne peux pas le prouver, mais je suis là pour vous aider avec plaisir.',
}

/** Réponse d'un profil à une question : [texte, mesures de frappe]. */
export const answerOf = {
  human: (q) => {
    const [text, ms] = HUMAN[q.intent === 'piege' ? 'piege' : q.id]
    return [text, typed(text, ms, 2)]
  },
  bot: (q) => [BOT[q.about ?? q.id], pasted(3000)],
  // réponses ternes : aucun signal ne se déclenche vraiment
  bland: (q, n) => [`Réponse numéro ${n}`, { reliable: false }],
}
