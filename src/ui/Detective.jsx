import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { audio } from '../audio'
import { MAX_CHARS, createInterrogation } from '../chatbot/engine'
import { DETECTIVE_NAME } from '../chatbot/questions'
import { createRemoteProvider } from '../chatbot/remote'
import { useGame, useSettings } from '../store'
import { closeDetective, isTouch } from '../world/actions'
import { Sheet } from './Menus'
import { Btn, Toggle } from './Ui'

// Répliques écrites par un modèle de langage quand le serveur local en propose un ; sinon, moteur hors ligne.
// L'état du serveur est déjà connu du moteur audio dans la plupart des visites : on évite une requête.
const remoteProvider = createRemoteProvider({ known: () => audio.status })

/** Dernière réplique de l'inspectrice dans le fil (pour la lire quand on active la voix). */
const lastBot = (messages) => Math.max(0, messages.findLastIndex((m) => m.from === 'bot'))

const typing = (el) => !!el?.closest?.('input, textarea, select, [contenteditable="true"]')
const freshKeys = () => ({ at: performance.now(), keys: 0, fixes: 0, pasted: false })
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1)

/** Le verdict, rendu dans le fil : libellé, confiance, trois raisons qui citent le visiteur, doute avoué. */
function Verdict({ v }) {
  return (
    <div className={`verdict verdict--${v.verdict}`}>
      <p className="verdict__kicker">Verdict de l’inspectrice</p>
      <p className="verdict__label">
        {v.label} <span className="verdict__pct">à {v.confiance} %</span>
      </p>
      <div className="verdict__bar" aria-hidden="true">
        <span style={{ width: `${v.confiance}%` }} />
      </div>
      <p className="verdict__line">{v.chute}</p>
      <p className="verdict__head">Mes trois raisons</p>
      <ol className="verdict__reasons">
        {v.raisons.map((r) => (
          <li key={`${r.reponse}-${r.indice}`}>
            <span className="verdict__ref">Réponse {r.reponse}</span>{' '}
            <span className="verdict__quote">« {r.citation} »</span>
            <span> : {lower(r.indice)}.</span>
          </li>
        ))}
      </ol>
      <p className="verdict__head">Mon doute</p>
      <p className="verdict__doubt">{v.doute}</p>
    </div>
  )
}

/** Ligne de sortie (« Affaire classée sans suite ») affichée quelques secondes après avoir quitté. */
export function CaseNote() {
  const note = useGame((s) => s.caseNote)
  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => useGame.getState().patch({ caseNote: null }), 7000)
    return () => clearTimeout(t)
  }, [note])
  if (!note) return null
  return (
    <p className="casenote" role="status" key={note.key}>
      <span className="casenote__who">{DETECTIVE_NAME}</span>
      {note.text}
    </p>
  )
}

/**
 * Fenêtre de l'interrogatoire « Humain ou IA ? ». Sur le site statique, tout se joue dans le navigateur.
 * Avec le serveur local et une clé, un modèle de langage écrit les répliques (src/chatbot/remote.js) ;
 * l'inspectrice le dit alors avant la première question.
 */
