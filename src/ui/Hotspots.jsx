import { useEffect, useRef } from 'react'
import { useGame } from '../store'
import { ROOMS } from '../data/rooms'
import { openDetective, openRoom } from '../world/actions'
import { DETECTIVE_ROOM, world } from '../world/state'
import { Icon } from './Ui'

/** Montre ou cache un marqueur ; caché, il sort aussi de l'ordre de tabulation et des lecteurs d'écran (inert). */
const place = (el, h, show) => {
  el.style.opacity = show ? '1' : '0'
  el.style.pointerEvents = show ? 'auto' : 'none'
  if (el.hasAttribute('inert') === show) el.toggleAttribute('inert', !show) // écrit seulement quand l'état change
  if (h) el.style.transform = `translate(${h.x}px, ${h.y}px) translate(-50%, -50%)`
}

/** Marqueurs d'œuvres : œil, vignette et nom, ancrés sur chaque œuvre (comme dans la référence). Plus celui de l'inspectrice, salle V. */
export default function Hotspots() {
  const refs = useRef([])
  const inspector = useRef(null)
  const nearRoom = useGame((s) => s.nearRoom)
  const seen = useGame((s) => s.seen)

  useEffect(() => {
    let raf
    const loop = () => {
      refs.current.forEach((el, i) => {
        if (!el) return
        const h = world.hotspots[i]
        place(el, h, h?.visible && Math.abs(nearRoom - i) <= 1)
      })
      if (inspector.current) place(inspector.current, world.detective, world.detective.visible && Math.abs(nearRoom - DETECTIVE_ROOM) <= 1)
      raf = requestAnimationFrame(loop)
    }
    loop()
    return () => cancelAnimationFrame(raf)
  }, [nearRoom])

  return (
    <div className="hotspots">
      {ROOMS.map((room, i) => (
        <button
          key={room.id}
          ref={(el) => (refs.current[i] = el)}
          className={`hotspot${seen.includes(i) ? ' is-seen' : ''}`}
          onClick={() => openRoom(i)}
          aria-label={`Découvrir : ${room.title}`}
          style={{ opacity: 0 }}
        >
          <span className="hotspot__thumb" style={{ '--accent': room.accent }} />
          <span className="hotspot__eye" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </span>
          <span className="hotspot__label">{room.title}</span>
        </button>
      ))}
      <button
        ref={inspector}
        className="hotspot hotspot--detective"
        onClick={openDetective}
        aria-label="Parler à l’inspectrice Kessler : humain ou IA ?"
        style={{ opacity: 0 }}
      >
        <span className="hotspot__thumb">
          <Icon name="search" size={24} />
        </span>
        <span className="hotspot__label">Humain ou IA ?</span>
      </button>
    </div>
  )
}
