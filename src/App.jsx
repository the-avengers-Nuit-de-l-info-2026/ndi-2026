import { Component, lazy, Suspense, useEffect, useState } from 'react'
import { useGame } from './store'
import { closeDetective, closeText, resume } from './world/actions'
import { hasWebGL } from './webgl'
import { Hud, Reading } from './ui/Hud'
import { GateFx, WorldHud } from './ui/WorldHud'
import Hotspots from './ui/Hotspots'
import TextMuseum from './ui/TextMuseum'
import { pageTitle, useMotionFlag } from './ui/a11y'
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
  webgl: 'Votre navigateur ne peut pas afficher la 3D (WebGL indisponible)\u00a0: voici la version texte du musée, complète.',
  crash: 'La scène 3D a rencontré une erreur\u00a0: voici la version texte du musée, complète.',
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

export default function App() {
  const screen = useGame((s) => s.screen)
  const overlay = useGame((s) => s.overlay)
  const reading = useGame((s) => s.reading)
  const portal = useGame((s) => s.portal)
  const setOverlay = useGame((s) => s.setOverlay)
  const textBack = useGame((s) => s.textBack)
  useMotionFlag() // réglage « réduire les animations » ou préférence du système → html[data-reduce-motion]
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

  // Liens directs : https://…/?detective (le chatbot), https://…/?text (la version texte)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    if (q.has('text')) useGame.getState().patch({ screen: 'text', textBack: 'title' })
    if (q.has('detective')) useGame.getState().patch({ overlay: 'detective' })
  }, [])

  // titre de l'onglet par écran
  useEffect(() => {
    document.title = pageTitle({ screen: broken ? 'text' : screen, overlay, reading, portal })
  }, [screen, overlay, reading, portal, broken])

  const detective = (
    <>
      {overlay === 'detective' && <DetectiveSheet onClose={closeDetective} />}
      <CaseNote />
    </>
  )

  // Un panneau ouvert rend le fond inerte : ni focus ni clic n'y arrivent (le panneau, lui, reste hors du fond).
  const modal = overlay !== null
  // Version texte ouverte depuis la pause : la visite reste montée (figée) sous la lecture, pour y revenir telle quelle.
  const overVisit = screen === 'text' && textBack === 'paused'
  const frozen = modal || overVisit || screen === 'paused' || reading !== null

  if ((screen === 'text' && !overVisit) || broken) {
    return (
      <>
        <div className="app__base" inert={overlay === 'detective' || undefined}>
          <TextMuseum onBack={broken ? null : closeText} notice={broken && NO_3D[broken]} />
        </div>
        {detective}
      </>
    )
  }

  const close = () => setOverlay(null)

  return (
    <main className="app" aria-label="Musée de l’Avenir">
      <div className="app__base" inert={modal || overVisit || undefined}>
        {/* la scène 3D n'a rien à lire : les lecteurs d'écran passent par les boutons et la version texte */}
        <div className="stage" inert={frozen || undefined} aria-hidden="true">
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
      </div>

      {overVisit && (
        <div className="textlayer" inert={modal || undefined}>
          <TextMuseum onBack={closeText} landmark={false} />
        </div>
      )}
      {overlay === 'settings' && <SettingsSheet onClose={close} />}
      {overlay === 'customize' && <CustomizeSheet onClose={close} />}
      {overlay === 'collection' && <CollectionSheet onClose={close} />}
      {overlay === 'credits' && <CreditsSheet onClose={close} />}
      {overlay === 'wishes' && <WishesSheet onClose={close} />}
      {detective}
    </main>
  )
}
