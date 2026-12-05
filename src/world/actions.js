import { audio } from '../audio'
import { useGame } from '../store'
import { ROOMS } from '../data/rooms'
import { countVisit } from '../services/backend'
import { gateFront, sideOf, world } from './state'

export const isTouch = () => window.matchMedia?.('(pointer: coarse)').matches

export function requestLock() {
  if (isTouch()) return
  const canvas = document.querySelector('.stage canvas')
  if (!canvas?.requestPointerLock) return
  // Le verrouillage peut être refusé juste après Échap : erreur levée (anciens navigateurs) ou promesse rejetée.
  // L'exécuteur appelle requestPointerLock tout de suite (geste de l'utilisateur conservé) et transforme
  // l'erreur levée en rejet : un seul .catch couvre les deux cas.
  new Promise((resolve) => resolve(canvas.requestPointerLock())).catch(() => {})
}

export function releaseLock() {
  if (document.pointerLockElement) document.exitPointerLock()
}

/** Ouvre la lecture plein écran d'une salle (marqueur, touche E). */
export function openRoom(i) {
  const g = useGame.getState()
  if (g.screen !== 'playing' || g.reading !== null) return
  audio.init()
  audio.stopVoice() // la fiche cache les sous-titres du hall : le guide se tait plutôt que de parler sans eux
  audio.open()
  releaseLock()
  g.patch({ subtitle: null })
  g.openReading(i)
}

export function closeRoom() {
  audio.stopVoice()
  audio.click()
  useGame.getState().closeReading()
  requestLock()
}

export function pause() {
  const g = useGame.getState()
  if (g.screen !== 'playing') return
  audio.pauseVoice()
  releaseLock()
  g.setScreen('paused')
}

export function resume() {
  audio.init()
  audio.click()
  audio.resumeVoice()
  useGame.getState().setOverlay(null)
  useGame.getState().setScreen('playing')
  requestLock()
}

export function startGame() {
  audio.init()
  audio.startMusic()
  audio.click()
  const g = useGame.getState()
  g.newRun()
  g.setOverlay(null)
  g.setScreen('playing')
  g.showZone('Grand Hall')
  requestLock()
  countVisit()
}

/** Ouvre la version texte. Depuis la pause, la visite reste en place pour y revenir telle quelle. */
export function openText() {
  const g = useGame.getState()
  g.patch({ screen: 'text', textBack: g.screen === 'paused' ? 'paused' : 'title' })
}

/** Quitte la version texte vers l'écran d'où on l'a ouverte. */
export function closeText() {
  const g = useGame.getState()
  g.patch({ screen: g.textBack, textBack: 'title' })
}

export function quitToTitle() {
  audio.stopVoice()
  releaseLock()
  const g = useGame.getState()
  g.setOverlay(null)
  g.closeReading()
  g.setScreen('title')
  g.patch({ subtitle: null, objective: '' })
}

export const roomTitle = (i) => ROOMS[i]?.title ?? ''

/* ---------- Interrogatoire « Humain ou IA ? » (inspectrice Kessler) ---------- */

/** Ouvre l'interrogatoire (bouton du HUD, touche I, marqueur ou touche E près de l'inspectrice, menus). */
/** Parler au guide sans clavier (bouton du HUD) : même effet que la touche E à côté de lui. */
export function talkToGuide() {
  audio.init()
  world.talkGuide = true
}

export function openDetective() {
  const g = useGame.getState()
  if (g.overlay === 'detective') return
  const playing = g.screen === 'playing'
  audio.init()
  audio.open()
  if (playing) pause() // la visite se fige : les touches de jeu ne répondent plus pendant la saisie
  useGame.getState().patch({ overlay: 'detective', detectiveResume: playing, caseNote: null })
}

/** Ferme l'interrogatoire. `note` = ligne de sortie à afficher. La visite reprend si elle était en cours. */
export function closeDetective(note = null) {
  const g = useGame.getState()
  g.patch({ overlay: null, detectiveResume: false, caseNote: typeof note === 'string' ? { text: note, key: Date.now() } : null })
  if (g.detectiveResume && g.screen === 'paused') resume()
}

/* ---------- Portails : chaque salle ouvre sur son propre monde ---------- */

const FX_SWAP = 700 // ms : moment où l'on change de monde, au plus fort du fondu
const FX_END = 1700

export function enterPortal(i) {
  const g = useGame.getState()
  if (g.screen !== 'playing' || g.portal !== null || g.gateFx || g.reading !== null) return
  audio.init()
  audio.stopVoice()
  audio.portal()
  releaseLock()
  world.tour.cmd = null
  g.patch({
    gateFx: { key: Date.now(), to: i, accent: ROOMS[i].accent, title: ROOMS[i].title, sub: 'De 2006 à 2046' },
    subtitle: null,
    nearGate: -1,
    nearExhibit: -1,
  })
  setTimeout(() => useGame.getState().patch({ portal: i, tour: null, tourPaused: false }), FX_SWAP)
  setTimeout(() => useGame.getState().patch({ gateFx: null }), FX_END)
}

export function exitPortal() {
  const g = useGame.getState()
  if (g.portal === null || g.gateFx) return
  const i = g.portal
  audio.stopVoice()
  audio.portal()
  g.patch({ gateFx: { key: Date.now(), from: i, accent: ROOMS[i].accent, title: 'Musée de l’Avenir', sub: ROOMS[i].title }, tourPaused: false })
  requestLock() // appelé depuis un clic : le regard à la souris reprend dès le retour
  setTimeout(() => {
    // le visiteur ressort devant le portail, tourné vers la galerie
    const f = gateFront(i)
    world.player.x = -sideOf(i) * 2.9
    world.player.z = f.z
    world.player.yaw = -sideOf(i) * (Math.PI / 2)
    world.player.pitch = 0
    const s = useGame.getState()
    s.markSeen(i)
    s.patch({ portal: null, tour: null, subtitle: null })
  }, FX_SWAP)
  setTimeout(() => useGame.getState().patch({ gateFx: null }), FX_END)
}
