import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/audio', () => {
  const noop = () => {}
  const spies = { speak: vi.fn(async () => 'ended'), stopVoice: vi.fn(), status: null, speaking: false }
  return { audio: new Proxy(spies, { get: (t, k) => (k in t ? t[k] : noop) }) }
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
vi.mock('../src/Scene.jsx', () => ({ default: () => <div data-testid="scene" /> }))
vi.mock('../src/webgl', () => ({ hasWebGL: () => true })) // jsdom n'a pas de WebGL : on teste le musée 3D

const { default: App } = await import('../src/App')
const { default: Hotspots } = await import('../src/ui/Hotspots')
const { DetectiveSheet, CaseNote } = await import('../src/ui/Detective')
const { Hud } = await import('../src/ui/Hud')
const { PauseMenu, TitleMenu } = await import('../src/ui/Menus')
const { useGame, useSettings } = await import('../src/store')
const { closeDetective, openDetective } = await import('../src/world/actions')
const { DETECTIVE_ROOM, world } = await import('../src/world/state')
const { EXIT_LINE, UNRELIABLE_NOTE } = await import('../src/chatbot/questions')
const { MAX_CHARS, MAX_REPLIES, MIN_REPLIES } = await import('../src/chatbot/engine')
const { REMOTE_NOTICE } = await import('../src/chatbot/remote')
const { audio } = await import('../src/audio')

const field = () => screen.queryByLabelText(/Votre réponse/)
const log = () => screen.getByRole('log')

/** Tape (ou colle) une réponse puis l'envoie. */
async function reply(text, { paste = false } = {}) {
  const el = field()
  if (paste) fireEvent.paste(el)
  else for (const key of text.slice(0, 6)) fireEvent.keyDown(el, { key })
  fireEvent.change(el, { target: { value: text } })
  await act(async () => {
    fireEvent.submit(el.closest('form'))
  })
}
const begin = () => fireEvent.click(screen.getByRole('button', { name: 'Commencer l’interrogatoire' }))
/** Répond jusqu'au verdict ; rend le nombre de réponses données. */
async function playToVerdict(text = 'bof, jsp trop') {
  let n = 0
  while (field()) {
    await reply(`${text} ${n}`)
    n++
    if (n > MAX_REPLIES) throw new Error('le verdict aurait dû tomber')
  }
  return n
}

beforeEach(() => {
  useGame.getState().newRun()
  useGame.getState().patch({ screen: 'title', overlay: null, reading: null, portal: null, gateFx: null, caseNote: null, detectiveResume: false })
  useSettings.getState().resetSettings()
  vi.mocked(audio.speak).mockClear()
  vi.mocked(audio.stopVoice).mockClear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  history.replaceState(null, '', '/')
})

