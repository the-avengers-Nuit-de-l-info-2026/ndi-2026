import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { audio } from '../audio'
import { useGame, useSettings } from '../store'
import { ROOMS } from '../data/rooms'
import { GUIDE_NAME, duration, narration } from '../data/script'
import { closeRoom, enterPortal, openDetective, openRoom, pause, talkToGuide } from '../world/actions'
import { Icon, LiveRegion, RoundButton } from './Ui'
import { Immersion } from './Immersion'
import { useDialog } from './a11y'

const N = ROOMS.length

/** Découpe un texte en phrases pour les sous-titres. */
function sentences(text) {
  return text.match(/[^.!?]+[.!?]*\s*/g)?.map((s) => s.trim()) ?? [text]
}

/**
 * Sous-titres du guide, phrase par phrase. La phrase en cours est aussi annoncée par une zone vivante toujours présente
 * (`live`), indépendante de l'affichage (`visual` et le réglage des sous-titres).
 */
export function Subtitles({ visual = true, live = true }) {
  const sub = useGame((s) => s.subtitle)
  const enabled = useSettings((s) => s.subtitles)
  const size = useSettings((s) => s.subtitleSize)
  const text = sub?.text
  const parts = useMemo(() => (text ? sentences(text) : []), [text])
  const said = sub ? parts[sentenceAt(parts, sub.p)] : ''
  return (
    <>
      <LiveRegion text={live ? said : ''} />
      {sub && enabled && visual && (
        <p className={`subtitle subtitle--${size}`}>
          <span className="subtitle__who">{GUIDE_NAME}</span>
          {said}
        </p>
      )}
    </>
  )
}

/** Indice de la phrase atteinte quand une proportion `p` du texte a été dite. */
function sentenceAt(parts, p) {
  const total = parts.reduce((n, s) => n + s.length, 0)
  let acc = 0
  let idx = parts.length - 1
  for (let i = 0; i < parts.length; i++) {
    acc += parts[i].length / total
    if (p <= acc) {
      idx = i
      break
    }
  }
  return idx
}

export function Hud() {
  const seen = useGame((s) => s.seen)
  const zone = useGame((s) => s.zoneTitle)
  const objective = useGame((s) => s.objective)
  const nearExhibit = useGame((s) => s.nearExhibit)
  const nearGuide = useGame((s) => s.nearGuide)
  const nearGate = useGame((s) => s.nearGate)
  const nearDetective = useGame((s) => s.nearDetective)
  const voice = useSettings((s) => s.voice)
  const setSetting = useSettings((s) => s.setSetting)
  const setOverlay = useGame((s) => s.setOverlay)
  const muted = voice === 0

  const toggleSound = () => setSetting('voice', muted ? 1 : 0)
  const openCollection = () => {
    pause()
    setOverlay('collection')
  }

  // gestionnaire clavier toujours à jour, mais abonné une seule fois (et non à chaque rendu)
  const onKey = useEffectEvent((e) => {
    const g = useGame.getState()
    if (g.screen !== 'playing' || g.reading !== null) return
    if (e.ctrlKey || e.metaKey || e.altKey) return // Ctrl+C copie, Cmd+M réduit la fenêtre : pas nos raccourcis
    if (e.code === 'KeyM') toggleSound()
    if (e.code === 'KeyC') openCollection()
    if (e.code === 'KeyI') openDetective()
  })
  useEffect(() => {
    const h = (e) => onKey(e)
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  // « Collection mise à jour » quand une nouvelle salle est vue
  const [toast, setToast] = useState(null)
  const seenCount = seen.length
  const [shownCount, setShownCount] = useState(0) // dernière taille de collection annoncée
  if (seenCount !== shownCount) {
    setShownCount(seenCount)
    setToast(seenCount ? (ROOMS[seen[seenCount - 1]]?.title ?? null) : null)
  }
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3200)
    return () => clearTimeout(t)
  }, [toast, shownCount])

  // le titre de zone disparaît tout seul
  useEffect(() => {
    if (!zone) return
    const t = setTimeout(() => useGame.getState().patch({ zoneTitle: null }), 3600)
    return () => clearTimeout(t)
  }, [zone])

  // l'inspectrice a la priorité sur l'œuvre et le guide quand on se tient près d'elle (même règle que la touche E)
  const talk = nearDetective && nearGate < 0
  const exhibitPrompt = nearExhibit >= 0 && !talk ? `Voyager dans le temps · ${ROOMS[nearExhibit].title}` : null

  return (
    <div className="hud">
      <div className="hud__top">
        <div className="hud__left">
          <RoundButton icon="stack" label="Collection (C)" onClick={openCollection} />
          <RoundButton icon={muted ? 'waveOff' : 'wave'} label="Couper la voix (M)" active={!muted} aria-pressed={muted} onClick={toggleSound} />
          <RoundButton icon="search" label="Humain ou IA ? L’interrogatoire (I)" onClick={openDetective} />
        </div>
        {objective && <p className="hud__objective">{objective}</p>}
        <button className="pill" onClick={pause} aria-label="Menu (Échap)">
          <Icon name="menu" />
        </button>
      </div>

      {toast && (
        <p className="toast" key={toast}>
          Collection mise à jour<small>{toast}</small>
        </p>
      )}

      {zone && (
        <h2 className="zone" key={zone.key}>
          {zone.text}
        </h2>
      )}

      <div className="crosshair" aria-hidden="true" />

      <div className="hud__prompts">
        {nearGate >= 0 && (
          <button className="prompt prompt--gate" style={{ '--accent': ROOMS[nearGate].accent }} onClick={() => enterPortal(nearGate)}>
            <kbd aria-hidden="true">E</kbd> Entrer dans le portail · {ROOMS[nearGate].title}
          </button>
        )}
        {nearGate < 0 && exhibitPrompt && (
          <button className="prompt" onClick={() => openRoom(nearExhibit)}>
            <kbd aria-hidden="true">E</kbd> {exhibitPrompt}
          </button>
        )}
        {talk && (
          <button className="prompt prompt--talk" onClick={openDetective}>
            <kbd aria-hidden="true">E</kbd> Parler à l’inspectrice Kessler · Humain ou IA&nbsp;?
          </button>
        )}
        {nearGuide && !exhibitPrompt && !talk && nearGate < 0 && (
          <button className="prompt" onClick={talkToGuide}>
            <kbd aria-hidden="true">E</kbd> Parler à {GUIDE_NAME}
          </button>
        )}
      </div>

      <Subtitles />

      <div className="counter" aria-label={`${seen.length} salles vues sur ${N}`}>
        <strong>
          {seen.length}/{N}
        </strong>
        <small>vues</small>
      </div>
    </div>
  )
}

