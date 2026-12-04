import { describe, expect, it } from 'vitest'
import { ROOMS } from '../src/data/rooms'
import { STEP, buildLayout } from '../src/world/layout'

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
