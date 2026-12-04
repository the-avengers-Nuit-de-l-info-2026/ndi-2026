import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_PROFILE, DEFAULT_SETTINGS, useGame, useSettings } from '../src/store'

describe('useSettings', () => {
  beforeEach(() => {
    useSettings.getState().resetSettings()
    useSettings.getState().resetProfile()
  })

  it('part des réglages par défaut', () => {
    const s = useSettings.getState()
    expect(s.master).toBe(DEFAULT_SETTINGS.master)
    expect(s.profile).toEqual(DEFAULT_PROFILE)
  })

  it('modifie puis réinitialise un réglage', () => {
    useSettings.getState().setSetting('fov', 90)
    expect(useSettings.getState().fov).toBe(90)
    useSettings.getState().resetSettings()
    expect(useSettings.getState().fov).toBe(DEFAULT_SETTINGS.fov)
  })

  it('fusionne le profil sans perdre les autres champs', () => {
    useSettings.getState().setProfile({ name: 'Ada' })
    expect(useSettings.getState().profile).toEqual({ ...DEFAULT_PROFILE, name: 'Ada' })
    useSettings.getState().resetProfile()
    expect(useSettings.getState().profile.name).toBe(DEFAULT_PROFILE.name)
  })

  it('sauvegarde dans le navigateur', () => {
    useSettings.getState().setSetting('quality', 'low')
    expect(localStorage.getItem('musee-avenir-v1')).toContain('"quality":"low"')
  })
})

describe('useGame', () => {
  beforeEach(() => useGame.getState().newRun())

  it('ouvre une salle et la marque vue une seule fois', () => {
    const g = useGame.getState()
    g.openReading(2)
    g.closeReading()
    useGame.getState().openReading(2)
    expect(useGame.getState().seen).toEqual([2])
    expect(useGame.getState().reading).toBe(2)
    useGame.getState().closeReading()
    expect(useGame.getState().reading).toBeNull()
  })

  it('markSeen est idempotent', () => {
    useGame.getState().markSeen(1)
    useGame.getState().markSeen(1)
    expect(useGame.getState().seen).toEqual([1])
  })

  it('change d’écran, d’overlay et de titre de zone', () => {
    const g = useGame.getState()
    g.setScreen('playing')
    g.setOverlay('settings')
    g.showZone('Grand Hall')
    const s = useGame.getState()
    expect(s.screen).toBe('playing')
    expect(s.overlay).toBe('settings')
    expect(s.zoneTitle.text).toBe('Grand Hall')
  })

  it('newRun remet la partie à zéro et incrémente runId', () => {
    const before = useGame.getState().runId
    useGame.getState().patch({ portal: 3, tourDone: true, seen: [1, 2] })
    useGame.getState().newRun()
    const s = useGame.getState()
    expect(s.runId).toBe(before + 1)
    expect(s.portal).toBeNull()
    expect(s.tourDone).toBe(false)
    expect(s.seen).toEqual([])
  })
})
