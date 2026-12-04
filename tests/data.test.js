import { describe, expect, it } from 'vitest'
import { INTRO, ROMAN, ROOMS } from '../src/data/rooms'
import { PHOTOS } from '../src/data/photos'
import { ERA_LABEL, PRESENT, TIMELINE, Y0, Y1, eraOf, eventsOf, initials } from '../src/data/timeline'
import { DEFAULT_NAME, GUIDE_NAME, callLine, duration, farewell, greeting, hallLine, narration, voiceKey } from '../src/data/script'
import { DEFAULT_PROFILE } from '../src/store'

describe('salles', () => {
  it('ont un identifiant unique et les champs obligatoires', () => {
    const ids = ROOMS.map((r) => r.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const r of ROOMS) {
      expect(r.title).toBeTruthy()
      expect(r.text.length).toBeGreaterThan(20)
      expect(r.accent).toMatch(/^#[0-9a-f]{6}$/i)
      expect(Number(r.year)).toBeGreaterThanOrEqual(Y0)
      expect(Number(r.year)).toBeLessThanOrEqual(Y1)
    }
  })

  it('ont un numéro romain chacune', () => {
    expect(ROMAN.length).toBeGreaterThanOrEqual(ROOMS.length)
  })

  it('le hall d’accueil a un texte', () => {
    expect(INTRO.text).toContain('2046')
  })
})

describe('frise 2006 → 2046', () => {
  it('classe les années par époque', () => {
    expect(eraOf(2006)).toBe('past')
    expect(eraOf(2018)).toBe('past')
    expect(eraOf(2019)).toBe('present')
    expect(eraOf(PRESENT)).toBe('present')
    expect(eraOf(PRESENT + 1)).toBe('future')
    expect(Object.keys(ERA_LABEL)).toEqual(['past', 'present', 'future'])
  })

  it('chaque salle a une chronologie triée, dans les bornes', () => {
    for (const r of ROOMS) {
      const ev = eventsOf(r.id)
      expect(ev.length).toBeGreaterThan(0)
      const years = ev.map((e) => e.y)
      expect([...years].sort((a, b) => a - b)).toEqual(years)
      expect(years[0]).toBeGreaterThanOrEqual(Y0)
      expect(years.at(-1)).toBeLessThanOrEqual(Y1)
    }
  })

  it('chaque étape raconte les quatre temps', () => {
    for (const events of Object.values(TIMELINE)) {
      for (const e of events) {
        expect(e.hook && e.how && e.impact).toBeTruthy()
        expect(e.d).toBe(`${e.hook} ${e.how} ${e.impact}`)
      }
    }
  })

  it('les personnages du futur sont toujours signalés comme fictifs', () => {
    for (const events of Object.values(TIMELINE)) {
      for (const e of events) {
        for (const p of e.people ?? []) {
          if (eraOf(e.y) === 'future') expect(p.fiction).toBe(true)
          if (eraOf(e.y) === 'past') expect(p.fiction).toBeFalsy()
        }
      }
    }
  })

  it('renvoie une liste vide pour une salle inconnue', () => {
    expect(eventsOf('nope')).toEqual([])
  })

  it('calcule des initiales', () => {
    expect(initials('Sal Khan')).toBe('SK')
    expect(initials('Jennifer Doudna et Emmanuelle Charpentier')).toBe('JD')
    expect(initials('ada')).toBe('A')
  })
})

describe('portraits', () => {
  it('chaque portrait est crédité avec une licence libre', () => {
    for (const [name, p] of Object.entries(PHOTOS)) {
      expect(name).toBeTruthy()
      expect(p.src).toMatch(/^\/people\/.+\.(jpe?g|png|webp)$/)
      expect(p.credit).toMatch(/CC|domaine public|public domain/i)
      expect(p.url).toMatch(/^https:\/\/commons\.wikimedia\.org\//)
    }
  })
})

describe('répliques du guide', () => {
  it('salue et dit au revoir avec le nom du visiteur', () => {
    expect(greeting('Ada')).toContain('Ada')
    expect(greeting('Ada')).toContain(GUIDE_NAME)
    expect(farewell('Ada')).toContain('Ada')
    expect(callLine).toBeTruthy()
    expect(hallLine).toBe(INTRO.text)
    expect(DEFAULT_NAME).toBe(DEFAULT_PROFILE.name)
  })

  it('clé d’enregistrement : stable, courte et propre à chaque texte', () => {
    expect(voiceKey(callLine)).toBe(voiceKey(callLine))
    expect(voiceKey(callLine)).toMatch(/^[0-9a-z]{1,11}$/)
    expect(voiceKey('Bonjour')).not.toBe(voiceKey('Bonjour.'))
    expect(voiceKey('')).toMatch(/^[0-9a-z]+$/)
  })

  it('présente chaque salle', () => {
    ROOMS.forEach((r, i) => {
      const line = narration(i)
      expect(line).toContain(ROMAN[i])
      expect(line).toContain(r.title)
    })
  })

  it('estime la durée de lecture au format m:ss', () => {
    expect(duration('')).toBe('0:05')
    expect(duration('x'.repeat(15 * 65))).toBe('1:05')
  })
})