describe('fenêtre de l’interrogatoire', () => {
  it('intro, questions, puis verdict argumenté entre 5 et 8 réponses', async () => {
    render(<DetectiveSheet onClose={() => {}} />)
    const dialog = screen.getByRole('dialog', { name: 'Humain ou IA ?' })
    expect(log().getAttribute('aria-live')).toBe('polite')
    expect(log().textContent).toMatch(/Entre cinq et huit questions/)
    expect(dialog.textContent).toMatch(/5 à 8 questions/)
    expect(field()).toBeNull() // pas de saisie avant d'avoir accepté
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Commencer l’interrogatoire' }))

    begin()
    expect(dialog.textContent).toMatch(/Question 1 sur 8 au plus/)
    expect(document.activeElement).toBe(field()) // le focus va au champ après chaque question
    expect(field().getAttribute('maxlength')).toBe(String(MAX_CHARS))

    await reply('le tram encore en retard ce matin, jsp pk')
    expect(dialog.textContent).toMatch(/Question 2 sur 8 au plus/)
    expect(log().textContent).toContain('« le tram encore en retard ce matin, jsp pk »')
    expect(document.activeElement).toBe(field())

    const n = 1 + (await playToVerdict())
    expect(n).toBeGreaterThanOrEqual(MIN_REPLIES)
    expect(n).toBeLessThanOrEqual(MAX_REPLIES)
    expect(dialog.textContent).toMatch(new RegExp(`Verdict après ${n} réponses`))
    const verdict = log().querySelector('.verdict')
    expect(verdict.querySelector('.verdict__label').textContent).toMatch(/^(HUMAIN|IA|INDÉCIS) à \d+ %$/)
    expect(verdict.querySelectorAll('.verdict__reasons li')).toHaveLength(3)
    for (const li of verdict.querySelectorAll('.verdict__reasons li')) expect(li.textContent).toMatch(/^Réponse \d « .+ » : [^A-ZÀ-Ý].*\.$/)
    expect(verdict.querySelector('.verdict__doubt').textContent).toMatch(/Je peux me tromper|se contredisent/)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Rejouer' }))

    // Rejouer : on repart de l'intro, rien n'est gardé
    fireEvent.click(screen.getByRole('button', { name: 'Rejouer' }))
    expect(log().querySelector('.verdict')).toBeNull()
    expect(log().querySelectorAll('.chat__msg')).toHaveLength(1)
  })

  it('« Quitter l’interrogatoire » est toujours visible, et Échap quitte aussi', async () => {
    const onClose = vi.fn()
    const { unmount } = render(<DetectiveSheet onClose={onClose} />)
    const quit = () => screen.getByRole('button', { name: 'Quitter l’interrogatoire' })
    expect(quit()).toBeTruthy() // dès l'intro
    begin()
    expect(quit()).toBeTruthy()
    await reply('une réponse')
    await reply('une autre')
    fireEvent.click(quit())
    expect(onClose).toHaveBeenLastCalledWith(EXIT_LINE)
    unmount()

    render(<DetectiveSheet onClose={onClose} />)
    begin()
    fireEvent.keyDown(field(), { key: 'Escape' }) // même depuis le champ de saisie
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(onClose).toHaveBeenLastCalledWith(EXIT_LINE)
    cleanup()

    // le bouton « Fermer » du panneau quitte de la même façon
    render(<DetectiveSheet onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }))
    expect(onClose).toHaveBeenLastCalledWith(EXIT_LINE)
  })

  it('après le verdict : « Retour au musée », sans ligne de sortie', async () => {
    const onClose = vi.fn()
    render(<DetectiveSheet onClose={onClose} />)
    begin()
    await playToVerdict()
    expect(screen.queryByRole('button', { name: 'Quitter l’interrogatoire' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retour au musée' }))
    expect(onClose).toHaveBeenCalledWith(null)
  })

  it('fil relu au clavier : Page précédente et Page suivante, depuis le champ, sans tabindex sur le fil', async () => {
    render(<DetectiveSheet onClose={() => {}} />)
    begin()
    const el = log()
    expect(el.hasAttribute('tabindex')).toBe(false) // région vivante non interactive (S6845)
    let top = 500
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: 200 })
    Object.defineProperty(el, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (v) => {
        top = v
      },
    })
    fireEvent.keyDown(field(), { key: 'PageUp' })
    expect(top).toBe(320)
    fireEvent.keyDown(field(), { key: 'PageDown' })
    expect(top).toBe(500)
    expect(field().value).toBe('') // la touche ne s'écrit pas dans la réponse
    expect(screen.getByText(/Page précédente et Page suivante/)).toBeTruthy()
  })

  it('réponse vide non envoyée ; Entrée envoie, Maj + Entrée va à la ligne', async () => {
    render(<DetectiveSheet onClose={() => {}} />)
    begin()
    const send = screen.getByRole('button', { name: 'Envoyer' })
    expect(send.disabled).toBe(true)
    fireEvent.change(field(), { target: { value: '   ' } })
    await act(async () => fireEvent.keyDown(field(), { key: 'Enter' }))
    expect(screen.getByRole('dialog').textContent).toMatch(/Question 1 sur 8/)
    fireEvent.change(field(), { target: { value: 'oui' } })
    await act(async () => fireEvent.keyDown(field(), { key: 'Enter', shiftKey: true }))
    expect(screen.getByRole('dialog').textContent).toMatch(/Question 1 sur 8/)
    await act(async () => fireEvent.keyDown(field(), { key: 'Enter' }))
    expect(screen.getByRole('dialog').textContent).toMatch(/Question 2 sur 8/)
    expect(field().value).toBe('')
    // au-delà de 500 caractères, la saisie est coupée et le reste à écrire est annoncé
    fireEvent.change(field(), { target: { value: 'x'.repeat(MAX_CHARS + 50) } })
    expect(field().value).toHaveLength(MAX_CHARS)
    expect(screen.getByRole('dialog').textContent).toMatch(/0 caractères restants/)
  })

  it('un extrait contenant du HTML est affiché comme du texte', async () => {
    render(<DetectiveSheet onClose={() => {}} />)
    begin()
    const html = '<img src=x onerror=alert(1)><b>gras</b>'
    await reply(html)
    expect(log().querySelector('img, b')).toBeNull()
    expect(within(log()).getAllByText((t) => t.includes(html)).length).toBeGreaterThanOrEqual(2) // la réponse, et sa citation
  })

  it('mesures de saisie : touches, corrections, collage ; jamais le contenu des touches', async () => {
    const seen = []
    const replyProvider = { name: 'espion', reaction: ({ reply: r }) => (seen.push(r.metrics), `« ${r.text} ». Noté.`) }
    render(<DetectiveSheet onClose={() => {}} replyProvider={replyProvider} />)
    begin()
    fireEvent.keyDown(field(), { key: 'a' })
    fireEvent.keyDown(field(), { key: 'b' })
    fireEvent.keyDown(field(), { key: 'Backspace' })
    fireEvent.keyDown(field(), { key: 'Shift' })
    fireEvent.change(field(), { target: { value: 'a' } })
    await act(async () => fireEvent.submit(field().closest('form')))
    expect(seen[0]).toMatchObject({ keys: 3, fixes: 1, pasted: false, reliable: true })
    expect(seen[0].ms).toBeGreaterThanOrEqual(0)
    expect(Object.keys(seen[0]).sort()).toEqual(['fixes', 'keys', 'ms', 'pasted', 'reliable'])
    await reply('un texte collé', { paste: true })
    expect(seen[1]).toMatchObject({ keys: 0, pasted: true }) // le compteur repart à zéro à chaque question
  })

  it('saisie non chronométrée sur demande (dictée, lecteur d’écran) ou sur écran tactile : le détective le dit', async () => {
    render(<DetectiveSheet onClose={() => {}} />)
    begin()
    fireEvent.click(screen.getByRole('switch', { name: 'Ne pas chronométrer ma saisie' }))
    await reply('une réponse dictée')
    expect(log().textContent).toContain(UNRELIABLE_NOTE)
    cleanup()

    const matchMedia = window.matchMedia
    window.matchMedia = () => ({ matches: true })
    try {
      render(<DetectiveSheet onClose={() => {}} />)
      begin()
      await reply('une réponse au pouce')
      expect(log().textContent).toContain(UNRELIABLE_NOTE)
    } finally {
      window.matchMedia = matchMedia
    }
  })

  it('voix facultative : coupée au départ, lit la réplique en cours, respecte la touche M', async () => {
    render(<DetectiveSheet onClose={() => {}} />)
    begin()
    await reply('première réponse')
    expect(audio.speak).not.toHaveBeenCalled()
    expect(audio.stopVoice).not.toHaveBeenCalled() // tant qu'elle n'a pas parlé, on ne coupe pas la voix du guide

    fireEvent.click(screen.getByRole('switch', { name: 'Lire les répliques à voix haute' }))
    expect(audio.speak).toHaveBeenCalledTimes(1)
    const question = [...log().querySelectorAll('.chat__msg--question p')].at(-1).textContent
    expect(audio.speak).toHaveBeenLastCalledWith(question)

    await reply('deuxième réponse')
    expect(audio.speak).toHaveBeenCalledTimes(2)
    expect(vi.mocked(audio.speak).mock.calls[1][0]).toContain('« deuxième réponse »')

    // M pendant la saisie est une lettre ; hors du champ, M coupe la voix
    fireEvent.keyDown(field(), { key: 'm', code: 'KeyM' })
    expect(useSettings.getState().voice).toBe(1)
    fireEvent.keyDown(log(), { key: 'm', code: 'KeyM' })
    expect(useSettings.getState().voice).toBe(0)
    expect(audio.stopVoice).toHaveBeenCalled()
    expect(screen.getByRole('dialog').textContent).toMatch(/Voix coupée \(touche M\)/)
    await reply('troisième réponse')
    expect(audio.speak).toHaveBeenCalledTimes(2) // muet : rien n'est lu
    fireEvent.keyDown(log(), { key: 'm', code: 'KeyM', ctrlKey: true }) // raccourci du navigateur : ignoré
    expect(useSettings.getState().voice).toBe(0)
    fireEvent.keyDown(log(), { key: 'm', code: 'KeyM' })
    expect(useSettings.getState().voice).toBe(1)

    // quitter coupe la voix de l'inspectrice
    vi.mocked(audio.stopVoice).mockClear()
    await reply('quatrième réponse')
    fireEvent.click(screen.getByRole('button', { name: 'Quitter l’interrogatoire' }))
    expect(audio.stopVoice).toHaveBeenCalled()
  })

  it('hors ligne par défaut : rien n’est envoyé, et la fenêtre le dit', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('pas de serveur'))
    render(<DetectiveSheet onClose={() => {}} />)
    begin()
    expect(screen.getByText(/Rien n’est enregistré ni envoyé/)).toBeTruthy()
    await reply('une réponse tapée')
    expect(log().textContent).not.toContain(REMOTE_NOTICE)
    expect(fetchSpy.mock.calls.every(([url]) => url === '/api/status')).toBe(true)
  })

  it('avec un modèle de langage : l’inspectrice prévient avant la première question, et la fenêtre aussi', async () => {
    const replyProvider = { name: 'llm', ready: true, notice: REMOTE_NOTICE, reaction: async ({ reply: r }) => `« ${r.text} ». Réplique du modèle.` }
    render(<DetectiveSheet onClose={() => {}} replyProvider={replyProvider} />)
    expect(log().textContent).not.toContain(REMOTE_NOTICE)
    begin()
    const said = [...log().querySelectorAll('.chat__msg')].map((el) => el.className)
    expect(said[1]).toContain('chat__msg--note')
    expect(log().textContent).toContain(REMOTE_NOTICE)
    expect(screen.getByText(/Vos réponses sont envoyées à un modèle de langage/)).toBeTruthy()
    expect(screen.queryByText(/Rien n’est enregistré ni envoyé/)).toBeNull()
    await reply('bonjour')
    expect(log().textContent).toContain('« bonjour ». Réplique du modèle.')
  })

  it('fermée pendant qu’une réplique est attendue : aucune mise à jour après coup', async () => {
    let release
    const replyProvider = { reaction: () => new Promise((resolve) => (release = resolve)) }
    const { unmount } = render(<DetectiveSheet onClose={() => {}} replyProvider={replyProvider} />)
    begin()
    fireEvent.change(field(), { target: { value: 'une réponse' } })
    fireEvent.submit(field().closest('form'))
    expect(log().textContent).toMatch(/relit ses notes/)
    expect(screen.getByRole('button', { name: 'Envoyer' }).disabled).toBe(true)
    fireEvent.submit(field().closest('form')) // un second envoi pendant l'attente est ignoré
    fireEvent.click(screen.getByRole('switch', { name: 'Lire les répliques à voix haute' }))
    unmount()
    await act(async () => release('« une réponse ». Trop tard.'))
    expect(audio.stopVoice).toHaveBeenCalled() // la voix lancée est coupée à la fermeture
  })
})

