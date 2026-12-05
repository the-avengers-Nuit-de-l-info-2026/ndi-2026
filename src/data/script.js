import { INTRO, ROMAN, ROOMS } from './rooms'

// Répliques du guide (voix enregistrée de public/voice/, ElevenLabs en local, voix du navigateur en secours).
export const GUIDE_NAME = 'Aurélien'
/** Prénom du visiteur tant qu'il n'a pas choisi le sien (le même que DEFAULT_PROFILE.name). */
export const DEFAULT_NAME = 'Voyageur'

/** « , Prénom » : sans prénom, la réplique reste correcte (c'est sa version enregistrée, valable pour tous). */
const to = (name) => (name ? `, ${name}` : '')

export const greeting = (name) =>
  `Bienvenue au Musée de l'Avenir${to(name)}. Je suis ${GUIDE_NAME}, votre guide. ` +
  `Vous revenez de 2046, n'est-ce pas ? Vos souvenirs s'effacent déjà. Suivez-moi, nous n'avons pas de temps à perdre.`

export const callLine = 'Par ici, je vous attends.'

export const narration = (i) =>
  `Salle ${ROMAN[i]}. ${ROOMS[i].title}, ${ROOMS[i].year}. ${ROOMS[i].text}`

export const farewell = (name) =>
  `Voilà${to(name)}. Notre visite s'achève. Vous pouvez désormais flâner librement dans le musée, ` +
  `et revoir chaque œuvre à votre rythme. Rappelez-vous : l'avenir se construit, une nuit après l'autre.`

export const hallLine = INTRO.text

/** Réplique d'essai des réglages audio. */
export const voiceTest = `Bonjour, je suis ${GUIDE_NAME}, votre guide au Musée de l’Avenir.`

/** Clé d'une réplique enregistrée (public/voice/index.json) : empreinte cyrb53 du texte exact, en base 36. */
export function voiceKey(text) {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

/** Durée estimée de lecture à voix haute (≈ 15 caractères par seconde), au format m:ss. */
export function duration(text) {
  const sec = Math.max(5, Math.round(text.length / 15))
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
}
