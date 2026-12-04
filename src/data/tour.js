// Visite commentée du monde de chaque salle (derrière son portail), racontée comme un documentaire.
// Chaque étape se joue en quatre temps : « Avant » (le problème), « Le déclic » (l'innovation),
// « Et alors ? » (ce que ça a changé), puis « Les personnes ».
// Les personnes réelles ne « parlent » jamais : on ne leur prête aucune citation inventée.

import { GUIDE_NAME } from './script'
import { PHOTOS } from './photos'
import { ERA_LABEL, eraOf, eventsOf } from './timeline'

const lc = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s)

/** Prénoms → silhouette de l'hologramme des personnages imaginés (f / m). */
const GENDER = {
  Sal: 'm', Daphne: 'f', Andrew: 'm', Inès: 'f', Kofi: 'm', Sylvia: 'f', Boyan: 'm', Maëlys: 'f', Ayo: 'f',
  Bob: 'm', Annie: 'f', Hana: 'f', Rafael: 'm', JB: 'm', Bertrand: 'm', André: 'm', Ivo: 'm', Noor: 'f', Tiago: 'm',
  Geoffrey: 'm', Ilya: 'm', Demis: 'm', Lee: 'm', Ashish: 'm', John: 'm', Amaru: 'm', Lucía: 'f',
  Shinya: 'm', Jennifer: 'f', Emmanuelle: 'f', Katalin: 'f', Drew: 'm', Grégoire: 'm', Jocelyne: 'f', Aïcha: 'f', Samuel: 'm',
  Patrick: 'm', Stefano: 'm', Akira: 'm', Camille: 'f', Tomás: 'm', Hugh: 'm', Edward: 'm', Marco: 'm', Léa: 'f',
  Alan: 'm', Gwynne: 'f', Katie: 'f', Idris: 'm', Ilyana: 'f',
  Muhammad: 'm', Malala: 'f', Laurence: 'f', Christiana: 'f', Naïma: 'f', Jun: 'm',
}
const TITLES = /^(dr|pr)$/i

/** Les personnes d'une étape, avec leur portrait libre de droits s'il existe. */
export function peopleOf(list = []) {
  return list.map((p) => {
    const first = p.n.split(/\s+/).find((w) => !TITLES.test(w)) ?? p.n
    return { name: p.n, role: p.r, award: p.a || '', g: GENDER[first] ?? 'm', fiction: !!p.fiction, photo: p.fiction ? null : PHOTOS[p.n] ?? null }
  })
}

const ERA_INTRO = {
  past: '',
  present: 'Entrons dans notre présent. ',
  future: 'Attention, nous franchissons la porte du futur : à partir d’ici, tout est imaginé. ',
}

/** Le pitch de chaque monde, dit à l'entrée. */
const PREMISE = {
  ecole:
    'Comment apprend-on quand l’école tient dans une poche ? En vingt ans, des vidéos gratuites, des cours d’université ouverts à tous et des tuteurs artificiels ont changé la façon d’apprendre.',
  ocean:
    'L’océan fournit une grande part de l’oxygène que nous respirons, et nous l’avons longtemps traité comme une poubelle. Voici comment des scientifiques, des ingénieurs et des États ont commencé à le réparer.',
  soleil:
    'Et si l’on allumait un petit soleil sur Terre ? C’est le pari de la fusion nucléaire : une énergie immense, sans CO₂. Suivez la course pour y arriver.',
  ciel: 'Se déplacer sans brûler de pétrole : batteries, aimants, soleil. Voici comment les voitures, les trains et les avions ont commencé à changer d’énergie.',
  ia: 'En quelques années, les machines ont appris à voir, à jouer, à parler, et même à aider les scientifiques. Voici les moments clés de l’intelligence artificielle, et les personnes qui les ont rendus possibles.',
  medecine:
    'Rajeunir une cellule, corriger l’ADN, créer un vaccin en moins d’un an, faire remarcher un homme paralysé : la médecine a vécu une révolution. La voici, étape par étape.',
  foret:
    'Les villes chauffent, manquent d’ombre et importent leur nourriture. Des botanistes et des architectes ont eu une idée folle : faire pousser la forêt dans la ville, et même sur les murs.',
  mains:
    'Une invention pensée pour une personne en situation de handicap finit souvent par servir à tout le monde. Voici des technologies qui ont rendu une marche, une voix ou un jeu à ceux qui en étaient privés.',
  etoiles:
    'Pluton, un trou noir, les premières galaxies : en vingt ans, nous avons vu l’Univers comme jamais. Et presque toujours grâce à des équipes venues de nombreux pays.',
  aube: 'Les grands progrès ne sont pas seulement des machines. Ce sont aussi des idées qui changent notre façon de vivre ensemble : prêter, étudier, protéger le climat, partager.',
}

