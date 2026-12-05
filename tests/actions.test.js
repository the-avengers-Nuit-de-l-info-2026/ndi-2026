import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/audio', () => {
  const noop = () => {}
  return {
    audio: new Proxy({}, { get: () => noop }),
  }
})
vi.mock('../src/services/backend', () => ({ countVisit: vi.fn() }))

const actions = await import('../src/world/actions')
const { useGame } = await import('../src/store')
const { world, sideOf } = await import('../src/world/state')
const { ROOMS } = await import('../src/data/rooms')
const { countVisit } = await import('../src/services/backend')

beforeEach(() => {
  vi.useFakeTimers()
  useGame.getState().newRun()
  useGame.getState().setScreen('title')
})
afterEach(() => vi.useRealTimers())

describe('cycle de partie', () => {
  it('version texte : le retour ramène à l’écran d’où on l’a ouverte', () => {
    actions.openText()
    expect(useGame.getState()).toMatchObject({ screen: 'text', textBack: 'title' })
    actions.closeText()
    expect(useGame.getState().screen).toBe('title')

    actions.startGame()
    actions.pause()
    actions.openText()
    expect(useGame.getState()).toMatchObject({ screen: 'text', textBack: 'paused' })
    actions.closeText()
    expect(useGame.getState()).toMatchObject({ screen: 'paused', textBack: 'title' })
  })

  it('démarre, met en pause, reprend et revient au titre', () => {
    actions.startGame()
    expect(useGame.getState().screen).toBe('playing')
    expect(useGame.getState().zoneTitle.text).toBe('Grand Hall')
    expect(countVisit).toHaveBeenCalled()

    actions.pause()
    expect(useGame.getState().screen).toBe('paused')
    actions.pause() // sans effet hors jeu
    expect(useGame.getState().screen).toBe('paused')

    actions.resume()
    expect(useGame.getState().screen).toBe('playing')

    actions.quitToTitle()
    expect(useGame.getState().screen).toBe('title')
  })

  it('ouvre et ferme une salle uniquement en jeu', () => {
    actions.openRoom(1)
    expect(useGame.getState().reading).toBeNull()
    useGame.getState().setScreen('playing')
    useGame.getState().patch({ subtitle: { text: 'Bienvenue au musée.', p: 0.4 } })
    actions.openRoom(1)
    expect(useGame.getState().reading).toBe(1)
    expect(useGame.getState().subtitle).toBeNull() // la voix du hall se tait avec ses sous-titres
    actions.closeRoom()
    expect(useGame.getState().reading).toBeNull()
  })

  it('donne le titre d’une salle', () => {
    expect(actions.roomTitle(0)).toBe(ROOMS[0].title)
    expect(actions.roomTitle(99)).toBe('')
  })

  it('détecte un écran tactile', () => {
    window.matchMedia = () => ({ matches: true })
    expect(actions.isTouch()).toBe(true)
    actions.requestLock() // ne verrouille pas la souris sur mobile
    delete window.matchMedia
  })

  it('verrouille la souris, et avale un refus du navigateur (erreur levée ou promesse rejetée)', async () => {
    const stage = document.createElement('div')
    stage.className = 'stage'
    const canvas = document.createElement('canvas')
    stage.appendChild(canvas)
    document.body.appendChild(stage)
    const onRejection = vi.fn()
    process.on('unhandledRejection', onRejection)
    try {
      canvas.requestPointerLock = vi.fn(() => Promise.resolve())
      actions.requestLock()
      expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1) // tout de suite, pendant le geste
      canvas.requestPointerLock = vi.fn(() => Promise.reject(new DOMException('refusé', 'SecurityError')))
      actions.requestLock()
      canvas.requestPointerLock = vi.fn(() => {
        throw new DOMException('refusé', 'InvalidStateError')
      })
      expect(() => actions.requestLock()).not.toThrow()
      vi.useRealTimers()
      await new Promise((r) => setTimeout(r, 0)) // laisse passer les rejets éventuels
      expect(onRejection).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', onRejection)
      stage.remove()
    }
  })
})

describe('portails', () => {
  it('entre dans le monde d’une salle puis en ressort devant le portail', () => {
    useGame.getState().setScreen('playing')
    actions.enterPortal(1)
    expect(useGame.getState().gateFx.to).toBe(1)
    vi.advanceTimersByTime(700)
    expect(useGame.getState().portal).toBe(1)
    vi.advanceTimersByTime(1000)
    expect(useGame.getState().gateFx).toBeNull()

    actions.enterPortal(2) // déjà dans un monde
    expect(useGame.getState().portal).toBe(1)

    actions.exitPortal()
    actions.exitPortal() // fondu en cours : ignoré
    vi.advanceTimersByTime(1700)
    const s = useGame.getState()
    expect(s.portal).toBeNull()
    expect(s.seen).toContain(1)
    expect(world.player.x).toBeCloseTo(-sideOf(1) * 2.9)
  })

  it('ne sort pas d’un monde si l’on n’y est pas', () => {
    actions.exitPortal()
    expect(useGame.getState().gateFx).toBeNull()
  })
})
