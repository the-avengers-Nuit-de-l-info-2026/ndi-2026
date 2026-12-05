import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// Galerie des objets 3D, en développement uniquement : http://localhost:5173/?gallery
// Planche de revue (8 objets à la fois), en développement uniquement : /?sheet=laptop,phone&beat=2
const DEV_Q = import.meta.env.DEV ? new URLSearchParams(location.search) : null
function devPage(q) {
  if (q?.has('sheet')) return lazy(() => import('./dev/PropSheet.jsx'))
  if (q?.has('gallery')) return lazy(() => import('./dev/PropGallery.jsx'))
  return null
}
const Gallery = devPage(DEV_Q)

// Raccourci de test, en développement uniquement : /?world=ia&step=0&beat=3 ouvre directement une étape d'un monde.
const later = (ms, f) => setTimeout(f, ms)

/** Attend que le monde (chargé à la demande) ait démarré son récit, puis saute à l'étape demandée. */
function jumpToStep(world, q) {
  if (window.__rw?.S.current.phase !== 'intro') return later(300, () => jumpToStep(world, q))
  later(600, () => {
    world.tour.cmd = { goto: +q.get('step') }
    if (q.has('beat')) later(900, () => (world.tour.cmd = { beat: +q.get('beat') }))
  })
}

async function openWorldFromUrl(q) {
  const [a, { ROOMS }, { world }] = await Promise.all([import('./world/actions'), import('./data/rooms'), import('./world/state')])
  const i = Math.max(0, ROOMS.findIndex((r) => r.id === q.get('world')))
  later(1200, () => {
    a.startGame()
    later(800, () => {
      a.enterPortal(i)
      if (q.has('step')) jumpToStep(world, q)
    })
  })
}

if (import.meta.env.DEV && DEV_Q.has('world')) openWorldFromUrl(DEV_Q).catch((e) => console.error('[dev] ?world', e))

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {Gallery ? (
      <Suspense fallback={null}>
        <Gallery />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
)