/** La leçon à retenir, dite à la sortie. */
const TAKEAWAY = {
  ecole: 'La technologie ne remplace pas les professeurs : elle peut offrir à chacun un apprentissage à sa mesure.',
  ocean: 'Protéger l’océan, c’est aussi protéger tous ceux qui en vivent.',
  soleil: 'La fusion est passée du rêve à l’expérience réussie. Il reste à en faire une centrale, et ce sera peut-être le travail de votre génération.',
  ciel: 'Changer d’énergie, ce n’est pas renoncer à voyager.',
  ia: 'Une IA n’est ni bonne ni mauvaise : elle dépend de ceux qui la construisent, et de ceux qui la contrôlent.',
  medecine: 'Une découverte ne sert à rien tant qu’elle n’arrive pas jusqu’aux malades.',
  foret: 'Un arbre en ville, c’est de l’ombre, un air plus frais, et des voisins qui se parlent.',
  mains: 'Ce qui est conçu pour quelques-uns finit souvent par servir à tous.',
  etoiles: 'Les plus belles images de l’Univers sont le travail de milliers de personnes, de dizaines de pays.',
  aube: 'Chaque grand progrès a commencé par quelques personnes qui ont refusé de dire « c’est impossible ».',
}

const NUM = ['zéro', 'une', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix']

/** Phrase des personnes (temps 4) : jamais de citation, toujours la mention « imaginé » pour la fiction. */
function whoLine(people) {
  if (!people.length) return ''
  const desc = (p) => {
    const award = p.award ? ', ' + lc(p.award) : ''
    return `${p.name}, ${lc(p.role)}${award}`
  }
  if (people.some((p) => p.fiction)) {
    const many = people.length > 1
    return `Ce chapitre est imaginé : ${people.map(desc).join(', et ')}, ${many ? 'sont des personnages inventés' : 'est un personnage inventé'} pour ce musée.`
  }
  return `${people.length > 1 ? 'Retenez ces noms' : 'Retenez ce nom'} : ${people.map(desc).join(', et ')}.`
}

/** Les étapes de la visite : introduction, étapes en quatre temps, conclusion. */
export function tourOf(room) {
  const events = eventsOf(room.id)
  const steps = events.map((e, k) => {
    const era = eraOf(e.y)
    const first = k === 0 || eraOf(events[k - 1].y) !== era
    const people = peopleOf(e.people)
    const year = e.hook.includes(String(e.y)) ? '' : `${e.y}. `
    const beats = [
      { kind: 'hook', label: 'Avant', text: `${first ? ERA_INTRO[era] : ''}${year}${e.hook}` },
      { kind: 'how', label: 'Le déclic', text: e.how },
      { kind: 'impact', label: 'Et alors ?', text: e.impact },
    ]
    if (people.length) beats.push({ kind: 'people', label: people.length > 1 ? 'Les personnes' : 'La personne', text: whoLine(people) })
    return {
      ...e,
      era,
      eraLabel: ERA_LABEL[era],
      firstOfEra: first,
      people,
      beats,
      line: beats.map((b) => b.text).join(' '),
    }
  })
  const n = steps.length
  return {
    intro: `Bienvenue dans le monde de ${room.title}. Je suis ${GUIDE_NAME}. ${PREMISE[room.id] ?? ''} ${NUM[n] ?? n} étapes, de ${events[0].y} à ${events[n - 1].y} : à chaque fois, le problème, le déclic, et ce que ça a changé. Les dernières sont un futur imaginé. Suivez-moi.`,
    steps,
    outro: `Nous voici en ${events[n - 1].y}, au bout du chemin. Retenez une idée : ${lc(TAKEAWAY[room.id] ?? 'l’avenir se construit ensemble.')} Ce futur n’est pas écrit : il dépend de ce que nous ferons dès aujourd’hui. Le portail, derrière moi, vous ramène au musée.`,
  }
}

/**
 * Ambiance de chaque monde. sky : couleurs du ciel par époque (haut, horizon) ;
 * ground : sol des trois époques ; extra : décor propre à la salle.
 */
export const WORLDS = {
  ecole: { extra: 'books', ground: ['#6d5a44', '#8d8a83', '#2b2f4a'] },
  ocean: { extra: 'water', ground: ['#a08f6c', '#c2b48f', '#1d4f5c'] },
  soleil: { extra: 'sun', ground: ['#6a5238', '#8a8274', '#3a2a4a'] },
  ciel: { extra: 'rail', ground: ['#5e5048', '#7f8288', '#26324e'] },
  ia: { extra: 'glyphs', ground: ['#6b5540', '#8a8278', '#2e2448'] },
  medecine: { extra: 'molecules', ground: ['#6a5a50', '#8f8c8a', '#3a2440'] },
  foret: { extra: 'trees', ground: ['#5a4c38', '#6f7a5a', '#1f4a36'] },
  mains: { extra: 'lights', ground: ['#5f5044', '#87807a', '#3d2a3a'] },
  etoiles: { extra: 'space', ground: ['#4a3d34', '#5a5a62', '#141a34'] },
  aube: { extra: 'crowd', ground: ['#6a4e3c', '#8a7c70', '#3c2638'] },
}

/** Ciel par époque : [zénith, horizon]. Le futur est nocturne et lumineux. */
export const ERA_SKY = {
  past: ['#4a3322', '#d9a46a'],
  present: ['#3d79c2', '#e7eef4'],
  future: ['#070b24', '#5a3c8c'],
}
export const ERA_SUN = { past: '#ffcf96', present: '#ffffff', future: '#b9a6ff' }
export const ERA_INDEX = { past: 0, present: 1, future: 2 }
