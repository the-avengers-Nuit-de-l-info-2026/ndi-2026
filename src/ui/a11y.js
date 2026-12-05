import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { REDUCED_MOTION_QUERY, systemReducedMotion, useSettings } from '../store'
import { ROOMS } from '../data/rooms'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Contrôles atteignables au clavier dans un conteneur (hors zones inertes ou masquées). */
export function focusables(node) {
  if (!node) return []
  return [...node.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest('[inert], [hidden], [aria-hidden="true"]'))
}

/** Vrai si la touche Espace revient à l'élément qui a le focus (bouton, lien, champ) plutôt qu'à un raccourci global. */
export function ownsSpace(target) {
  return typeof target?.closest === 'function' && Boolean(target.closest('button, a[href], input, textarea, select, [role="button"], [contenteditable="true"]'))
}

/** Nom accessible simple d'un contrôle (aria-label, sinon son texte). */
const nameOf = (el) => (el.getAttribute?.('aria-label') ?? el.textContent ?? '').trim()

/** Élément à qui rendre le focus : l'ouvreur s'il est encore là, sinon son jumeau remonté (même nom, même balise). */
export function returnTarget(opener, doc = globalThis.document) {
  if (!opener || opener === doc?.body || typeof opener.focus !== 'function') return null
  if (opener.isConnected) return opener
  const name = nameOf(opener)
  if (!name) return null
  return focusables(doc.body).find((el) => el.tagName === opener.tagName && nameOf(el) === name) ?? null
}

/** Met le focus dans le panneau, sauf s'il y est déjà : élément `data-autofocus`, sinon le premier contrôle, sinon le panneau. */
export function focusInto(node, doc = document) {
  if (node.contains(doc.activeElement)) return
  const first = node.querySelector('[data-autofocus]') ?? focusables(node)[0]
  if (first) {
    first.focus()
    return
  }
  node.tabIndex = -1
  node.focus()
}

/** Tab et Maj+Tab tournent en boucle dans le panneau (le focus revient aussi dedans s'il en était sorti). */
export function trapTab(node, e, doc = document) {
  if (e.key !== 'Tab') return
  const list = focusables(node)
  if (!list.length) {
    e.preventDefault() // rien à focaliser : Tab ne sort pas du panneau pour autant
    return
  }
  const active = doc.activeElement
  const outside = !node.contains(active)
  const target = e.shiftKey ? list.at(-1) : list[0] // où l'on va quand on sort d'un bout
  const edge = e.shiftKey ? list[0] : list.at(-1) // le bout qu'on quitte
  if (active !== edge && !outside) return
  e.preventDefault()
  target.focus()
}

/**
 * Panneau modal accessible : à l'ouverture le focus entre dans le panneau (élément `data-autofocus`, sinon le premier
 * contrôle), Tab et Maj+Tab tournent en boucle à l'intérieur, et à la fermeture le focus revient à l'élément qui l'a
 * ouvert, ou à son jumeau quand l'écran a été remonté (menu pause). Renvoie la ref à poser sur le conteneur du panneau.
 */
export function useDialog() {
  const ref = useRef(null)
  const [opener] = useState(() => globalThis.document?.activeElement ?? null)

  useEffect(() => {
    const node = ref.current
    if (!node) return
    focusInto(node)
    const onKey = (e) => trapTab(node, e)
    node.addEventListener('keydown', onKey)
    return () => {
      node.removeEventListener('keydown', onKey)
      returnTarget(opener)?.focus()
    }
  }, [opener])

  return ref
}

/** Suit la préférence du système (elle peut changer pendant la visite). */
function onSystemMotion(cb) {
  const mq = globalThis.matchMedia?.(REDUCED_MOTION_QUERY)
  mq?.addEventListener?.('change', cb)
  return () => mq?.removeEventListener?.('change', cb)
}

/** Préférence « réduire les animations » du système, suivie en direct. */
export function useSystemReducedMotion() {
  return useSyncExternalStore(onSystemMotion, systemReducedMotion, () => false)
}

/** Animations réduites : le réglage du musée **ou** la préférence du système, l'un suffit. */
export function useReducedMotion() {
  const setting = useSettings((s) => s.reducedMotion)
  const system = useSystemReducedMotion()
  return setting || system
}

/** Pose `data-reduce-motion` sur `<html>` quand les animations sont réduites : la feuille de style s'en sert partout. */
export function useMotionFlag() {
  const reduce = useReducedMotion()
  useEffect(() => {
    document.documentElement.toggleAttribute('data-reduce-motion', reduce)
  }, [reduce])
  return reduce
}

/**
 * Flèches dans une liste d'onglets (motif ARIA « tabs ») : ← → (et ↑ ↓) passent au voisin en boucle, Début et Fin aux
 * extrémités. Renvoie l'indice choisi, ou -1 si la touche ne concerne pas la liste.
 */
export function arrowIndex(key, index, count) {
  if (key === 'ArrowRight' || key === 'ArrowDown') return (index + 1) % count
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (index - 1 + count) % count
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return -1
}

export const SITE_TITLE = 'Musée de l’Avenir · 2046'
const PANEL_TITLE = {
  settings: 'Paramètres',
  customize: 'Personnaliser',
  collection: 'Collection',
  credits: 'Crédits',
  wishes: 'Vœux pour 2046',
  detective: 'Humain ou IA ?',
}

/** Titre de l'onglet pour l'écran en cours : un lecteur d'écran l'annonce, l'historique le garde. */
export function pageTitle({ screen, overlay, reading, portal }) {
  const where = PANEL_TITLE[overlay] ?? screenTitle(screen, reading, portal)
  return where ? `${where} · ${SITE_TITLE}` : SITE_TITLE
}

function screenTitle(screen, reading, portal) {
  if (screen === 'text') return 'Version texte'
  if (screen === 'paused') return 'Pause'
  if (screen !== 'playing') return ''
  if (reading !== null && ROOMS[reading]) return ROOMS[reading].title
  if (portal !== null && ROOMS[portal]) return `Monde : ${ROOMS[portal].title}`
  return 'Visite du musée'
}
