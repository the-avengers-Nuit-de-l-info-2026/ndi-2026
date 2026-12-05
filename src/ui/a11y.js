import { useEffect, useRef, useState } from 'react'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Contrôles atteignables au clavier dans un conteneur (hors zones inertes ou masquées). */
export function focusables(node) {
  if (!node) return []
  return [...node.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest('[inert], [hidden], [aria-hidden="true"]'))
}

/**
 * Panneau modal accessible : à l'ouverture le focus entre dans le panneau (élément `data-autofocus`, sinon le premier
 * contrôle), Tab et Maj+Tab tournent en boucle à l'intérieur, et à la fermeture le focus revient à l'élément qui l'a
 * ouvert s'il est encore dans la page. Renvoie la ref à poser sur le conteneur du panneau.
 */
export function useDialog() {
  const ref = useRef(null)
  const [opener] = useState(() => globalThis.document?.activeElement ?? null)

  useEffect(() => {
    const node = ref.current
    if (!node) return
    if (!node.contains(document.activeElement)) {
      const first = node.querySelector('[data-autofocus]') ?? focusables(node)[0]
      if (first) first.focus()
      else {
        node.tabIndex = -1
        node.focus()
      }
    }
    const onKey = (e) => {
      if (e.key !== 'Tab') return
      const list = focusables(node)
      if (!list.length) {
        e.preventDefault()
        return
      }
      const first = list[0]
      const last = list.at(-1)
      const active = document.activeElement
      if (e.shiftKey && (active === first || !node.contains(active))) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && (active === last || !node.contains(active))) {
        e.preventDefault()
        first.focus()
      }
    }
    node.addEventListener('keydown', onKey)
    return () => {
      node.removeEventListener('keydown', onKey)
      if (opener?.isConnected && opener !== document.body && typeof opener.focus === 'function') opener.focus()
    }
  }, [opener])

  return ref
}
