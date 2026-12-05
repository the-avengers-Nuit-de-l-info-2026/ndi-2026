import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { audio } from '../audio'
import { countJourney } from '../services/backend'
import { useGame, useSettings } from '../store'
import { ROOMS } from '../data/rooms'
import { tourOf } from '../data/tour'
import { ERA_LABEL, PRESENT, Y0, Y1, eraOf } from '../data/timeline'
import { exitPortal } from '../world/actions'
import { world } from '../world/state'
import { Subtitles } from './Hud'
import { Icon, LiveRegion, RoundButton } from './Ui'
import { ownsSpace, useDialog } from './a11y'

const pct = (y) => ((y - Y0) / (Y1 - Y0)) * 100
const send = (cmd) => {
  audio.click()
  world.tour.cmd = cmd
  const g = useGame.getState()
  if (g.tourPaused) {
    g.patch({ tourPaused: false })
  }
}

/** Texte du temps en cours : les mots déjà prononcés par le guide s'allument. */
/** Classe d'un temps du récit : en cours, déjà vu ou à venir. */
function beatClass(i, current) {
  if (i === current) return 'is-on'
  return i < current ? 'is-done' : ''
}

function Spoken({ text }) {
  const sub = useGame((s) => s.subtitle)
  const p = sub && sub.text === text ? sub.p : 1
  const words = useMemo(() => {
    let acc = 0
    return text.split(' ').map((w) => {
      const at = acc / text.length
      acc += w.length + 1
      return { w, at }
    })
  }, [text])
  return (
    <p className="doc__text">
      {words.map(({ w, at }, i) => (
        <span key={i} className={at <= p ? 'is-said' : ''}>
          {w}{' '}
        </span>
      ))}
    </p>
  )
}

/** Carte documentaire de l'étape : chapitre, année, titre, les quatre temps. */
function StoryCard({ st, k, n, beat, showText }) {
  const b = Math.min(beat, st.beats.length - 1)
  return (
    <section className={`doc doc--${st.era}`} key={k} aria-label={`Étape ${k + 1} sur ${n}`}>
      <header className="doc__head">
        <span className="doc__chap">
          Étape {k + 1}/{n}
        </span>
        <span className={`imm__era imm__era--${st.era}`}>{st.era === 'future' ? 'Futur imaginé' : ERA_LABEL[st.era]}</span>
      </header>
      <div className="doc__year">{st.y}</div>
      <h3 className="doc__title">{st.t}</h3>
      <nav className="doc__beats" aria-label="Les temps de l’étape">
        {st.beats.map((x, i) => (
          <button key={x.kind} className={beatClass(i, b)} onClick={() => send({ beat: i })} aria-current={i === b ? 'step' : undefined}>
            <i>{i + 1}</i> {x.label}
          </button>
        ))}
      </nav>
      {showText && <Spoken text={st.beats[b].text} key={`${k}-${b}`} />}
    </section>
  )
}

/** Le chiffre qui marque, puis les personnes (photo réelle ou personnage imaginé). */
function SideCards({ st, beat }) {
  return (
    <aside className="doc__side">
      {beat >= 2 && (
        <div className="doc__stat" key={`s-${st.y}`}>
          <strong>{st.stat[0]}</strong>
          <span>{st.stat[1]}</span>
        </div>
      )}
      {beat >= 3 &&
        st.people.map((p, i) => (
          <article className={`doc__person ${p.fiction ? 'is-fiction' : ''}`} key={p.name} style={{ animationDelay: `${0.15 + i * 0.15}s` }}>
            {p.photo ? (
              <img src={p.photo.src} alt={`Portrait de ${p.name}`} loading="lazy" />
            ) : (
              <span className="doc__ph" aria-hidden="true">
                {p.name
                  .split(/\s+/)
                  .filter((w) => !/^(dr|pr)$/i.test(w))
                  .slice(0, 2)
                  .map((w) => w[0])
                  .join('')}
              </span>
            )}
            <div>
              <strong>{p.name}</strong>
              <small>{p.role}</small>
              {p.award && <em>★ {p.award}</em>}
              {p.fiction ? (
                <b className="doc__badge">Personnage imaginé</b>
              ) : (
                p.photo && (
                  <a className="doc__credit" href={p.photo.url} target="_blank" rel="noreferrer">
                    Photo : {p.photo.credit}
                  </a>
                )
              )}
            </div>
          </article>
        ))}
    </aside>
  )
}

/** Annonce d'un temps du récit pour les lecteurs d'écran : étape, temps, texte (et le chiffre au troisième temps). */
function beatNews(st, k, n, beat) {
  const b = Math.min(beat, st.beats.length - 1)
  const x = st.beats[b]
  const head = b === 0 ? `Étape ${k + 1} sur ${n}, ${st.y} : ${st.t}. ` : ''
  const stat = x.kind === 'impact' ? ` Le chiffre : ${st.stat[0]} ${st.stat[1]}.` : ''
  return `${head}${x.label} : ${x.text}${stat}`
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
  const steps = useMemo(() => (room ? tourOf(room).steps : []), [room])
  const subsOn = useSettings((s) => s.subtitles)

  // fin du voyage : on l'enregistre (une fois par navigateur) et on affiche le total
  useEffect(() => {
    if (!isDone || !roomId) return
    let live = true
    void countJourney(roomId).then((n) => live && setFinishers(n)) // ne lève jamais (null si hors ligne)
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

  // gestionnaire clavier toujours à jour, mais abonné une seule fois (et non à chaque rendu)
  const onKey = useEffectEvent((e) => {
    const g = useGame.getState()
    if (g.gateFx || g.overlay) return // un panneau est ouvert (ex. : on écrit un vœu)
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select')) return
    if (e.key === 'Escape') exitPortal()
    if (e.code === 'Space' && !ownsSpace(e.target)) {
      e.preventDefault()
      togglePause()
    }
    if (e.key === 'ArrowRight') send('next')
    if (e.key === 'ArrowLeft') send('prev')
  })
  useEffect(() => {
    const h = (e) => onKey(e)
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  if (!room) return null
  const year = tour?.year ?? Y0
  const era = eraOf(year)
  const years = tour?.years ?? []
  const done = tour?.phase === 'done'
  const k = tour?.k ?? -1
  const beat = tour?.beat ?? 0
  const atStation = (tour?.phase === 'talk' || tour?.phase === 'linger') && k >= 0 && k < steps.length
  const st = atStation ? steps[k] : null

  return (
    <div className={`wh wh--${era} ${atStation ? 'wh--doc' : ''}`} style={{ '--accent': room.accent }}>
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

      {!st && (
        <div className="wh__year" aria-live="off">
          <span>{year}</span>
          {tour?.phase === 'walk' && <small>Le temps avance…</small>}
        </div>
      )}

      {st && <StoryCard st={st} k={k} n={steps.length} beat={beat} showText={subsOn} />}
      {st && <SideCards st={st} beat={beat} />}
      {/* zones vivantes toujours présentes : le temps en cours à une étape, la voix du guide entre deux étapes */}
      <LiveRegion text={st ? beatNews(st, k, steps.length, beat) : ''} />
      <Subtitles visual={!st} live={!st} />

      {done && !overlay && (
        <JourneyEnd>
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
        </JourneyEnd>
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

/** Panneau de fin du voyage : modal, le focus y entre (« Revenir au musée ») et y reste. */
function JourneyEnd({ children }) {
  const dialog = useDialog()
  return (
    <section className="wh__end" role="dialog" aria-modal="true" aria-label="Fin du voyage" ref={dialog}>
      {children}
    </section>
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
