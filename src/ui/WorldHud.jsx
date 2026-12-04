import { useEffect, useState } from 'react'
import { audio } from '../audio'
import { countJourney } from '../services/backend'
import { useGame } from '../store'
import { ROOMS } from '../data/rooms'
import { ERA_LABEL, PRESENT, Y0, Y1, eraOf } from '../data/timeline'
import { exitPortal } from '../world/actions'
import { world } from '../world/state'
import { Subtitles } from './Hud'
import { Icon, RoundButton } from './Ui'

const pct = (y) => ((y - Y0) / (Y1 - Y0)) * 100
const send = (cmd) => {
  audio.click()
  world.tour.cmd = cmd
  const g = useGame.getState()
  if (g.tourPaused) {
    g.patch({ tourPaused: false })
  }
}

/** Interface pendant la visite du monde d'une salle. */
export function WorldHud() {
  const i = useGame((s) => s.portal)
  const tour = useGame((s) => s.tour)
  const paused = useGame((s) => s.tourPaused)
  const overlay = useGame((s) => s.overlay)
  const room = ROOMS[i]
  const isDone = tour?.phase === 'done'
  const roomId = room?.id
  const [finishers, setFinishers] = useState(null)

  // fin du voyage : on l'enregistre (une fois par navigateur) et on affiche le total
  useEffect(() => {
    if (!isDone || !roomId) return
    let live = true
    countJourney(roomId).then((n) => live && setFinishers(n))
    return () => {
      live = false
    }
  }, [isDone, roomId])

  const openWishes = () => {
    audio.click()
    const g = useGame.getState()
    g.patch({ wishRoom: roomId })
    g.setOverlay('wishes')
  }

  const togglePause = () => {
    audio.click()
    const g = useGame.getState()
    if (g.tourPaused) audio.resumeVoice()
    else audio.pauseVoice()
    g.patch({ tourPaused: !g.tourPaused })
  }

  useEffect(() => {
    const onKey = (e) => {
      const g = useGame.getState()
      if (g.gateFx || g.overlay) return // un panneau est ouvert (ex. : on écrit un vœu)
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select')) return
      if (e.key === 'Escape') exitPortal()
      if (e.code === 'Space') {
        e.preventDefault()
        togglePause()
      }
      if (e.key === 'ArrowRight') send('next')
      if (e.key === 'ArrowLeft') send('prev')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!room) return null
  const year = tour?.year ?? Y0
  const era = eraOf(year)
  const years = tour?.years ?? []
  const done = tour?.phase === 'done'
  const k = tour?.k ?? -1

  return (
    <div className={`wh wh--${era}`} style={{ '--accent': room.accent }}>
      <header className="wh__top">
        <div className="wh__title">
          <small>Monde de la salle {i + 1} · voyage dans le temps</small>
          <h2>{room.title}</h2>
          <span className={`imm__era imm__era--${era}`}>{ERA_LABEL[era]}</span>
        </div>
        <div className="wh__btns">
          <button className="imm__link" onClick={exitPortal}>
            <Icon name="close" /> Revenir au musée
          </button>
        </div>
      </header>

      <div className="wh__year" aria-live="off">
        <span>{year}</span>
        {tour?.phase === 'walk' && <small>Le temps avance…</small>}
      </div>

      <Subtitles />

      {done && !overlay && (
        <section className="wh__end" role="dialog" aria-label="Fin du voyage">
          <small>Fin du voyage · 2046</small>
          <h3>{room.title}</h3>
          <p>Vous avez traversé quarante ans d’innovations : le passé, notre présent, et un futur possible.</p>
          {finishers > 0 && (
            <p className="wh__count">
              {finishers === 1
                ? 'Vous êtes le premier voyageur à terminer ce monde !'
                : `${finishers.toLocaleString('fr-FR')} voyageurs ont terminé ce monde.`}
            </p>
          )}
          <div className="wh__endbtns">
            <button className="btn btn--primary" onClick={exitPortal}>
              Revenir au musée
            </button>
            <button className="imm__link" onClick={openWishes}>
              <Icon name="star" /> Laisser un vœu pour 2046
            </button>
            <button className="imm__link" onClick={() => send('restart')}>
              <Icon name="play" /> Revoir le voyage
            </button>
          </div>
        </section>
      )}

      <footer className="imm__dock wh__dock">
        <button className="round round--solid" onClick={togglePause} aria-label={paused ? 'Reprendre' : 'Pause'}>
          <Icon name={paused ? 'play' : 'pause'} />
        </button>
        <div className="imm__track">
          <div className="imm__rail">
            <span className="imm__fill" style={{ width: `${pct(year)}%` }} />
            <span className="imm__now" style={{ left: `${pct(PRESENT)}%` }}>
              <i>Aujourd’hui</i>
            </span>
            {years.map((y, n) => (
              <button
                key={y + '-' + n}
                className={`imm__dot imm__dot--${eraOf(y)} ${n === k ? 'is-on' : ''} ${n < k ? 'is-past' : ''}`}
                style={{ left: `${pct(y)}%` }}
                onClick={() => send({ goto: n })}
                aria-label={`Aller en ${y}`}
              >
                <span>{y}</span>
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
          <RoundButton icon="prev" label="Étape précédente (←)" onClick={() => send('prev')} />
          <RoundButton icon="next" label="Étape suivante (→)" onClick={() => send('next')} />
        </div>
      </footer>
      <p className="wh__hint">Glissez pour regarder autour de vous · Espace : pause · ← → : étapes · Échap : sortir</p>
    </div>
  )
}

/** Fondu lumineux au passage d'un portail. */
export function GateFx() {
  const fx = useGame((s) => s.gateFx)
  if (!fx) return null
  return (
    <div className="gatefx" key={fx.key} style={{ '--accent': fx.accent }} aria-live="polite">
      <div className="gatefx__swirl" />
      <div className="gatefx__text">
        <small>{fx.sub}</small>
        <strong>{fx.title}</strong>
      </div>
    </div>
  )
}