export function DetectiveSheet({ onClose = closeDetective, replyProvider = remoteProvider }) {
  const [game, setGame] = useState(() => createInterrogation({ replyProvider }))
  const [view, setView] = useState(() => game.getState())
  const [draft, setDraft] = useState('')
  const [aloud, setAloud] = useState(false)
  const [assist, setAssist] = useState(false)
  const voice = useSettings((s) => s.voice)
  const setSetting = useSettings((s) => s.setSetting)
  const muted = voice === 0

  const log = useRef(null)
  const field = useRef(null)
  const again = useRef(null)
  const begin = useRef(null)
  const meter = useRef(freshKeys())
  const spoken = useRef(1) // nombre de répliques déjà lues (la voix est facultative, coupée au départ)
  const spoke = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const { phase, messages, busy } = view
  const last = messages.length

  // Chaque nouvelle réplique : on suit le fil, on rend le focus au bon endroit, on relance le chronomètre.
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
    if (phase === 'intro') begin.current?.focus()
    if (phase === 'question' && !busy) {
      meter.current = freshKeys()
      field.current?.focus()
    }
    if (phase === 'verdict') again.current?.focus()
  }, [last, phase, busy])

  // Voix facultative (celle du musée, audio.js) : coupée par la touche M comme partout ailleurs.
  // On ne touche à la voix que si l'inspectrice a parlé : le récit du guide, en pause, n'est pas interrompu.
  const hush = () => {
    if (spoke.current) audio.stopVoice()
    spoke.current = false
  }
  useEffect(() => {
    const fresh = messages.slice(spoken.current).filter((m) => m.from === 'bot')
    spoken.current = messages.length
    if (!aloud || muted) return hush()
    if (fresh.length) {
      spoke.current = true
      // la voix est un plus : si elle échoue, le texte reste à l'écran
      audio.speak(fresh.map((m) => m.text).join(' ')).catch(() => {})
    }
  }, [messages, aloud, muted])
  useEffect(() => () => spoke.current && audio.stopVoice(), [])

  const quit = () => {
    const done = game.getState().phase === 'verdict'
    const line = done ? null : game.quit()
    hush()
    onClose(line)
  }

  // Échap quitte à tout moment ; M coupe ou remet la voix (sauf pendant la saisie, où « m » est une lettre) ;
  // Page précédente et Page suivante font défiler le fil depuis n'importe où, champ de saisie compris.
  const onKey = useEffectEvent((e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      quit()
    } else if ((e.key === 'PageUp' || e.key === 'PageDown') && log.current) {
      e.preventDefault()
      const page = Math.max(40, log.current.clientHeight * 0.9)
      log.current.scrollTop += e.key === 'PageUp' ? -page : page
    } else if (e.code === 'KeyM' && !typing(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      setSetting('voice', muted ? 1 : 0)
    }
  })
  useEffect(() => {
    const h = (e) => onKey(e)
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  const start = () => setView(game.start())

  const send = async (e) => {
    e?.preventDefault()
    const text = draft.trim()
    if (!text || busy || phase !== 'question') return
    const m = meter.current
    const metrics = { ms: performance.now() - m.at, keys: m.keys, fixes: m.fixes, pasted: m.pasted, reliable: !assist && !isTouch() }
    setDraft('')
    const pending = game.answer(text, metrics)
    setView(game.getState()) // la réponse du visiteur s'affiche tout de suite
    const next = await pending
    if (alive.current) setView(next)
  }

  const replay = () => {
    hush()
    const g = createInterrogation({ replyProvider })
    spoken.current = 1
    setGame(g)
    setDraft('')
    setView(g.getState())
  }

  const onFieldKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void send()
      return
    }
    if (e.key === 'Backspace' || e.key === 'Delete') meter.current.fixes++
    if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete') meter.current.keys++
  }

  // activer la voix lit la dernière réplique (la question en cours), pas tout l'historique
  const readAloud = (on) => {
    if (on) spoken.current = lastBot(game.getState().messages)
    setAloud(on)
  }

  const left = MAX_CHARS - draft.length
  const asking = phase === 'question'

  return (
    <Sheet title="Humain ou IA ?" onClose={quit} wide className="sheet--chat">
      <div className="chat">
        <p className="chat__status">
          <span>
            <strong>{DETECTIVE_NAME}</strong> · personnage imaginaire de 2046
          </span>
          <span className="chat__count">
            {asking && `Question ${Math.min(view.count + 1, view.max)} sur ${view.max} au plus`}
            {phase === 'intro' && `${view.min} à ${view.max} questions`}
            {phase === 'verdict' && `Verdict après ${view.count} réponses`}
          </span>
        </p>

        <div className="chat__log" ref={log} role="log" aria-live="polite" aria-label="Interrogatoire">
          {messages.map((m) => (
            <div key={m.id} className={`chat__msg chat__msg--${m.from} chat__msg--${m.kind}`}>
              <span className="chat__who">{m.from === 'bot' ? DETECTIVE_NAME : 'Vous'}</span>
              {m.kind === 'verdict' ? <Verdict v={view.verdict} /> : <p>{m.text}</p>}
            </div>
          ))}
          {busy && <p className="chat__wait">L’inspectrice relit ses notes…</p>}
        </div>

        {phase === 'intro' && (
          <div className="chat__actions">
            <Btn ref={begin} variant="primary" onClick={start}>
              Commencer l’interrogatoire
            </Btn>
          </div>
        )}

        {asking && (
          <form className="chat__form" onSubmit={send}>
            <label className="chat__label" htmlFor="chat-reply">
              Votre réponse <small>(Entrée pour envoyer, Maj + Entrée pour aller à la ligne)</small>
            </label>
            <div className="chat__row">
              <textarea
                id="chat-reply"
                ref={field}
                className="input chat__field"
                rows={2}
                value={draft}
                maxLength={MAX_CHARS}
                placeholder="Répondez comme vous voulez, ou pas du tout."
                onChange={(e) => setDraft(e.target.value.slice(0, MAX_CHARS))}
                onKeyDown={onFieldKey}
                onPaste={() => (meter.current.pasted = true)}
                aria-describedby="chat-hint"
              />
              <button className="btn btn--primary" type="submit" disabled={busy || !draft.trim()}>
                Envoyer
              </button>
            </div>
            <p className="chat__hint" id="chat-hint">
              {left < 80 ? `${left} caractères restants. ` : ''}Pas de limite de temps. Page précédente et Page suivante
              relisent le fil.{' '}
              {view.remote
                ? 'Vos réponses sont envoyées à un modèle de langage, qui écrit les répliques : n’y mettez rien de personnel.'
                : 'Rien n’est enregistré ni envoyé : tout se joue dans votre navigateur.'}
            </p>
          </form>
        )}

        {phase === 'verdict' && (
          <div className="chat__actions">
            <Btn ref={again} variant="primary" onClick={replay}>
              Rejouer
            </Btn>
          </div>
        )}

        <div className="chat__options">
          <Toggle label="Lire les répliques à voix haute" hint={muted ? 'Voix coupée (touche M)' : 'Touche M : couper la voix'} value={aloud} onChange={readAloud} />
          <Toggle label="Ne pas chronométrer ma saisie" hint="Dictée vocale, lecteur d’écran, aide à la saisie" value={assist} onChange={setAssist} />
        </div>

        <div className="chat__foot">
          <Btn onClick={quit}>{phase === 'verdict' ? 'Retour au musée' : 'Quitter l’interrogatoire'}</Btn>
          <span className="chat__esc">
            <kbd>Échap</kbd> pour quitter
          </span>
        </div>
      </div>
    </Sheet>
  )
}
