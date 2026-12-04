// Visite commentée du monde de chaque salle (derrière son portail).
// Aurélien raconte chaque époque ; les personnes réelles ne « parlent » jamais à sa place :
// on ne leur prête aucune citation inventée.

import { GUIDE_NAME } from './script'
import { ERA_LABEL, eraOf, eventsOf } from './timeline'

const lc = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s)

/** Prénoms → silhouette de l'hologramme (f / m). */
const GENDER = {
  Sal: 'm', Daphne: 'f', Andrew: 'm', Inès: 'f', Kofi: 'm', Sylvia: 'f', Boyan: 'm', Maëlys: 'f', Ayo: 'f',
  Bob: 'm', Annie: 'f', Hana: 'f', Rafael: 'm', Elon: 'm', Bertrand: 'm', André: 'm', Noor: 'f', Tiago: 'm',
  David: 'm', Amaru: 'm', Lucía: 'f', Shinya: 'm', Jennifer: 'f', Emmanuelle: 'f', Katalin: 'f', Drew: 'm',
  Demis: 'm', John: 'm', Aïcha: 'f', Samuel: 'm', Patrick: 'm', Stefano: 'm', Akira: 'm', Camille: 'f',
  Tomás: 'm', Hugh: 'm', Edward: 'm', Marco: 'm', Léa: 'f', Katie: 'f', Idris: 'm', Ilyana: 'f',
  Muhammad: 'm', Malala: 'f', Naïma: 'f', Jun: 'm',
}
const TITLES = /^(dr|pr|k\.)$/i

/** « Jennifer Doudna et Emmanuelle Charpentier » → deux silhouettes. */
export function peopleOf(p) {
  if (!p) return []
  return p.n.split(/\s+et\s+/).map((name) => {
    const first = name.split(/\s+/).find((w) => !TITLES.test(w)) ?? name
    return { name, g: GENDER[first] ?? 'm', fiction: !!p.fiction }
  })
}

const ERA_INTRO = {
  past: 'Nous voici dans le passé.',
  present: 'Entrons dans notre présent.',
  future: 'Franchissons maintenant la porte du futur. Attention : à partir d’ici, tout est imaginé.',
}

function personLine(p) {
  if (!p) return ''
  const many = /\s+et\s+/.test(p.n)
  if (p.fiction) return ` ${p.n}, ${lc(p.r)}, ${many ? 'sont des personnages imaginés' : 'est un personnage imaginé'} pour ce musée.`
  return ` ${many ? 'Retenez ces noms' : 'Retenez ce nom'} : ${p.n}, ${lc(p.r)}.`
}

/** Les étapes de la visite : introduction, six dates, conclusion. */
export function tourOf(room) {
  const events = eventsOf(room.id)
  const steps = events.map((e, k) => {
    const era = eraOf(e.y)
    const first = k === 0 || eraOf(events[k - 1].y) !== era
    return {
      ...e,
      era,
      eraLabel: ERA_LABEL[era],
      firstOfEra: first,
      people: peopleOf(e.p),
      line: `${first ? ERA_INTRO[era] + ' ' : ''}${e.y} — ${e.t}. ${e.d}${personLine(e.p)}`,
    }
  })
  return {
    intro: `Bienvenue dans le monde de ${room.title}. Je suis ${GUIDE_NAME}, et je vous emmène de 2006 à 2046 : d’abord le passé, puis notre présent, et enfin un futur que nous avons imaginé. Suivez-moi.`,
    steps,
    outro: `Nous voici au bout du chemin, en 2046. Ce futur n’est pas écrit : il dépend de ce que nous ferons dès aujourd’hui. Le portail, derrière moi, vous ramène au musée.`,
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
  langues: { extra: 'glyphs', ground: ['#6b5540', '#8a8278', '#2e2448'] },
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
