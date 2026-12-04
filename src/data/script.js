import { INTRO, ROMAN, ROOMS } from './rooms'

// Répliques du guide (lues par ElevenLabs, ou par la voix du navigateur en secours).
export const GUIDE_NAME = 'Aurélien'

export const greeting = (name) =>
  `Bienvenue au Musée de l'Avenir, ${name}. Je suis ${GUIDE_NAME}, votre guide. ` +
  `Vous revenez de 2046, n'est-ce pas ? Vos souvenirs s'effacent déjà. Suivez-moi, nous n'avons pas de temps à perdre.`

export const callLine = 'Par ici, je vous attends.'

export const narration = (i) =>
  `Salle ${ROMAN[i]}. ${ROOMS[i].title}, ${ROOMS[i].year}. ${ROOMS[i].text}`

export const farewell = (name) =>
  `Voilà, ${name}. Notre visite s'achève. Vous pouvez désormais flâner librement dans le musée, ` +
  `et revoir chaque œuvre à votre rythme. Rappelez-vous : l'avenir se construit, une nuit après l'autre.`

export const hallLine = INTRO.text

/** Durée estimée de lecture à voix haute (≈ 15 caractères par seconde), au format m:ss. */
export function duration(text) {
  const sec = Math.max(5, Math.round(text.length / 15))
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
}
