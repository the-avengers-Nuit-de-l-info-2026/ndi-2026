import { describe, expect, it } from 'vitest'
import {
  ATRIUM,
  BOUNDS,
  HALL_W,
  LOOK_KEYS,
  N,
  PEDESTALS,
  ROOM_LEN,
  clampWalkable,
  exhibitPos,
  gateFront,
  gatePos,
  guideStop,
  holoOffset,
  readingView,
  roomZ,
  sideOf,
  stepLook,
  steadyClock,
  world,
} from '../src/world/state'
import { atBeat, band, clamp, easeInOut, easeOut, lerp, pulse, qualityScale, rng, roundRect, smooth, wrapText } from '../src/world/props/common'

describe('géométrie du musée', () => {
  it('alterne les côtés des salles', () => {
    expect(sideOf(0)).toBe(1)
    expect(sideOf(1)).toBe(-1)
    expect(roomZ(2)).toBe(-2 * ROOM_LEN)
    expect(exhibitPos(1)).toEqual({ x: -2.5, z: -ROOM_LEN })
  })

  it('place le guide, le portail et l’hologramme du côté opposé à l’œuvre', () => {
    for (let i = 0; i < N; i++) {
      const s = sideOf(i)
      expect(Math.sign(guideStop(i).x)).toBe(-s)
      expect(gatePos(i).x).toBe(-s * HALL_W)
      expect(Math.sign(gateFront(i).x)).toBe(-s)
      expect(Math.sign(holoOffset(i).x)).toBe(-s)
    }
  })

  it('a un socle par salle plus la fontaine', () => {
    expect(PEDESTALS).toHaveLength(N + 1)
    expect(PEDESTALS.at(-1)).toBe(ATRIUM.fountain)
  })

  it('cadre la lecture face à l’œuvre', () => {
    const v = readingView(0)
    expect(v.lz).toBe(exhibitPos(0).z)
    expect(v.pz).toBeGreaterThan(v.lz)
  })

  it('expose un état mutable initial', () => {
    expect(world.tour.active).toBe(false)
    expect(world.player.speed).toBe(0)
  })
})

describe('clampWalkable', () => {
  it('reste dans la galerie étroite', () => {
    const p = { x: 10, z: -20 }
    clampWalkable(p)
    expect(p.x).toBe(BOUNDS.maxX)
  })

  it('autorise le grand hall d’accueil', () => {
    const p = { x: 10, z: ATRIUM.cz }
    clampWalkable(p)
    expect(p.x).toBe(10)
  })

  it('borne la profondeur', () => {
    const far = { x: 0, z: -1e6 }
    clampWalkable(far)
    expect(far.z).toBe(BOUNDS.minZ)
    const back = { x: 0, z: 1e6 }
    clampWalkable(back)
    expect(back.z).toBe(ATRIUM.maxZ)
  })

  it('ramène sur le seuil de la porte un point latéral de la galerie', () => {
    const p = { x: -30, z: 0 }
    clampWalkable(p)
    expect(p.z).toBeCloseTo(ATRIUM.doorZ + 0.7)
    expect(p.x).toBe(-BOUNDS.maxX)
  })
})

