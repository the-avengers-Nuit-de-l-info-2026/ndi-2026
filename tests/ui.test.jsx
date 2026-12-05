import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/audio', () => {
  const noop = () => {}
  return { audio: new Proxy({ status: null, speaking: false }, { get: (t, k) => (k in t ? t[k] : noop) }) }
})
vi.mock('../src/services/backend', () => ({
  NAME_MAX: 24,
  WISH_MAX: 200,
  readCount: vi.fn(async () => 1234),
  listWishes: vi.fn(async () => [{ id: 'a', name: 'Ada', text: 'Un futur partagé', room: 'ia', at: new Date(0) }]),
  addWish: vi.fn(async () => ({ ok: true })),
  wishCooldown: vi.fn(() => 0),
  countJourney: vi.fn(async () => 42),
  countVisit: vi.fn(),
}))

const { useGame, useSettings } = await import('../src/store')
const { ROOMS } = await import('../src/data/rooms')
const { tourOf } = await import('../src/data/tour')
const backend = await import('../src/services/backend')
const Menus = await import('../src/ui/Menus')
const Hud = await import('../src/ui/Hud')
const { WorldHud, GateFx } = await import('../src/ui/WorldHud')
const { Immersion } = await import('../src/ui/Immersion')
const Ui = await import('../src/ui/Ui')
const { tick } = await import('../src/ui/feedback')

