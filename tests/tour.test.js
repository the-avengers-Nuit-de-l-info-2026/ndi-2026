import { describe, expect, it } from 'vitest'
import { ROOMS } from '../src/data/rooms'
import { ERA_INDEX, ERA_SKY, ERA_SUN, WORLDS, peopleOf, tourOf } from '../src/data/tour'
import { PHOTOS } from '../src/data/photos'

describe('peopleOf', () => {
  it('associe portrait et silhouette aux personnes réelles', () => {
    const [p] = peopleOf([{ n: 'Sal Khan', r: 'Fondateur', a: '' }])
    expect(p).toMatchObject({ name: 'Sal Khan', role: 'Fondateur', g: 'm', fiction: false })
    expect(p.photo).toBe(PHOTOS['Sal Khan'])
  })

  it('ignore les titres et ne donne jamais de photo à un personnage fictif', () => {
    const [p] = peopleOf([{ n: 'Dr Inès Martin', r: 'Chercheuse', fiction: true }])
    expect(p.g).toBe('f')
    expect(p.fiction).toBe(true)
    expect(p.photo).toBeNull()
  })

  it('valeurs par défaut', () => {
    expect(peopleOf()).toEqual([])
    const [p] = peopleOf([{ n: 'Inconnu Total', r: 'x' }])
    expect(p).toMatchObject({ g: 'm', award: '', photo: null })
  })
})

describe('tourOf', () => {
  it.each(ROOMS.map((r) => [r.id, r]))('construit la visite du monde %s', (_id, room) => {
    const t = tourOf(room)
    expect(t.intro).toContain(room.title)
    expect(t.steps.length).toBeGreaterThan(0)
    expect(t.outro).toContain(String(t.steps.at(-1).y))
    for (const s of t.steps) {
      expect(s.beats.slice(0, 3).map((b) => b.kind)).toEqual(['hook', 'how', 'impact'])
      expect(s.line).toBe(s.beats.map((b) => b.text).join(' '))
      if (s.people.some((p) => p.fiction)) expect(s.beats.at(-1).text).toMatch(/imaginé/)
    }
    expect(t.steps[0].firstOfEra).toBe(true)
  })

  it('a une ambiance pour chaque monde', () => {
    for (const r of ROOMS) {
      expect(WORLDS[r.id].ground).toHaveLength(3)
    }
    for (const era of Object.keys(ERA_INDEX)) {
      expect(ERA_SKY[era]).toHaveLength(2)
      expect(ERA_SUN[era]).toMatch(/^#/)
    }
  })
})