describe('outils d’animation', () => {
  it('clamp / lerp / smooth', () => {
    expect(clamp(2)).toBe(1)
    expect(clamp(-1)).toBe(0)
    expect(clamp(5, 0, 10)).toBe(5)
    expect(lerp(0, 10, 0.25)).toBe(2.5)
    expect(smooth(0, 0, 1)).toBe(0)
    expect(smooth(1, 0, 1)).toBe(1)
    expect(smooth(0.5, 0, 1)).toBeCloseTo(0.5)
  })

  it('courbes d’accélération', () => {
    expect(easeOut(0)).toBe(0)
    expect(easeOut(1)).toBe(1)
    expect(easeInOut(0)).toBe(0)
    expect(easeInOut(1)).toBe(1)
    expect(easeInOut(0.25)).toBeLessThan(0.25)
    expect(easeInOut(0.75)).toBeGreaterThan(0.75)
    expect(pulse(0)).toBeCloseTo(0.5)
    expect(pulse(0.25)).toBeCloseTo(1)
  })

  it('atBeat : valeur au repos puis par temps du récit, la dernière se prolonge', () => {
    expect(atBeat(-1, 'repos', 'a', 'b', 'c', 'd')).toBe('repos')
    expect([0, 1, 2, 3].map((b) => atBeat(b, 'repos', 'a', 'b', 'c', 'd'))).toEqual(['a', 'b', 'c', 'd'])
    expect([0, 1, 2, 3].map((b) => atBeat(b, 9, 0, 0.5))).toEqual([0, 0.5, 0.5, 0.5])
    expect([0, 1, 2, 3].map((b) => atBeat(b, 9, 7))).toEqual([7, 7, 7, 7])
  })

  it('band : rang d’une valeur parmi des seuils croissants (seuil inclus)', () => {
    const cuts = [0.55, 0.8, 0.92]
    expect([0, 0.549, 0.55, 0.79, 0.8, 0.92, 1].map((v) => band(v, cuts))).toEqual([0, 0, 1, 1, 2, 3, 3])
    expect(band(5, [])).toBe(0)
  })

  it('qualityScale : densité selon la qualité graphique', () => {
    expect(qualityScale('low')).toBe(0.5)
    expect(qualityScale('medium')).toBe(0.8)
    expect(qualityScale('high')).toBe(1)
    expect(qualityScale(undefined)).toBe(1)
  })

  it('rng est déterministe et dans [0, 1)', () => {
    const a = rng(42)
    const b = rng(42)
    const xs = Array.from({ length: 50 }, a)
    expect(xs).toEqual(Array.from({ length: 50 }, b))
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true)
    expect(rng(0)()).toBe(rng(1)())
  })

  it('wrapText coupe les lignes trop longues', () => {
    const lines = []
    const ctx = { measureText: (s) => ({ width: s.length * 10 }), fillText: (s) => lines.push(s) }
    const h = wrapText(ctx, 'un deux trois quatre', 0, 0, 80, 20)
    expect(lines).toEqual(['un deux', 'trois', 'quatre'])
    expect(h).toBe(60)
  })

  it('roundRect trace un chemin fermé', () => {
    const calls = []
    const ctx = new Proxy({}, { get: (_, k) => (...a) => calls.push([k, ...a]) })
    roundRect(ctx, 0, 0, 10, 10, 2)
    expect(calls[0][0]).toBe('beginPath')
    expect(calls.at(-1)[0]).toBe('closePath')
    expect(calls.filter((c) => c[0] === 'arcTo')).toHaveLength(4)
  })
})

describe('regard au clavier (stepLook)', () => {
  const at = () => ({ yaw: 0, pitch: 0 })

  it('J tourne à gauche, L à droite, comme la souris ; rien sans touche', () => {
    const p = at()
    expect(stepLook(p, {}, 0.016)).toBe(false)
    expect(p).toEqual({ yaw: 0, pitch: 0 })
    expect(stepLook(p, { KeyJ: true }, 0.1)).toBe(true)
    expect(p.yaw).toBeCloseTo(0.19)
    stepLook(p, { KeyL: true }, 0.1)
    expect(p.yaw).toBeCloseTo(0)
    stepLook(p, { KeyJ: true, KeyL: true }, 0.1) // les deux s'annulent
    expect(p.yaw).toBeCloseTo(0)
  })

  it('Page ↑ / Page ↓ inclinent le regard, dans la même butée que la souris, à la sensibilité réglée', () => {
    const p = at()
    stepLook(p, { PageUp: true }, 0.1, 2)
    expect(p.pitch).toBeCloseTo(0.228)
    for (let i = 0; i < 100; i++) stepLook(p, { PageUp: true }, 0.05)
    expect(p.pitch).toBe(1.2)
    for (let i = 0; i < 200; i++) stepLook(p, { PageDown: true }, 0.05)
    expect(p.pitch).toBe(-1.2)
    expect(p.yaw).toBe(0)
  })

  it('aucune touche du regard n’entre en collision avec une touche existante', () => {
    const taken = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'KeyE', 'KeyP', 'KeyM', 'KeyC', 'KeyI', 'Space', 'Escape']
    const look = Object.values(LOOK_KEYS)
    expect(new Set(look).size).toBe(look.length)
    expect(look.filter((k) => taken.includes(k))).toEqual([])
  })
})

describe('horloge de la scène (steadyClock)', () => {
  it('reprend où elle en était quand le rendu repart de 0, et ne touche à rien sinon', () => {
    const clock = { elapsedTime: 0.016 } // première image après la version texte : R3F a remis l'horloge à 0
    expect(steadyClock(clock, 300)).toBeCloseTo(300.016)
    expect(clock.elapsedTime).toBeCloseTo(300.016)
    clock.elapsedTime = 300.032
    expect(steadyClock(clock, 300.016)).toBe(300.032)
    expect(steadyClock({ elapsedTime: 0 }, 0)).toBe(0)
  })
})