/** Clique sur tous les boutons rendus (sans quitter la page) : vérifie qu'aucun ne plante. */
async function clickAll(container) {
  for (const b of [...container.querySelectorAll('button')]) {
    await act(async () => {
      fireEvent.click(b)
    })
  }
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  useGame.getState().newRun()
  useGame.getState().patch({ screen: 'playing', overlay: null })
  useSettings.getState().resetSettings()
  useSettings.getState().resetProfile()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('menus', () => {
  it('menu principal : démarre la visite', async () => {
    useGame.getState().setScreen('title')
    const { container } = render(<Menus.TitleMenu />)
    expect(screen.getByText(/Commencer la visite/i)).toBeTruthy()
    fireEvent.click(screen.getByText(/Commencer la visite/i))
    expect(useGame.getState().screen).toBe('playing')
    useGame.getState().setScreen('title')
    await clickAll(container)
  })

  it.each([
    ['recorded', /voix enregistrée/, /la même sur tous les appareils/],
    ['elevenlabs', /ElevenLabs/, /ElevenLabs est active/],
    ['browser', /voix du navigateur/, /les sous-titres disent tout/],
    ['unknown', /voix du navigateur/, /les sous-titres disent tout/],
  ])('voix du guide %s : annoncée sur l’écran titre et dans les réglages', (voiceEngine, name, note) => {
    useGame.getState().patch({ screen: 'title', voiceEngine })
    const title = render(<Menus.TitleMenu />)
    expect(title.container.querySelector('.title__status').textContent).toMatch(name)
    title.unmount()
    render(<Menus.SettingsSheet onClose={() => {}} />)
    expect(screen.getByText(note)).toBeTruthy()
  })

  it('menu pause', async () => {
    useGame.getState().setScreen('paused')
    const { container } = render(<Menus.PauseMenu />)
    expect(screen.getAllByRole('button')).toHaveLength(8) // dont « Version texte accessible »
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Reprendre' })))
    expect(useGame.getState().screen).toBe('playing')
    await clickAll(container) // le dernier bouton, « Quitter vers le menu », ramène au titre
    expect(useGame.getState().screen).toBe('title')
  })

  it.each(['SettingsSheet', 'CustomizeSheet', 'CollectionSheet', 'CreditsSheet'])('%s : tous les contrôles répondent', async (name) => {
    const Sheet = Menus[name]
    const onClose = vi.fn()
    useGame.getState().patch({ seen: [0, 1] })
    const { container } = render(<Sheet onClose={onClose} />)
    await clickAll(container)
    for (const input of container.querySelectorAll('input[type="range"]')) fireEvent.change(input, { target: { value: '0.3' } })
    for (const input of container.querySelectorAll('input[type="text"], input:not([type])')) fireEvent.change(input, { target: { value: 'Ada' } })
    expect(onClose).toHaveBeenCalled()
  })

  it('mur des vœux : liste puis publie un vœu', async () => {
    const { container } = render(<Menus.WishesSheet onClose={() => {}} />)
    expect(await screen.findByText(/Un futur partagé/)).toBeTruthy()
    const area = container.querySelector('textarea')
    fireEvent.change(area, { target: { value: 'Que chacun apprenne à son rythme' } })
    const form = container.querySelector('form')
    await act(async () => {
      if (form) fireEvent.submit(form)
      else await clickAll(container)
    })
    expect(backend.addWish).toHaveBeenCalled()
    expect(await screen.findByText(/Merci/)).toBeTruthy()
  })

  it('mur des vœux : erreur d’envoi et mur injoignable', async () => {
    backend.listWishes.mockResolvedValueOnce(null)
    backend.addWish.mockResolvedValueOnce({ error: 'Les liens ne sont pas acceptés.' })
    useGame.getState().patch({ wishRoom: 'ia' })
    const { container } = render(<Menus.WishesSheet onClose={() => {}} />)
    expect(await screen.findByText(/injoignable/)).toBeTruthy()
    fireEvent.change(container.querySelector('textarea'), { target: { value: 'voir www.x.io' } })
    await act(async () => fireEvent.submit(container.querySelector('form')))
    expect(await screen.findByText('Les liens ne sont pas acceptés.')).toBeTruthy()
  })
})

describe('HUD du musée', () => {
  it('affiche les invites de proximité et les sous-titres', async () => {
    useGame.getState().patch({ nearExhibit: 0, nearGuide: true, nearGate: 1, objective: 'Suivez le guide', subtitle: { text: 'Bonjour', p: 0.5 } })
    useGame.getState().showZone('Grand Hall')
    const { container } = render(
      <>
        <Hud.Hud />
        <Hud.Subtitles />
      </>,
    )
    expect(container.textContent).toContain('Bonjour')
    await clickAll(container)
  })

  it('« Parler à Aurélien » est un vrai bouton, au doigt comme au clavier', async () => {
    const { world } = await import('../src/world/state')
    world.talkGuide = false
    useGame.getState().patch({ nearExhibit: -1, nearGuide: true, nearGate: -1, nearDetective: false })
    render(<Hud.Hud />)
    const talk = screen.getByRole('button', { name: 'Parler à Aurélien' }) // le <kbd>E</kbd> n'entre pas dans le nom
    fireEvent.click(talk)
    expect(world.talkGuide).toBe(true)
    world.talkGuide = false
  })

  it('lecture plein écran d’une salle', async () => {
    useGame.getState().openReading(1)
    const { container } = render(<Hud.Reading />)
    expect(container.textContent).toContain(ROOMS[1].title)
    await clickAll(container)
  })

  it('audio-guide en erreur : le bouton revient à « Écouter »', async () => {
    const { audio } = await import('../src/audio')
    audio.speak = vi.fn(async () => {
      throw new Error('voix indisponible')
    })
    useGame.getState().openReading(1)
    render(<Hud.Reading />)
    fireEvent.click(screen.getByRole('button', { name: /Lire le récit/ }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Écouter l’audio-guide' })))
    expect(audio.speak).toHaveBeenCalled()
    expect(useGame.getState().listening).toBeNull()
    expect(screen.getByRole('button', { name: 'Écouter l’audio-guide' })).toBeTruthy()
    delete audio.speak
  })

  it('immersion dans une salle', async () => {
    const handlers = { onClose: vi.fn(), onRead: vi.fn(), onPrev: vi.fn(), onNext: vi.fn() }
    const { container } = render(<Immersion index={2} hasPrev hasNext {...handlers} />)
    await clickAll(container)
    expect(handlers.onClose).toHaveBeenCalled()
  })

  it('salle suivante : la frise repart du premier repère', async () => {
    useGame.getState().openReading(1)
    const { container } = render(<Hud.Reading />)
    const dots = () => [...container.querySelectorAll('.imm__dot')]
    fireEvent.click(dots().at(-1))
    expect(dots().at(-1).getAttribute('aria-current')).toBe('true')
    await act(async () => useGame.getState().openReading(2))
    expect(container.textContent).toContain(ROOMS[2].title)
    expect(dots()[0].getAttribute('aria-current')).toBe('true')
  })

  it('« Salle suivante » garde le focus clavier d’une salle à l’autre', async () => {
    useGame.getState().openReading(1)
    render(<Hud.Reading />)
    const next = screen.getByRole('button', { name: 'Salle suivante' })
    next.focus()
    await act(async () => fireEvent.click(next))
    expect(useGame.getState().reading).toBe(2)
    expect(document.activeElement).toBe(next)
    expect(next.isConnected).toBe(true)
  })

  it('rouvrir une œuvre revient à la frise, pas au récit', async () => {
    useGame.getState().openReading(1)
    const { container } = render(<Hud.Reading />)
    fireEvent.click(screen.getByRole('button', { name: /Lire le récit/ }))
    expect(container.querySelector('.imm__track')).toBeNull()
    await act(async () => useGame.getState().patch({ reading: null }))
    await act(async () => useGame.getState().openReading(3))
    expect(container.querySelector('.imm__track')).not.toBeNull()
  })

  it('une salle vue s’annonce dans un toast qui s’efface', async () => {
    vi.useFakeTimers()
    try {
      const { container } = render(<Hud.Hud />)
      expect(container.querySelector('.toast')).toBeNull()
      await act(async () => useGame.getState().markSeen(4))
      expect(container.querySelector('.toast').textContent).toContain(ROOMS[4].title)
      await act(async () => vi.advanceTimersByTime(3300))
      expect(container.querySelector('.toast')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('commandes et noms lus par un lecteur d’écran', () => {
  it('Ctrl+C, Cmd+C ou Alt+M ne déclenchent pas les raccourcis du HUD', async () => {
    useGame.getState().patch({ screen: 'playing', reading: null, overlay: null })
    render(<Hud.Hud />)
    for (const mod of ['ctrlKey', 'metaKey', 'altKey']) {
      await act(async () => fireEvent.keyDown(window, { code: 'KeyC', [mod]: true }))
      await act(async () => fireEvent.keyDown(window, { code: 'KeyM', [mod]: true }))
    }
    expect(useGame.getState().overlay).toBeNull()
    expect(useSettings.getState().voice).toBe(1)
    await act(async () => fireEvent.keyDown(window, { code: 'KeyC' }))
    expect(useGame.getState().overlay).toBe('collection')
  })

  it('le bouton de la voix expose son état (aria-pressed)', async () => {
    useGame.getState().patch({ screen: 'playing', reading: null, overlay: null })
    render(<Hud.Hud />)
    const mute = screen.getByRole('button', { name: 'Couper la voix (M)' })
    expect(mute.getAttribute('aria-pressed')).toBe('false')
    await act(async () => fireEvent.click(mute))
    expect(mute.getAttribute('aria-pressed')).toBe('true')
  })

  it('curseurs : valeur lue en clair ; pastilles : nom de couleur', () => {
    render(
      <>
        <Ui.Slider label="Volume" value={0.42} onChange={() => {}} />
        <Ui.Slider label="Sensibilité" value={1.5} onChange={() => {}} format={(v) => `${v.toFixed(2)}×`} />
        <Ui.Swatches label="Veste" value="#fff" colors={['#fff', '#000']} names={['Blanc']} onChange={() => {}} />
      </>,
    )
    expect(screen.getByRole('slider', { name: 'Volume' }).getAttribute('aria-valuetext')).toBe('42 %')
    expect(screen.getByRole('slider', { name: 'Sensibilité' }).getAttribute('aria-valuetext')).toBe('1.50×')
    expect(screen.getByRole('radio', { name: 'Blanc' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: '#000' })).toBeTruthy() // sans nom : la valeur, en dernier recours
  })

  it('personnalisation : chaque pastille a un nom de couleur', () => {
    render(<Menus.CustomizeSheet onClose={() => {}} />)
    const radios = [...document.querySelectorAll('.swatches [role="radio"]')]
    expect(radios.length).toBeGreaterThan(20)
    expect(radios.filter((r) => /^#/.test(r.getAttribute('aria-label')))).toEqual([])
  })

  it('onglets des paramètres : flèches, Début et Fin, un seul onglet dans l’ordre de tabulation', () => {
    render(<Menus.SettingsSheet onClose={() => {}} />)
    const tabs = () => screen.getAllByRole('tab')
    const selected = () => tabs().find((t) => t.getAttribute('aria-selected') === 'true')
    expect(tabs().filter((t) => t.tabIndex === 0)).toEqual([selected()])
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(selected().id)
    const first = selected()
    fireEvent.keyDown(first, { key: 'ArrowRight' })
    expect(selected()).toBe(tabs()[1])
    expect(document.activeElement).toBe(tabs()[1])
    fireEvent.keyDown(document.activeElement, { key: 'ArrowLeft' })
    fireEvent.keyDown(document.activeElement, { key: 'ArrowLeft' }) // boucle jusqu'au dernier
    expect(selected()).toBe(tabs().at(-1))
    fireEvent.keyDown(document.activeElement, { key: 'Home' })
    expect(selected()).toBe(tabs()[0])
    fireEvent.keyDown(document.activeElement, { key: 'End' })
    expect(selected()).toBe(tabs().at(-1))
    fireEvent.keyDown(document.activeElement, { key: 'a' })
    expect(selected()).toBe(tabs().at(-1))
    expect(screen.getByText(/Commandes/).closest('[role="tab"]')).toBeTruthy()
  })

  it('l’onglet Commandes liste aussi C, I, P, la frise et les mondes', () => {
    render(<Menus.SettingsSheet onClose={() => {}} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Commandes' }))
    const text = document.querySelector('.keys').textContent
    for (const bit of ['collection', 'interrogatoire', 'P', 'Frise d’une salle', 'Monde d’une salle', 'Tab']) expect(text).toContain(bit)
  })
})

describe('essai de la voix sous-titré', () => {
  it('« Tester la voix » écrit ce qui est dit, puis l’efface à la fin', async () => {
    const { audio } = await import('../src/audio')
    let done
    audio.speak = vi.fn(() => new Promise((r) => (done = r)))
    try {
      render(<Menus.SettingsSheet onClose={() => {}} />)
      const status = document.querySelector('.voicetest')
      expect(status.getAttribute('role')).toBe('status')
      expect(status.textContent).toBe('')
      await act(async () => fireEvent.click(screen.getByText('Tester la voix')))
      expect(status.textContent).toContain('Aurélien')
      expect(audio.speak).toHaveBeenCalled()
      await act(async () => done('ended'))
      expect(status.textContent).toBe('')
      audio.speak = vi.fn(() => Promise.reject(new Error('muet')))
      await act(async () => fireEvent.click(screen.getByText('Tester la voix')))
      expect(status.textContent).toBe('')
    } finally {
      delete audio.speak
    }
  })

  it('un second essai garde son sous-titre quand le premier, coupé, se termine', async () => {
    const { audio } = await import('../src/audio')
    const ends = []
    audio.speak = vi.fn(() => new Promise((r) => ends.push(r)))
    try {
      render(<Menus.SettingsSheet onClose={() => {}} />)
      const status = document.querySelector('.voicetest')
      await act(async () => fireEvent.click(screen.getByText('Tester la voix')))
      await act(async () => fireEvent.click(screen.getByText('Tester la voix')))
      await act(async () => ends[0]('cancelled')) // le second essai a coupé le premier
      expect(status.textContent).toContain('Aurélien')
      await act(async () => ends[1]('ended'))
      expect(status.textContent).toBe('')
    } finally {
      delete audio.speak
    }
  })
})

describe('vœux : champs avec un libellé visible', () => {
  it('le vœu et le prénom ont chacun un <label> affiché', async () => {
    render(<Menus.WishesSheet onClose={() => {}} />)
    await act(async () => {})
    for (const name of ['Votre vœu pour 2046', /Prénom ou pseudo/]) {
      const field = screen.getByLabelText(name)
      const label = document.querySelector(`label[for="${field.id}"]`)
      expect(label.textContent).toMatch(name)
      expect(field.getAttribute('aria-label')).toBeNull()
    }
  })
})

describe('animations réduites', () => {
  it('menu principal : l’intro GSAP est lancée normalement, et pas du tout en animations réduites', async () => {
    const { default: gsap } = await import('gsap')
    const context = vi.spyOn(gsap, 'context')
    try {
      const first = render(<Menus.TitleMenu />)
      expect(context).toHaveBeenCalledTimes(1)
      first.unmount()
      context.mockClear()
      useSettings.getState().setSetting('reducedMotion', true)
      render(<Menus.TitleMenu />)
      expect(context).not.toHaveBeenCalled()
      expect(screen.getByText('Commencer la visite')).toBeTruthy()
    } finally {
      context.mockRestore()
      useSettings.getState().setSetting('reducedMotion', false)
    }
  })

  it('frise d’une salle : pas de lecture automatique quand le système demande moins d’animations', () => {
    globalThis.__media['(prefers-reduced-motion: reduce)'] = true
    try {
      render(<Immersion index={1} hasPrev hasNext onClose={vi.fn()} onRead={vi.fn()} onPrev={vi.fn()} onNext={vi.fn()} />)
      expect(screen.getByRole('button', { name: 'Lecture' })).toBeTruthy()
    } finally {
      globalThis.__media['(prefers-reduced-motion: reduce)'] = false
    }
  })
})

describe('réglage « Réduire les animations » face au système', () => {
  const openAccess = () => {
    render(<Menus.SettingsSheet onClose={() => {}} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Accessibilité' }))
    return screen.getByRole('switch', { name: 'Réduire les animations' })
  }

  it('le système impose moins d’animations : interrupteur affiché actif, verrouillé, et dit pourquoi', () => {
    globalThis.__media['(prefers-reduced-motion: reduce)'] = true
    try {
      useSettings.getState().setSetting('reducedMotion', false)
      const sw = openAccess()
      expect(sw.getAttribute('aria-checked')).toBe('true')
      expect(sw.getAttribute('aria-disabled')).toBe('true')
      expect(document.getElementById(sw.getAttribute('aria-describedby')).textContent).toMatch(/Imposé par votre système/)
      fireEvent.click(sw)
      expect(useSettings.getState().reducedMotion).toBe(false) // le clic ne fait rien : rien de trompeur à basculer
    } finally {
      globalThis.__media['(prefers-reduced-motion: reduce)'] = false
    }
  })

  it('sans préférence du système : l’interrupteur bascule le réglage', () => {
    useSettings.getState().setSetting('reducedMotion', false)
    try {
      const sw = openAccess()
      expect(sw.hasAttribute('aria-disabled')).toBe(false)
      fireEvent.click(sw)
      expect(useSettings.getState().reducedMotion).toBe(true)
      expect(sw.getAttribute('aria-checked')).toBe('true')
    } finally {
      useSettings.getState().setSetting('reducedMotion', false)
    }
  })
})

describe('Espace : bouton focalisé ou raccourci de pause', () => {
  it('monde d’une salle : Espace sur un bouton active le bouton, ailleurs il met le récit en pause', () => {
    useGame.getState().patch({ portal: 4, tourPaused: false, overlay: null, gateFx: null, tour: { k: 1, n: 3, beat: 0, phase: 'talk', year: 2016 } })
    render(<WorldHud />)
    const next = screen.getByRole('button', { name: 'Étape suivante (→)' })
    next.focus()
    fireEvent.keyDown(next, { code: 'Space', key: ' ' })
    expect(useGame.getState().tourPaused).toBe(false)
    fireEvent.keyDown(document.body, { code: 'Space', key: ' ' })
    expect(useGame.getState().tourPaused).toBe(true)
  })

  it('frise d’une salle : Espace sur un repère ne relance pas la lecture', () => {
    useSettings.getState().setSetting('reducedMotion', true) // lecture arrêtée au départ
    try {
      render(<Immersion index={2} hasPrev hasNext onClose={vi.fn()} onRead={vi.fn()} onPrev={vi.fn()} onNext={vi.fn()} />)
      const play = () => screen.getByRole('button', { name: /^(Lecture|Pause|Rejouer)$/ })
      expect(play().getAttribute('aria-label')).toBe('Lecture')
      const dot = document.querySelector('.imm__dot')
      dot.focus()
      fireEvent.keyDown(dot, { code: 'Space', key: ' ' })
      expect(play().getAttribute('aria-label')).toBe('Lecture')
      act(() => fireEvent.keyDown(document.body, { code: 'Space', key: ' ' }))
      expect(play().getAttribute('aria-label')).toBe('Pause')
    } finally {
      useSettings.getState().setSetting('reducedMotion', false)
    }
  })
})

describe('annonces pour les lecteurs d’écran', () => {
  const live = (c) => [...c.querySelectorAll('[aria-live="polite"]')]

  it('sous-titres : zone vivante présente avant le premier texte, même sous-titres masqués', async () => {
    useGame.getState().patch({ subtitle: null })
    const { container } = render(<Hud.Subtitles />)
    const [region] = live(container)
    expect(region.textContent).toBe('')
    await act(async () => useGame.getState().patch({ subtitle: { text: 'Bonjour. Suivez-moi.', p: 0.9 } }))
    expect(live(container)[0]).toBe(region)
    expect(region.textContent).toBe('Suivez-moi.')
    expect(container.querySelector('.subtitle').getAttribute('aria-live')).toBeNull() // pas de double annonce
    await act(async () => useSettings.getState().setSetting('subtitles', false))
    expect(container.querySelector('.subtitle')).toBeNull()
    expect(region.textContent).toBe('Suivez-moi.')
    useSettings.getState().setSetting('subtitles', true)
  })

  it('monde d’une salle : chaque temps est annoncé dans la même zone, et la pastille active porte aria-current', async () => {
    const room = ROOMS[4]
    const steps = tourOf(room).steps
    useGame.getState().patch({ portal: 4, subtitle: null, tour: { k: -1, n: steps.length, beat: 0, phase: 'walk', year: 2006 } })
    const { container } = render(<WorldHud />)
    const regions = live(container)
    expect(regions.every((r) => r.textContent === '')).toBe(true)
    for (const beat of [0, 1, 2]) {
      await act(async () => useGame.getState().patch({ tour: { k: 1, n: steps.length, beat, phase: 'talk', year: steps[1].y } }))
      expect(live(container)).toEqual(regions) // les zones ne sont pas remontées
      const said = regions.map((r) => r.textContent).join(' ')
      expect(said).toContain(`${steps[1].beats[beat].label} : ${steps[1].beats[beat].text}`)
      if (beat === 0) expect(said).toContain(`Étape 2 sur ${steps.length}`)
      if (beat === 2) expect(said).toContain(steps[1].stat[0])
      const current = container.querySelectorAll('.doc__beats [aria-current="step"]')
      expect(current).toHaveLength(1)
      expect(current[0].textContent).toContain(steps[1].beats[beat].label)
    }
  })
})

describe('HUD des mondes', () => {
  it.each([0, 1, 2, 3])('étape en cours, temps %i', async (beat) => {
    const room = ROOMS[4]
    const n = tourOf(room).steps.length
    useGame.getState().patch({ portal: 4, tour: { k: 1, n, beat, phase: 'step', year: 2016, era: 'past', label: 'Avant' } })
    const { container } = render(<WorldHud />)
    expect(container.textContent).toContain(room.title)
    await clickAll(container)
  })

  it('fin du voyage : compte les voyageurs', async () => {
    useGame.getState().patch({ portal: 0, tour: { k: 0, n: 1, phase: 'done' } })
    const { container } = render(<WorldHud />)
    await act(async () => {})
    expect(backend.countJourney).toHaveBeenCalledWith(ROOMS[0].id)
    await clickAll(container)
  })

  it('fondu de passage du portail', () => {
    useGame.getState().patch({ gateFx: { key: 1, to: 0, accent: '#fff', title: 'Titre', sub: 'De 2006 à 2046' } })
    const { container } = render(<GateFx />)
    expect(container.textContent).toContain('Titre')
  })
})

describe('composants d’interface', () => {
  it('contrôles de formulaire', () => {
    const onChange = vi.fn()
    const { container } = render(
      <>
        <Ui.Slider label="Volume" value={0.5} onChange={onChange} format={(v) => `${v * 100} %`} />
        <Ui.Toggle label="Sous-titres" value onChange={onChange} hint="aide" />
        <Ui.Segmented label="Qualité" value="high" options={[['low', 'Basse'], ['high', 'Haute']]} onChange={onChange} />
        <Ui.Swatches label="Couleur" value="#fff" colors={['#fff', '#000']} onChange={onChange} />
        <Ui.Field label="Nom" hint="24 max">
          <input />
        </Ui.Field>
        <Ui.Btn onClick={onChange}>OK</Ui.Btn>
        <Ui.RoundButton icon="close" label="Fermer" onClick={onChange} active />
        <Ui.Icon name="inconnu" />
      </>,
    )
    fireEvent.change(container.querySelector('input[type="range"]'), { target: { value: '0.2' } })
    for (const b of container.querySelectorAll('button')) fireEvent.click(b)
    expect(onChange).toHaveBeenCalled()
    tick()
  })
})

describe('typographie française des libellés visibles', () => {
  // une espace ordinaire avant « : » ou « ? », ou contre un guillemet, laisse la ponctuation partir seule à la ligne
  const loose = /[ ][:?!;»]|« /

  it('l’onglet Commandes n’utilise que des espaces insécables', () => {
    render(<Menus.SettingsSheet onClose={() => {}} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Commandes' }))
    const lines = [...document.querySelectorAll('.keys p')].map((p) => p.textContent)
    expect(lines.length).toBeGreaterThan(5)
    for (const line of lines) expect(line, line).not.toMatch(loose)
    fireEvent.click(screen.getByRole('tab', { name: 'Image' }))
    expect(screen.getByText(/^Basse.+modestes/).textContent).toMatch(/^Basse\u00a0: /)
  })

  it('la version texte : crédit, chiffre, thèmes et encart « Humain ou IA ? »', async () => {
    const { default: TextMuseum } = await import('../src/ui/TextMuseum')
    render(<TextMuseum onBack={() => {}} />)
    const starts = (sel, head) => {
      const all = [...document.querySelectorAll(sel)]
      expect(all.length, sel).toBeGreaterThan(0)
      for (const el of all) expect(el.textContent.trim(), sel).toMatch(head)
    }
    starts('.textmode__stat', /^Le chiffre\u00a0: /)
    starts('.textmode__credit', /^Portrait\u00a0: /)
    starts('.textmode__tags', /^Thèmes\u00a0: /)
    const encart = document.querySelector('.textmode__detective p').textContent
    expect(encart).toMatch(/^Humain ou IA\u00a0\?/)
    expect(encart).toContain('jeu\u00a0: vous')
  })
})
