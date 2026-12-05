import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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
const fake3d = vi.hoisted(() => ({ fails: false, webgl: true }))
vi.mock('../src/Scene.jsx', () => ({
  default: () => {
    if (fake3d.fails) throw new Error('contexte WebGL perdu')
    return <div data-testid="scene" />
  },
}))
vi.mock('../src/webgl', () => ({ hasWebGL: () => fake3d.webgl }))
// L'intro GSAP du menu, rejouée dans jsdom, fait perdre le focus au bouton rendu (Chromium le garde, vérifié) :
// ces tests portent sur l'interface, pas sur l'animation.
vi.mock('gsap', () => ({ default: { context: () => ({ revert() {} }) } }))

const { default: App } = await import('../src/App')
const { default: Hotspots } = await import('../src/ui/Hotspots')
const { useGame } = await import('../src/store')
const { world } = await import('../src/world/state')
const { ROOMS } = await import('../src/data/rooms')
const { tourOf } = await import('../src/data/tour')
const { PHOTOS } = await import('../src/data/photos')
const { focusables } = await import('../src/ui/a11y')

beforeEach(() => {
  fake3d.fails = false
  fake3d.webgl = true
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

  it('version texte : le détective ouvert rend la page inerte', async () => {
    useGame.getState().patch({ screen: 'text' })
    render(<App />)
    expect(document.querySelector('.textmode').closest('[inert]')).toBeNull()
    await act(async () => fireEvent.click(screen.getByText('Passer l’interrogatoire')))
    expect(document.querySelector('.textmode').closest('[inert]')).toBeTruthy()
    expect(screen.getByRole('dialog').closest('[inert]')).toBeNull()
  })

  it('musée en mode texte (accessibilité) et retour', () => {
    useGame.getState().patch({ screen: 'text' })
    render(<App />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Musée de l’Avenir/)
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(ROOMS.length)
    fireEvent.click(screen.getByText(/Retour au musée 3D/))
    expect(useGame.getState().screen).toBe('title')
  })

  it('version texte ouverte depuis la pause : le retour rend la visite figée, intacte', async () => {
    useGame.getState().newRun()
    useGame.getState().patch({ screen: 'paused', seen: [0, 2] })
    const runId = useGame.getState().runId
    render(<App />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Version texte accessible' })))
    // la visite reste montée sous la lecture, mais inerte ; la version texte la couvre
    expect(document.querySelector('.stage')).toBeTruthy()
    expect(document.querySelector('.app__base').hasAttribute('inert')).toBe(true)
    expect(document.querySelector('.textlayer .textmode')).toBeTruthy()
    expect(document.querySelector('.textlayer').hasAttribute('inert')).toBe(false)
    expect(document.querySelectorAll('main')).toHaveLength(1) // pas de repère <main> imbriqué
    await act(async () => fireEvent.click(screen.getByText(/Retour au musée 3D/)))
    const g = useGame.getState()
    expect(g.screen).toBe('paused')
    expect(g.seen).toEqual([0, 2])
    expect(g.runId).toBe(runId)
    expect(screen.getByRole('dialog', { name: 'Menu pause' })).toBeTruthy()
    expect(document.querySelector('.textlayer')).toBeNull()
  })
})

describe('focus des panneaux (clavier)', () => {
  const PANELS = [
    ['paramètres', 'title', 'Paramètres'],
    ['personnalisation', 'title', 'Personnaliser'],
    ['crédits', 'title', 'Crédits'],
    ['vœux', 'title', 'Vœux pour 2046'],
    ['détective', 'title', 'Humain ou IA ?'],
    ['pause', 'playing', 'Menu (Échap)'],
    ['collection', 'paused', 'Collection'],
    ['fiche de salle', 'playing', `Découvrir : ${ROOMS[0].title}`],
  ]

  it.each(PANELS)('%s : focus dans le panneau, Tab en boucle, Échap ferme et rend le focus à l’ouvreur', async (_, start, name) => {
    useGame.getState().patch({ screen: start })
    render(<App />)
    const opener = screen.getByRole('button', { name })
    opener.focus()
    await act(async () => fireEvent.click(opener))
    const dialog = document.activeElement.closest('[role="dialog"]')
    expect(dialog, 'le focus est dans un panneau').toBeTruthy()
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    const outside = [...document.querySelectorAll('button, a[href], input, textarea, select')].filter((el) => !dialog.contains(el))
    expect(outside.filter((el) => !el.closest('[inert]')).map((el) => el.textContent || el.getAttribute('aria-label')), 'fond inerte').toEqual([])
    const list = focusables(dialog)
    list.at(-1).focus()
    fireEvent.keyDown(document.activeElement, { key: 'Tab' })
    expect(document.activeElement).toBe(list[0])
    await act(async () => fireEvent.keyDown(document.activeElement, { key: 'Escape' }))
    expect(dialog.isConnected).toBe(false)
    expect(document.activeElement).toBe(screen.getByRole('button', { name })) // la Collection rend la main au menu pause
    expect(document.activeElement.closest('[inert]')).toBeNull()
  })
})

describe('parcours complet au clavier seul', () => {
  /** Atteint un contrôle au clavier (focalisable, hors fond inerte) puis l'active avec Entrée, comme le navigateur. */
  function press(name, scope = screen) {
    const el = scope.getByRole('button', { name })
    expect(focusables(document.body), `« ${name} » atteignable à Tab`).toContain(el)
    el.focus()
    fireEvent.keyDown(el, { key: 'Enter' })
    fireEvent.click(el, { detail: 0 }) // activation clavier d'un bouton : un clic de détail 0, sans souris
    return el
  }
  const key = (k, code = k) => fireEvent.keyDown(document.activeElement ?? document.body, { key: k, code })

  it('titre → visite → pause → reprise → salle (étapes ±) → monde → fin → vœu → retour', async () => {
    vi.useFakeTimers()
    try {
      render(<App />)
      await act(async () => press('Commencer la visite'))
      expect(useGame.getState().screen).toBe('playing')

      await act(async () => press('Menu (Échap)'))
      expect(useGame.getState().screen).toBe('paused')
      expect(document.activeElement.textContent).toBe('Reprendre')
      await act(async () => key('Escape'))
      expect(useGame.getState().screen).toBe('playing')

      // le visiteur s'approche d'une œuvre (ZQSD) : l'invite devient un bouton atteignable
      await act(async () => useGame.getState().patch({ nearExhibit: 0, nearGate: -1, nearDetective: false }))
      await act(async () => press(new RegExp(`Voyager dans le temps · ${ROOMS[0].title}`)))
      expect(useGame.getState().reading).toBe(0)
      const current = () => document.querySelector('.imm__dot[aria-current="true"]')
      const first = current()
      await act(async () => key('ArrowRight'))
      expect(current()).not.toBe(first)
      await act(async () => key('ArrowLeft'))
      expect(current()).toBe(first)
      await act(async () => key('Escape'))
      expect(useGame.getState().reading).toBeNull()

      // portail : le monde de la salle, étape suivante puis précédente
      await act(async () => useGame.getState().patch({ nearExhibit: -1, nearGate: 1 }))
      await act(async () => press(new RegExp(`Entrer dans le portail · ${ROOMS[1].title}`)))
      await act(async () => vi.advanceTimersByTime(5000))
      expect(useGame.getState().portal).toBe(1)
      const n = tourOf(ROOMS[1]).steps.length
      await act(async () => useGame.getState().patch({ tour: { k: 0, n, beat: 0, phase: 'talk', year: 2008 } }))
      await act(async () => key('ArrowRight'))
      expect(world.tour.cmd).toBe('next')
      await act(async () => key('ArrowLeft'))
      expect(world.tour.cmd).toBe('prev')

      // fin du voyage : le panneau prend le focus ; un vœu, puis retour au musée
      await act(async () => useGame.getState().patch({ tour: { k: n - 1, n, phase: 'done' } }))
      expect(document.activeElement.closest('[role="dialog"]').getAttribute('aria-label')).toBe('Fin du voyage')
      await act(async () => press(/Laisser un vœu pour 2046/))
      expect(useGame.getState().overlay).toBe('wishes')
      expect(document.activeElement.closest('[role="dialog"]').getAttribute('aria-label')).toBe('Vœux pour 2046')
      await act(async () => key('Escape'))
      expect(useGame.getState().overlay).toBeNull()
      expect(document.activeElement.textContent).toMatch(/Laisser un vœu/)
      await act(async () => press('Revenir au musée', within(screen.getByRole('dialog', { name: 'Fin du voyage' }))))
      await act(async () => vi.advanceTimersByTime(5000))
      expect(useGame.getState().portal).toBeNull()
      expect(useGame.getState().screen).toBe('playing')
    } finally {
      vi.useRealTimers()
      world.tour.cmd = null
    }
  })
})

describe('version texte complète', () => {
  const steps = () => ROOMS.flatMap((r) => tourOf(r).steps)

  it('62 étapes, chacune avec ses quatre temps nommés et son chiffre', () => {
    useGame.getState().patch({ screen: 'text' })
    render(<App />)
    const all = steps()
    expect(all).toHaveLength(62)
    const titles = screen.getAllByRole('heading', { level: 3 })
    expect(titles).toHaveLength(all.length)
    const articles = document.querySelectorAll('.textmode__step')
    all.forEach((st, k) => {
      const art = articles[k]
      expect(titles[k].textContent).toContain(st.t)
      const labels = [...art.querySelectorAll('dt')].map((d) => d.textContent)
      expect(labels.slice(0, 3)).toEqual(['Avant', 'Le déclic', 'Et alors ?'])
      if (st.people.length) expect(labels[3]).toMatch(/^L(es|a) personnes?$/)
      expect(art.querySelector('.textmode__stat').textContent).toContain(`${st.stat[0]} ${st.stat[1]}`)
    })
  })

  it('chaque personne sur sa propre ligne', () => {
    useGame.getState().patch({ screen: 'text' })
    render(<App />)
    const articles = document.querySelectorAll('.textmode__step')
    steps().forEach((st, k) => {
      const lines = articles[k].querySelectorAll('.textmode__people > li')
      expect(lines).toHaveLength(st.people.length)
      st.people.forEach((p, n) => expect(lines[n].textContent).toContain(p.name))
    })
  })
})

describe('version texte : portraits et personnages imaginaires', () => {
  it('« personnage imaginaire » seulement sur les personnages déclarés par fiction(...)', () => {
    useGame.getState().patch({ screen: 'text' })
    render(<App />)
    const articles = document.querySelectorAll('.textmode__step')
    let fictions = 0
    ROOMS.flatMap((r) => tourOf(r).steps).forEach((st, k) => {
      const lines = articles[k].querySelectorAll('.textmode__people > li')
      st.people.forEach((p, n) => {
        expect(Boolean(lines[n].querySelector('.textmode__fiction')), p.name).toBe(p.fiction)
        fictions += p.fiction ? 1 : 0
      })
    })
    expect(fictions).toBeGreaterThan(0)
  })

  it('chaque portrait de photos.js est crédité, avec son adresse', () => {
    useGame.getState().patch({ screen: 'text' })
    render(<App />)
    const links = new Set([...document.querySelectorAll('.textmode__credit a')].map((a) => a.getAttribute('href')))
    for (const [name, ph] of Object.entries(PHOTOS)) expect(links.has(ph.url), name).toBe(true)
    for (const img of document.querySelectorAll('.textmode__person img')) expect(img.getAttribute('alt')).toMatch(/^Portrait de /)
  })
})

describe('repères de page', () => {
  it('titre de l’onglet par écran et par panneau', async () => {
    render(<App />)
    expect(document.title).toBe('Musée de l’Avenir · 2046')
    await act(async () => useGame.getState().patch({ overlay: 'settings' }))
    expect(document.title).toBe('Paramètres · Musée de l’Avenir · 2046')
    await act(async () => useGame.getState().patch({ overlay: null, screen: 'playing' }))
    expect(document.title).toBe('Visite du musée · Musée de l’Avenir · 2046')
    await act(async () => useGame.getState().patch({ reading: 2 }))
    expect(document.title).toBe(`${ROOMS[2].title} · Musée de l’Avenir · 2046`)
    await act(async () => useGame.getState().patch({ reading: null, portal: 3, tour: null }))
    expect(document.title).toBe(`Monde : ${ROOMS[3].title} · Musée de l’Avenir · 2046`)
    await act(async () => useGame.getState().patch({ portal: null, screen: 'paused' }))
    expect(document.title).toBe('Pause · Musée de l’Avenir · 2046')
    await act(async () => useGame.getState().patch({ screen: 'text' }))
    expect(document.title).toBe('Version texte · Musée de l’Avenir · 2046')
  })

  it('un repère main, et la scène 3D masquée aux lecteurs d’écran', () => {
    render(<App />)
    expect(screen.getByRole('main', { name: 'Musée de l’Avenir' })).toBeTruthy()
    expect(document.querySelector('.stage').getAttribute('aria-hidden')).toBe('true')
  })

  it('la version texte depuis le menu pause, et par l’adresse ?text', async () => {
    useGame.getState().patch({ screen: 'paused' })
    const first = render(<App />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Version texte accessible' })))
    expect(useGame.getState().screen).toBe('text')
    first.unmount()
    useGame.getState().patch({ screen: 'title' })
    history.replaceState(null, '', '/?text')
    try {
      await act(async () => render(<App />))
      expect(useGame.getState().screen).toBe('text')
      expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(ROOMS.length)
    } finally {
      history.replaceState(null, '', '/')
    }
  })
})

describe('3D indisponible : la version texte prend le relais', () => {
  it('sans WebGL : version texte, message, pas de retour vers la 3D', () => {
    fake3d.webgl = false
    render(<App />)
    expect(screen.getByRole('alert').textContent).toMatch(/WebGL indisponible\)\u00a0: voici/)
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(ROOMS.length)
    expect(screen.queryByText(/Retour au musée 3D/)).toBeNull()
    expect(screen.queryByTestId('scene')).toBeNull()
  })

  it('la scène lève une erreur : version texte et message, au lieu d’une page vide', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      fake3d.fails = true
      render(<App />)
      expect((await screen.findByRole('alert')).textContent).toMatch(/erreur\u00a0: voici/)
      expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Musée de l’Avenir/)
      expect(error).toHaveBeenCalled()
    } finally {
      error.mockRestore()
    }
  })

  it('la scène plante avec un panneau ouvert : la version texte reste utilisable', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      fake3d.fails = true
      useGame.getState().patch({ screen: 'paused', overlay: 'collection' })
      render(<App />)
      await screen.findByRole('alert')
      expect(document.querySelector('.textmode').closest('[inert]')).toBeNull()
    } finally {
      error.mockRestore()
    }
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
      // un repère caché n'est pas focalisable ; il le redevient quand il réapparaît
      const shown = [...container.querySelectorAll('.hotspot')].filter((el) => !el.hasAttribute('inert'))
      expect(shown).toEqual([first, container.querySelectorAll('.hotspot')[1], third])
      expect(focusables(container)).toEqual(shown)
      world.hotspots[3].visible = true
      act(() => useGame.getState().patch({ nearRoom: 3 }))
      act(() => vi.advanceTimersByTime(50))
      expect(fourth.hasAttribute('inert')).toBe(false)
      expect(first.hasAttribute('inert')).toBe(true)
      useGame.getState().patch({ nearRoom: 1 })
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
