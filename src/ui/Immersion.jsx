import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { audio } from '../audio'
import { ROOMS } from '../data/rooms'
import { PHOTOS } from '../data/photos'
import { ERA_LABEL, PRESENT, Y0, Y1, eraOf, eventsOf, initials } from '../data/timeline'
import { world } from '../world/state'
import { Icon, LiveRegion, RoundButton } from './Ui'
import { ownsSpace, useDialog, useReducedMotion } from './a11y'

const STEP_MS = 7000
const pct = (y) => ((y - Y0) / (Y1 - Y0)) * 100

/** Libellé du bouton lecture : pause pendant la lecture, rejouer à la fin. */
function playLabel(playing, atEnd) {
  if (playing) return 'Pause'
  return atEnd ? 'Rejouer' : 'Lecture'
}

/** Salle en mode « voyage dans le temps » : la scène 3D reste visible, la chronologie la pilote. */
export function Immersion({ index, onClose, onRead, onPrev, onNext, hasPrev, hasNext }) {
  const room = ROOMS[index]
  const events = useMemo(() => eventsOf(room.id), [room.id])
  const reduced = useReducedMotion() // réglage ou préférence du système : pas de lecture automatique
  const [ev, setEv] = useState(0)
  const [playing, setPlaying] = useState(!reduced)
  const dialog = useDialog()
  const [tick, setTick] = useState(0) // relance l'animation de la barre de progression
  // nouvelle salle → on repart de 2006, sans démonter le composant (le bouton « Salle suivante » garde le focus)
  const [shownIndex, setShownIndex] = useState(index)
  if (index !== shownIndex) {
    setShownIndex(index)
    setEv(0)
    setPlaying(!reduced)
    setTick((n) => n + 1)
  }
  const cur = events[ev] ?? events[0] // rendu écarté juste après un changement de salle : ev n'est pas encore remis à zéro
  const era = eraOf(cur.y)
  const timer = useRef(null)

  // pilote la scène 3D
  useEffect(() => {
    const tl = world.tl
    tl.room = index
    tl.t = (cur.y - Y0) / (Y1 - Y0)
    tl.person = !!cur.p
    tl.fiction = !!cur.p?.fiction
    tl.pid += 1
    if (cur.p) audio.open()
    return () => {
      // la scène retombe à « aujourd'hui » quand on quitte
    }
  }, [index, ev]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(
    () => () => {
      world.tl.room = -1
      world.tl.person = false
    },
    [],
  )

  // lecture automatique, événement par événement
  useEffect(() => {
    if (!playing) return
    timer.current = setTimeout(() => {
      if (ev < events.length - 1) setEv(ev + 1)
      else setPlaying(false)
    }, STEP_MS)
    return () => clearTimeout(timer.current)
  }, [playing, ev, events.length, tick])

  const pick = (k) => {
    audio.click()
    setEv(k)
    setTick((n) => n + 1)
  }
  const toggle = () => {
    audio.click()
    if (!playing && ev === events.length - 1) setEv(0)
    setPlaying((p) => !p)
    setTick((n) => n + 1)
  }

  // gestionnaire clavier toujours à jour, mais abonné une seule fois (et non à chaque rendu)
  const onKey = useEffectEvent((e) => {
    if (e.code === 'Space' && !ownsSpace(e.target)) {
      e.preventDefault()
      toggle()
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') e.preventDefault()
    if (e.key === 'ArrowRight' && ev < events.length - 1) pick(ev + 1)
    if (e.key === 'ArrowLeft' && ev > 0) pick(ev - 1)
  })
  useEffect(() => {
    const h = (e) => onKey(e)
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  return (
    <div className={`imm imm--${era}`} style={{ '--accent': room.accent }} role="dialog" aria-modal="true" aria-label={`Voyage dans le temps : ${room.title}`} ref={dialog}>
      <header className="imm__top">
        <div className="imm__title">
          <small>
            Salle {index + 1}/{ROOMS.length} · {room.year}
          </small>
          <h2>{room.title}</h2>
        </div>
        <div className="imm__topbtns">
          <button className="imm__link" onClick={onRead}>
            <Icon name="headphones" /> Lire le récit
          </button>
          <RoundButton icon="close" label="Quitter (Échap)" onClick={onClose} />
        </div>
      </header>

      <div className="imm__year" aria-hidden="true" key={cur.y}>
        {cur.y}
      </div>

      <LiveRegion text={`${cur.y} : ${cur.t}. ${cur.d}`} />
      <section className="imm__card" key={ev}>
        <span className={`imm__era imm__era--${era}`}>{ERA_LABEL[era]}</span>
        <h3>{cur.t}</h3>
        <p>{cur.d}</p>
        {cur.p && (
          <div className="imm__person">
            {/* vraie personne : son portrait (sous licence libre, crédité dans les crédits du jeu) */}
            {!cur.p.fiction && PHOTOS[cur.p.n] ? (
              <img className="imm__photo" src={PHOTOS[cur.p.n].src} alt="" title={PHOTOS[cur.p.n].credit} />
            ) : (
              <span className={`imm__medal ${cur.p.fiction ? 'is-fiction' : ''}`} aria-hidden="true">
                {initials(cur.p.n)}
              </span>
            )}
            <span className="imm__who">
              <strong>{cur.p.n}</strong>
              <small>{cur.p.r}</small>
            </span>
            {cur.p.fiction && <span className="imm__badge">Imaginaire</span>}
          </div>
        )}
      </section>

      <footer className="imm__dock">
        <button className="round round--solid" onClick={toggle} aria-label={playLabel(playing, ev === events.length - 1)}>
          <Icon name={playing ? 'pause' : 'play'} />
        </button>

        <div className="imm__track">
          <div className="imm__rail">
            <span className="imm__fill" style={{ width: `${pct(cur.y)}%` }} />
            <span className="imm__now" style={{ left: `${pct(PRESENT)}%` }}>
              <i>Aujourd’hui</i>
            </span>
            {playing && <span className="imm__step" key={`${ev}-${tick}`} style={{ left: `${pct(cur.y)}%`, animationDuration: `${STEP_MS}ms` }} />}
            {events.map((e, k) => (
              <button
                key={e.y}
                className={`imm__dot imm__dot--${eraOf(e.y)} ${k === ev ? 'is-on' : ''} ${k < ev ? 'is-past' : ''}`}
                style={{ left: `${pct(e.y)}%` }}
                onClick={() => pick(k)}
                aria-label={`${e.y} : ${e.t}`}
                aria-current={k === ev}
              >
                <span>{e.y}</span>
              </button>
            ))}
          </div>
          <div className="imm__eras">
            <span style={{ width: `${pct(2018.5)}%` }}>Passé</span>
            <span style={{ width: `${pct(PRESENT + 0.5) - pct(2018.5)}%` }}>Présent</span>
            <span style={{ flex: 1 }}>Futur imaginé</span>
          </div>
        </div>

        <div className="imm__rooms">
          <RoundButton icon="prev" label="Salle précédente" onClick={onPrev} disabled={!hasPrev} />
          <RoundButton icon="next" label="Salle suivante" onClick={onNext} disabled={!hasNext} />
        </div>
      </footer>
    </div>
  )
}
