import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// Galerie des objets 3D, en développement uniquement : http://localhost:5173/?gallery
// Planche de revue (8 objets à la fois), en développement uniquement : /?sheet=laptop,phone&beat=2
const DEV_Q = import.meta.env.DEV ? new URLSearchParams(location.search) : null
const Gallery = !DEV_Q
  ? null
  : DEV_Q.has('sheet')
    ? lazy(() => import('./dev/PropSheet.jsx'))
    : DEV_Q.has('gallery')
      ? lazy(() => import('./dev/PropGallery.jsx'))
      : null

// Raccourci de test, en développement uniquement : /?world=ia&step=0&beat=3 ouvre directement une étape d'un monde.
if (import.meta.env.DEV && new URLSearchParams(location.search).has('world')) {
  const q = new URLSearchParams(location.search)
  Promise.all([import('./world/actions'), import('./data/rooms'), import('./world/state')]).then(([a, { ROOMS }, { world }]) => {
    const i = Math.max(0, ROOMS.findIndex((r) => r.id === q.get('world')))
    const later = (ms, f) => setTimeout(f, ms)
    later(1200, () => {
      a.startGame()
      later(800, () => {
        a.enterPortal(i)
        if (!q.has('step')) return
        // le monde se charge à la demande : on attend qu'il ait démarré son récit
        const ready = () =>
          window.__rw?.S.current.phase === 'intro'
            ? later(600, () => {
                world.tour.cmd = { goto: +q.get('step') }
                if (q.has('beat')) later(900, () => (world.tour.cmd = { beat: +q.get('beat') }))
              })
            : later(300, ready)
        ready()
      })
    })
  })
}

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
