import { describe, expect, it } from 'vitest'
import { ROOMS } from '../src/data/rooms'
import { STEP, buildLayout, rng } from '../src/world/layout'

describe.each(ROOMS.map((r) => [r.id, r]))('plan du monde %s', (_id, room) => {
  const L = buildLayout(room)

  it('une station par étape, le long d’un chemin qui descend', () => {
    expect(L.stations).toHaveLength(L.tour.steps.length)
    expect(L.n).toBe(L.tour.steps.length)
    for (let k = 1; k < L.stations.length; k++) expect(L.stations[k].p.z).toBeLessThan(L.stations[k - 1].p.z)
    expect(L.END.z).toBeLessThan(L.stations.at(-1).p.z)
    expect(L.total).toBeGreaterThan(STEP * (L.n - 1))
  })

  it('quatre plans de caméra par station', () => {
    for (const s of L.stations) expect(s.shots).toHaveLength(4)
  })

  it('des bandes d’époque contiguës qui couvrent toutes les étapes', () => {
    expect(L.bands[0].kFirst).toBe(0)
    expect(L.bands.at(-1).kLast).toBe(L.n - 1)
    for (const b of L.bands) expect(b.z0).toBeGreaterThan(b.z1)
    for (let i = 1; i < L.bands.length; i++) expect(L.bands[i].z0).toBeCloseTo(L.bands[i - 1].z1)
  })

  it('retrouve le chemin à une profondeur donnée', () => {
    const s = L.stations[0]
    expect(L.pointAtZ(s.p.z).p.z).toBeCloseTo(s.p.z, 0)
    expect(Math.abs(L.pathX(s.p.z) - s.p.x)).toBeLessThan(0.5)
    expect(L.uOfNode(0)).toBe(0)
  })
})

describe('générateur pseudo-aléatoire des mondes', () => {
  // Version d'origine (repli par « | 0 ») : la nouvelle doit rendre exactement la même suite.
  function reference(seed) {
    let a = seed >>> 0
    return () => {
      a = (a + 0x6d2b79f5) | 0
      let t = Math.imul(a ^ (a >>> 15), 1 | a)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  it.each([0, 1, 42, 14081, 2 ** 31 - 1, 2 ** 32 - 1])('même suite que l’original sur 10 000 tirages (graine %i)', (seed) => {
    const R = rng(seed)
    const ref = reference(seed)
    let same = 0
    for (let i = 0; i < 10000; i++) if (R() === ref()) same++
    expect(same).toBe(10000)
  })

  it('rend des réels de [0, 1[', () => {
    const R = rng(7)
    for (let i = 0; i < 1000; i++) {
      const x = R()
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThan(1)
    }
  })
})