/* ---------- Lecture plein écran d'une œuvre ---------- */

export function Reading() {
  const i = useGame((s) => s.reading)
  const listening = useGame((s) => s.listening)
  const openReading = useGame((s) => s.openReading)
  const patch = useGame((s) => s.patch)
  const [progress, setProgress] = useState(0)
  const [view, setView] = useState('timeline')
  const room = ROOMS[i]

  // à chaque ouverture, on revient à la frise (état ajusté pendant le rendu, sans effet)
  const open = i !== null
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    setView('timeline')
  }

  const go = (n) => {
    audio.stopVoice()
    setProgress(0)
    patch({ listening: null })
    audio.click()
    openReading(n)
  }

  // gestionnaire clavier toujours à jour, mais abonné une seule fois (et non à chaque rendu)
  const onKey = useEffectEvent((e) => {
    if (e.key === 'Escape') closeRoom()
    if (view !== 'text') return
    if (e.key === 'ArrowRight' && i < N - 1) go(i + 1)
    if (e.key === 'ArrowLeft' && i > 0) go(i - 1)
  })
  useEffect(() => {
    const h = (e) => onKey(e)
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  const listen = () => {
    audio.click()
    if (listening === i) {
      audio.stopVoice()
      setProgress(0)
      patch({ listening: null })
      return
    }
    patch({ listening: i })
    audio
      .speak(narration(i), { onProgress: setProgress })
      .then(
        (r) => {
          if (r === 'ended') patch({ listening: null })
        },
        () => patch({ listening: null }),
      )
  }

  if (i === null || !room) return null
  const paragraphs = splitParagraphs(room.text)
  const on = listening === i

  if (view === 'timeline') {
    return (
      <Immersion
        index={i}
        onClose={closeRoom}
        onRead={() => setView('text')}
        onPrev={() => go(i - 1)}
        onNext={() => go(i + 1)}
        hasPrev={i > 0}
        hasNext={i < N - 1}
      />
    )
  }

  return (
    <ReadingPanel>
      <div className="reading__top">
        <span className="reading__count">
          {i + 1}/{N}
          <button className="imm__link" onClick={() => { audio.stopVoice(); patch({ listening: null }); setView('timeline') }}>
            <Icon name="play" /> Chronologie
          </button>
        </span>
        <RoundButton icon="close" label="Fermer (Échap)" onClick={closeRoom} />
      </div>

      <div className="reading__content">
        <div className="reading__head">
          <h2 id="reading-title">{room.title}</h2>
          <span className="reading__time">{duration(narration(i))}</span>
          <button
            className={`round round--solid ${on ? 'is-active' : ''}`}
            onClick={listen}
            aria-label={on ? 'Arrêter l’audio-guide' : 'Écouter l’audio-guide'}
            aria-pressed={on}
          >
            <Icon name={on ? 'pause' : 'headphones'} />
          </button>
        </div>
        <p className="reading__meta">
          {room.year} · {room.subtitle}
        </p>
        {on && <div className="reading__bar"><span style={{ width: `${progress * 100}%` }} /></div>}
        {paragraphs.map((p, k) => (
          <p key={k} className="reading__text">
            {p}
          </p>
        ))}
        <ul className="reading__tags">
          {room.tags.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </div>

      <div className="reading__nav">
        <RoundButton icon="prev" label="Salle précédente" onClick={() => go(i - 1)} disabled={i === 0} />
        <RoundButton icon="next" label="Salle suivante" onClick={() => go(i + 1)} disabled={i === N - 1} />
      </div>
    </ReadingPanel>
  )
}

/** Conteneur modal du récit d'une salle (le focus y entre, y tourne et revient à l'ouvreur). */
function ReadingPanel({ children }) {
  const dialog = useDialog()
  return (
    <div className="reading" role="dialog" aria-modal="true" aria-labelledby="reading-title" ref={dialog}>
      {children}
    </div>
  )
}

function splitParagraphs(text) {
  const s = sentences(text)
  const cut = Math.ceil(s.length / 2)
  return [s.slice(0, cut).join(' '), s.slice(cut).join(' ')].filter(Boolean)
}
