import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export const DEFAULT_SETTINGS = {
  master: 0.8,
  music: 0.45,
  voice: 1,
  sfx: 0.7,
  quality: 'high', // low | medium | high
  fov: 70,
  sensitivity: 1,
  invertY: false,
  cameraMode: 'first', // first | third
  headBob: true,
  subtitles: true,
  subtitleSize: 'medium', // small | medium | large
  reducedMotion: false, // au premier lancement et à la réinitialisation : la préférence du système (voir initialSettings)
}

/** Requête média de la préférence « réduire les animations » du système. */
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'
/** Vrai si le système demande moins d'animations. */
export const systemReducedMotion = () => Boolean(globalThis.matchMedia?.(REDUCED_MOTION_QUERY)?.matches)
/** Réglages par défaut, alignés sur la préférence du système pour les animations. */
const initialSettings = () => ({ ...DEFAULT_SETTINGS, reducedMotion: systemReducedMotion() })

export const DEFAULT_PROFILE = {
  name: 'Voyageur',
  skin: '#e0ac86',
  body: 'male', // male | female
  hairStyle: 'short', // short | parted | long | bun | bald
  beard: false,
  hair: '#3a2a1e',
  outfit: '#2f4b7c',
  pants: '#2b2b33',
  accessory: 'none', // none | glasses | cap | hat
}

/** Apparence d'Aurélien, le guide. */
export const GUIDE_LOOK = {
  skin: '#e6bf9d',
  hairStyle: 'parted',
  hair: '#b9b6b0',
  outfit: '#5a0f1e',
  pants: '#1b1618',
  accessory: 'none',
  body: 'male',
  beard: true,
}

/** Réglages et profil du visiteur : sauvegardés dans le navigateur. */
export const useSettings = create(
  persist(
    (set) => ({
      ...initialSettings(),
      profile: { ...DEFAULT_PROFILE },
      setSetting: (key, value) => set({ [key]: value }),
      setProfile: (patch) => set((s) => ({ profile: { ...s.profile, ...patch } })),
      resetSettings: () => set(initialSettings()),
      resetProfile: () => set({ profile: { ...DEFAULT_PROFILE } }),
    }),
    { name: 'musee-avenir-v1', version: 1 },
  ),
)

/** État de la partie en cours (non sauvegardé). */
export const useGame = create((set) => ({
  screen: 'title', // title | playing | paused | text
  textBack: 'title', // écran où ramène le retour de la version texte (title | paused)
  overlay: null, // settings | customize | credits | collection | wishes | detective | null
  reading: null, // index de la salle ouverte en lecture plein écran
  seen: [], // salles vues
  zoneTitle: null, // { text, key } titre de zone affiché au centre
  nearRoom: -1, // salle dans laquelle se trouve le joueur
  nearExhibit: -1, // œuvre à portée d'interaction
  nearGuide: false,
  subtitle: null, // { text, p } sous-titres du guide
  objective: '',
  runId: 0,
  tourDone: false,
  voiceEngine: 'unknown', // elevenlabs | recorded | browser | unknown
  listening: null, // index de la salle dont l'audio-guide joue
  portal: null, // index de la salle dont on visite le monde (derrière son portail)
  gateFx: null, // { key, accent } fondu de passage du portail
  nearGate: -1, // portail à portée
  tour: null, // { k, n, phase, year, era, label } progression de la visite du monde
  tourPaused: false,
  wishRoom: null, // monde d'où l'on écrit un vœu pour 2046 (id de salle)
  nearDetective: false, // l'inspectrice Kessler est à portée (salle V)
  detectiveResume: false, // l'interrogatoire a été ouvert en pleine visite : on la reprend à la fermeture
  caseNote: null, // { text, key } ligne de sortie de l'inspectrice, affichée quelques secondes

  setScreen: (screen) => set({ screen }),
  setOverlay: (overlay) => set({ overlay }),
  openReading: (i) =>
    set((s) => ({ reading: i, seen: s.seen.includes(i) ? s.seen : [...s.seen, i] })),
  closeReading: () => set({ reading: null, listening: null }),
  markSeen: (i) => set((s) => (s.seen.includes(i) ? {} : { seen: [...s.seen, i] })),
  showZone: (text) => set({ zoneTitle: { text, key: Date.now() } }),
  patch: (p) => set(p),
  newRun: () =>
    set((s) => ({
      runId: s.runId + 1,
      seen: [],
      reading: null,
      listening: null,
      subtitle: null,
      objective: '',
      tourDone: false,
      nearRoom: -1,
      nearExhibit: -1,
      zoneTitle: null,
      portal: null,
      gateFx: null,
      nearGate: -1,
      tour: null,
      tourPaused: false,
      nearDetective: false,
    })),
}))

// Aide au débogage en développement uniquement.
if (import.meta.env.DEV) {
  window.__game = useGame
  window.__world = null
}