describe('ligne de sortie', () => {
  it('s’affiche quelques secondes puis disparaît', () => {
    vi.useFakeTimers()
    render(<CaseNote />)
    expect(screen.queryByRole('status')).toBeNull()
    act(() => closeDetective(EXIT_LINE))
    expect(screen.getByRole('status').textContent).toContain('Affaire classée sans suite')
    act(() => vi.advanceTimersByTime(7100))
    expect(screen.queryByRole('status')).toBeNull()
    expect(useGame.getState().caseNote).toBeNull()
  })
})

describe('points d’entrée dans le musée', () => {
  it('menu principal et menu pause : bouton « Humain ou IA ? »', () => {
    render(<TitleMenu />)
    fireEvent.click(screen.getByRole('button', { name: 'Humain ou IA ?' }))
    expect(useGame.getState()).toMatchObject({ overlay: 'detective', detectiveResume: false, screen: 'title' })
    cleanup()
    useGame.getState().patch({ overlay: null, screen: 'paused' })
    render(<PauseMenu />)
    fireEvent.click(screen.getByRole('button', { name: 'Humain ou IA ?' }))
    expect(useGame.getState()).toMatchObject({ overlay: 'detective', detectiveResume: false, screen: 'paused' })
    act(() => closeDetective())
    expect(useGame.getState()).toMatchObject({ overlay: null, screen: 'paused', caseNote: null }) // retour au menu pause
  })

  it('HUD : bouton et touche I ; la visite se fige puis reprend à la fermeture', () => {
    useGame.getState().patch({ screen: 'playing' })
    render(<Hud />)
    fireEvent.click(screen.getByRole('button', { name: /Humain ou IA \? L’interrogatoire \(I\)/ }))
    expect(useGame.getState()).toMatchObject({ overlay: 'detective', detectiveResume: true, screen: 'paused' })
    act(() => openDetective()) // déjà ouvert : sans effet
    expect(useGame.getState().detectiveResume).toBe(true)
    act(() => closeDetective(EXIT_LINE))
    expect(useGame.getState()).toMatchObject({ overlay: null, detectiveResume: false, screen: 'playing' })
    expect(useGame.getState().caseNote.text).toBe(EXIT_LINE)

    act(() => fireEvent.keyDown(window, { code: 'KeyI' }))
    expect(useGame.getState()).toMatchObject({ overlay: 'detective', screen: 'paused' })
  })

  it('HUD : invite « E » près de l’inspectrice, prioritaire sur l’œuvre et le guide', () => {
    useGame.getState().patch({ screen: 'playing', nearDetective: true, nearExhibit: 4, nearGuide: true, nearGate: -1 })
    const { container } = render(<Hud />)
    const prompts = container.querySelectorAll('.hud__prompts .prompt')
    expect(prompts).toHaveLength(1)
    expect(prompts[0].textContent).toMatch(/E Parler à l’inspectrice Kessler · Humain ou IA\u00a0\?$/)
    fireEvent.click(prompts[0])
    expect(useGame.getState().overlay).toBe('detective')
    // devant un portail, c'est le portail qui prime
    act(() => useGame.getState().patch({ overlay: null, screen: 'playing', nearGate: 4 }))
    expect(container.querySelector('.prompt--talk')).toBeNull()
  })

  it('marqueur de l’inspectrice dans la salle V', () => {
    vi.useFakeTimers()
    try {
      world.detective = { x: 320, y: 180, visible: true }
      useGame.getState().patch({ screen: 'playing', nearRoom: DETECTIVE_ROOM })
      const { container, rerender } = render(<Hotspots />)
      act(() => vi.advanceTimersByTime(50))
      const marker = container.querySelector('.hotspot--detective')
      expect(marker.style.opacity).toBe('1')
      expect(marker.style.transform).toContain('translate(320px, 180px)')
      expect(marker.getAttribute('aria-label')).toMatch(/inspectrice Kessler/)
      // loin de la salle V, le marqueur s'efface
      act(() => useGame.getState().patch({ nearRoom: 0 }))
      rerender(<Hotspots />)
      act(() => vi.advanceTimersByTime(50))
      expect(marker.style.opacity).toBe('0')
      fireEvent.click(marker)
      expect(useGame.getState().overlay).toBe('detective')
    } finally {
      world.detective = { x: 0, y: 0, visible: false }
    }
  })

  it('application : Échap quitte l’interrogatoire avec sa ligne de sortie', async () => {
    render(<App />)
    await screen.findByTestId('scene')
    act(() => openDetective())
    expect(screen.getByRole('dialog', { name: 'Humain ou IA ?' })).toBeTruthy()
    act(() => fireEvent.keyDown(window, { key: 'Escape' }))
    expect(screen.queryByRole('dialog', { name: 'Humain ou IA ?' })).toBeNull()
    expect(useGame.getState().overlay).toBeNull()
    expect(screen.getByRole('status').textContent).toContain(EXIT_LINE)
  })

  it('application : lien direct ?detective', async () => {
    history.replaceState(null, '', '/?detective')
    render(<App />)
    expect(await screen.findByRole('dialog', { name: 'Humain ou IA ?' })).toBeTruthy()
  })

  it('version texte accessible : même dialogue, en HTML', () => {
    useGame.getState().patch({ screen: 'text' })
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Passer l’interrogatoire' }))
    expect(screen.getByRole('dialog', { name: 'Humain ou IA ?' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Quitter l’interrogatoire' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(useGame.getState().screen).toBe('text')
    expect(screen.getByRole('status').textContent).toContain(EXIT_LINE)
  })
})
