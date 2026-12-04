import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/audio', () => {
  const noop = () => {}
  return { audio: new Proxy({ status: null, speaking: false }, { get: (t, k) => (k in t ? t[k] : noop) }) }
})
vi.mock('../src/services/backend', () => ({
  NAME_MAX: 24,
  WISH_MAX: 200,
  readCount: vi.fn(async () => 1),
  listWishes: vi.fn(async () => []),
  addWish: vi.fn(async () => ({ ok: true })),
  wishCooldown: vi.fn(() => 0),
  countJourney: vi.fn(async () => 1),
  countVisit: vi.fn(),
}))
// La scène 3D (WebGL) a ses propres tests : ici, l'interface autour d'elle.
vi.mock('../src/Scene.jsx', () => ({ default: () => <div data-testid="scene" /> }))

const { default: App } = await import('../src/App')
const { default: Hotspots } = await import('../src/ui/Hotspots')
const { useGame } = await import('../src/store')
const { world } = await import('../src/world/state')
const { ROOMS } = await import('../src/data/rooms')

beforeEach(() => {
  useGame.getState().newRun()
  useGame.getState().patch({ screen: 'title', overlay: null, reading: null, portal: null, gateFx: null })
})
afterEach(cleanup)

describe('application', () => {
  it('écran titre puis visite : marqueurs et HUD', async () => {
    render(<App />)
    expect(await screen.findByTestId('scene')).toBeTruthy()
    expect(screen.getByText(/Commencer la visite/i)).toBeTruthy()
    act(() => useGame.getState().patch({ screen: 'playing' }))
    expect(screen.getAllByRole('button', { name: /Découvrir/ })).toHaveLength(ROOMS.length)
  })

  it('lecture d’une salle, monde d’une salle, pause', async () => {
    render(<App />)
    act(() => useGame.getState().patch({ screen: 'playing', reading: 1 }))
    expect(screen.getAllByText(ROOMS[1].title).length).toBeGreaterThan(0)
    act(() => useGame.getState().patch({ reading: null, portal: 2, tour: { k: 0, n: 3, beat: 0, phase: 'step' } }))
    expect(screen.getAllByText(ROOMS[2].title).length).toBeGreaterThan(0)
    act(() => useGame.getState().patch({ portal: null, tour: null, screen: 'paused' }))
    expect(screen.getAllByRole('button').length).toBeGreaterThan(0)
    // Échap reprend la partie depuis la pause
    act(() => fireEvent.keyDown(window, { key: 'Escape' }))
    expect(useGame.getState().screen).toBe('playing')
  })

  it.each(['settings', 'customize', 'collection', 'credits', 'wishes'])('panneau %s : s’ouvre, Échap le ferme', async (overlay) => {
    render(<App />)
    await act(async () => useGame.getState().patch({ overlay }))
    act(() => fireEvent.keyDown(window, { key: 'Enter' })) // autre touche : sans effet
    expect(useGame.getState().overlay).toBe(overlay)
    act(() => fireEvent.keyDown(window, { key: 'Escape' }))
    expect(useGame.getState().overlay).toBeNull()
  })

  it('musée en mode texte (accessibilité) et retour', () => {
    useGame.getState().patch({ screen: 'text' })
    render(<App />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Musée de l’Avenir/)
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(ROOMS.length)
    fireEvent.click(screen.getByText(/Retour au musée 3D/))
    expect(useGame.getState().screen).toBe('title')
  })
})

describe('marqueurs d’œuvres', () => {
  it('suivent les positions projetées et ouvrent la salle', () => {
    vi.useFakeTimers()
    try {
      world.hotspots = ROOMS.map((_, i) => ({ x: 100 + i, y: 50, visible: i < 3 }))
      useGame.getState().patch({ screen: 'playing', nearRoom: 1, seen: [0] })
      const { container } = render(<Hotspots />)
      act(() => vi.advanceTimersByTime(50))
      const [first, , third, fourth] = container.querySelectorAll('.hotspot')
      expect(first.style.opacity).toBe('1')
      expect(first.className).toContain('is-seen')
      expect(first.style.transform).toContain('translate(100px, 50px)')
      expect(third.style.opacity).toBe('1')
      expect(fourth.style.opacity).toBe('0')
      fireEvent.click(third)
      expect(useGame.getState().reading).toBe(2)
    } finally {
      vi.useRealTimers()
      world.hotspots = []
    }
  })
})

describe('point d’entrée (main.jsx)', () => {
  async function boot(search) {
    vi.resetModules()
    history.replaceState(null, '', `/${search}`)
    document.body.innerHTML = '<div id="root"></div>'
    await act(async () => {
      await import('../src/main.jsx')
    })
    return document.getElementById('root')
  }

  it('monte l’application', async () => {
    const root = await boot('')
    expect(root.querySelector('[data-testid="scene"]')).toBeTruthy()
  })

  it('raccourci de développement : ?world=…&step=…&beat=… ouvre une étape d’un monde', async () => {
    vi.useFakeTimers()
    try {
      await boot('?world=ia&step=2&beat=3')
      const { world: w } = await import('../src/world/state')
      const { useGame: game } = await import('../src/store')
      window.__rw = { S: { current: { phase: 'arrive' } } } // le monde n'a pas encore commencé son récit
      await act(async () => vi.advanceTimersByTimeAsync(3000)) // menu → visite → portail (fondu de 0,7 s)
      expect(game.getState().portal).toBe(4)
      window.__rw.S.current.phase = 'intro'
      await act(async () => vi.advanceTimersByTimeAsync(1000))
      expect(w.tour.cmd).toEqual({ goto: 2 })
      await act(async () => vi.advanceTimersByTimeAsync(1000))
      expect(w.tour.cmd).toEqual({ beat: 3 })
    } finally {
      vi.useRealTimers()
      delete window.__rw
      history.replaceState(null, '', '/')
    }
  })
})
