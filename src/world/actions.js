import { audio } from '../audio'
import { useGame } from '../store'
import { ROOMS } from '../data/rooms'
import { countVisit } from '../services/backend'
import { gateFront, sideOf, world } from './state'

export const isTouch = () => window.matchMedia?.('(pointer: coarse)').matches

export function requestLock() {
  if (isTouch()) return
  const canvas = document.querySelector('.stage canvas')
  try {
    const p = canvas?.requestPointerLock?.()
    if (p?.catch) p.catch(() => {})
  } catch {
    /* le verrouillage peut être refusé juste après Échap */
  }
}

export function releaseLock() {
  if (document.pointerLockElement) document.exitPointerLock()
}

/** Ouvre la lecture plein écran d'une salle (marqueur, touche E). */
export function openRoom(i) {
  const g = useGame.getState()
  if (g.screen !== 'playing' || g.reading !== null) return
  audio.init()
  audio.open()
  releaseLock()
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
