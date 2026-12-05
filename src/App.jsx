import { Component, lazy, Suspense, useEffect, useState } from 'react'
import { useGame } from './store'
import { ROMAN, ROOMS, INTRO } from './data/rooms'
import { closeDetective, openDetective, resume } from './world/actions'
import { ERA_LABEL, eraOf, eventsOf } from './data/timeline'
import { Btn } from './ui/Ui'
import { hasWebGL } from './webgl'
import { Hud, Reading } from './ui/Hud'
import { GateFx, WorldHud } from './ui/WorldHud'
import Hotspots from './ui/Hotspots'
import { CaseNote, DetectiveSheet } from './ui/Detective'
import {
  CollectionSheet,
  CreditsSheet,
  CustomizeSheet,
  PauseMenu,
  SettingsSheet,
  TitleMenu,
  WishesSheet,
} from './ui/Menus'

const Scene = lazy(() => import('./Scene.jsx'))

/** Message affiché quand la 3D ne peut pas servir. */
const NO_3D = {
  webgl: 'Votre navigateur ne peut pas afficher la 3D (WebGL indisponible) : voici la version texte du musée, complète.',
  crash: 'La scène 3D a rencontré une erreur : voici la version texte du musée, complète.',
}

/**
 * Barrière d'erreur autour de la scène : une erreur de rendu 3D bascule vers la version texte au lieu d'une page vide.
 * Seule classe du projet : React n'offre pas encore de barrière d'erreur en fonction.
 */
export class SceneBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error) {
    console.error('[scène 3D]', error)
    this.props.onError()
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

function TextMuseum({ onBack, notice }) {
  return (
    <main className="textmode">
      {notice && (
        <p className="textmode__notice" role="alert">
          {notice}
        </p>
      )}
      {onBack && <Btn onClick={onBack}>← Retour au musée 3D</Btn>}
      <h1>Musée de l’Avenir · 2046</h1>
      <p className="textmode__lead">{INTRO.text}</p>
      <aside className="textmode__detective" aria-label="Humain ou IA ?">
        <p>
          <strong>Humain ou IA ?</strong> En 2046, humains et IA visitent les musées ensemble. L’inspectrice Maïa Kessler,
          personnage imaginaire, vous pose entre cinq et huit questions puis rend un verdict argumenté. C’est un jeu : vous
          quittez quand vous voulez.
        </p>
        <Btn onClick={openDetective}>Passer l’interrogatoire</Btn>
      </aside>
      {ROOMS.map((r, i) => (
        <section key={r.id} aria-labelledby={`h-${r.id}`}>
          <p className="textmode__year">
            Salle {ROMAN[i]} · {r.year}
          </p>
          <h2 id={`h-${r.id}`}>{r.title}</h2>
          <p className="textmode__sub">{r.subtitle}</p>
          <p>{r.text}</p>
          <p className="textmode__tags">Thèmes : {r.tags.join(', ')}</p>
          <h3>Chronologie 2006 → 2046</h3>
          <ul>
            {eventsOf(r.id).map((e) => (
              <li key={e.y}>
                <strong>
                  {e.y} · {ERA_LABEL[eraOf(e.y)]} — {e.t}.
                </strong>{' '}
                {e.d}
                {e.p && ` ${e.p.n}, ${e.p.r}${e.p.fiction ? ' (personnage imaginaire)' : ''}.`}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  )
}

export default function App() {
  const screen = useGame((s) => s.screen)
  const overlay = useGame((s) => s.overlay)
  const reading = useGame((s) => s.reading)
  const portal = useGame((s) => s.portal)
  const setOverlay = useGame((s) => s.setOverlay)
  const setScreen = useGame((s) => s.setScreen)
  const [broken, setBroken] = useState(() => (hasWebGL() ? null : 'webgl')) // raison pour laquelle la 3D est indisponible

  // Échap : ferme le panneau ouvert, ou reprend la partie depuis la pause.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || overlay === 'detective') return // l'interrogatoire gère Échap lui-même (ligne de sortie)
      if (overlay) setOverlay(null)
      else if (screen === 'paused') resume()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [overlay, screen, setOverlay])

  // Lien direct vers le chatbot : https://…/?detective
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('detective')) useGame.getState().patch({ overlay: 'detective' })
  }, [])

  const detective = (
    <>
      {overlay === 'detective' && <DetectiveSheet onClose={closeDetective} />}
      <CaseNote />
    </>
  )

  if (screen === 'text' || broken) {
    return (
      <>
        <TextMuseum onBack={broken ? null : () => setScreen('title')} notice={broken && NO_3D[broken]} />
        {detective}
      </>
    )
  }

  const close = () => setOverlay(null)

  return (
    <div className="app">
      <div className="stage">
        <SceneBoundary onError={() => setBroken('crash')}>
          <Suspense fallback={<div className="loading">Ouverture des portes…</div>}>
            <Scene />
          </Suspense>
        </SceneBoundary>
      </div>
      <div className={`vignette ${screen === 'playing' ? 'vignette--play' : ''}`} aria-hidden="true" />

      {screen === 'title' && overlay !== 'customize' && <TitleMenu />}
      {screen === 'playing' && reading === null && portal === null && (
        <>
          <Hotspots />
          <Hud />
        </>
      )}
      {screen === 'playing' && portal !== null && <WorldHud />}
      <GateFx />
      {screen === 'playing' && reading !== null && <Reading />}
      {screen === 'paused' && !overlay && <PauseMenu />}

      {overlay === 'settings' && <SettingsSheet onClose={close} />}
      {overlay === 'customize' && <CustomizeSheet onClose={close} />}
      {overlay === 'collection' && <CollectionSheet onClose={close} />}
      {overlay === 'credits' && <CreditsSheet onClose={close} />}
      {overlay === 'wishes' && <WishesSheet onClose={close} />}
      {detective}
    </div>
  )
}
